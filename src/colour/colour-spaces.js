// Colour-space conversions. sRGB 8-bit <-> linear <-> OKLab <-> OKLCH, plus HSL.
// Pure maths, no DOM. Matrices: Bjorn Ottosson's OKLab (reference sRGB D65).

const LUT = new Float64Array(256);
for (let i = 0; i < 256; i++) {
  const c = i / 255;
  LUT[i] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export const srgb8ToLinear = (i) => LUT[i];

export function srgbToLinear(c) {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function linearToSrgb(c) {
  return c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
}

export function linearToOklab(r, g, b) {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

export function oklabToLinear(L, a, b) {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ * l_ * l_, m = m_ * m_ * m_, s = s_ * s_ * s_;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

const RAD = Math.PI / 180;

export function oklabToOklch(L, a, b) {
  const C = Math.hypot(a, b);
  let h = Math.atan2(b, a) / RAD;
  if (h < 0) h += 360;
  return [L, C, h];
}

export function oklchToOklab(L, C, h) {
  return [L, C * Math.cos(h * RAD), C * Math.sin(h * RAD)];
}

export function rgb8ToOklch(r, g, b) {
  const lab = linearToOklab(LUT[r], LUT[g], LUT[b]);
  return oklabToOklch(lab[0], lab[1], lab[2]);
}

export function oklchToLinear(L, C, h) {
  const [l, a, b] = oklchToOklab(L, C, h);
  return oklabToLinear(l, a, b);
}

// ---- hex ----------------------------------------------------------------------------------

const HEX_RE = /^#?([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

export function isHex(str) {
  return typeof str === 'string' && HEX_RE.test(str.trim());
}

/** @returns {{r,g,b,a}|null} r,g,b integers 0..255, a 0..1 */
export function parseHex(str) {
  if (typeof str !== 'string') return null;
  const m = HEX_RE.exec(str.trim());
  if (!m) return null;
  let h = m[1];
  if (h.length <= 4) h = [...h].map((c) => c + c).join('');
  const n = (i) => parseInt(h.slice(i, i + 2), 16);
  return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? Math.round((n(6) / 255) * 1000) / 1000 : 1 };
}

const H2 = (n) => n.toString(16).padStart(2, '0').toUpperCase();

export function rgb8ToHex(r, g, b) {
  return `#${H2(r)}${H2(g)}${H2(b)}`;
}

export function clamp8(v) {
  return Math.min(255, Math.max(0, Math.round(v)));
}

/** Linear-light floats -> 8-bit hex (clamping, no gamut mapping). */
export function linearToHex(r, g, b) {
  return rgb8ToHex(
    clamp8(linearToSrgb(Math.min(1, Math.max(0, r))) * 255),
    clamp8(linearToSrgb(Math.min(1, Math.max(0, g))) * 255),
    clamp8(linearToSrgb(Math.min(1, Math.max(0, b))) * 255),
  );
}

// ---- HSL (sRGB, non-linear) ---------------------------------------------------------------

/** r,g,b in 0..255 (floats ok) -> [h 0..360, s 0..100, l 0..100] */
export function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  let h = 0, s = 0;
  if (d > 0) {
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
  }
  return [h, s * 100, l * 100];
}

/** h 0..360, s,l 0..100 -> [r,g,b] floats 0..255 */
export function hslToRgb(h, s, l) {
  h = ((h % 360) + 360) % 360;
  s /= 100; l /= 100;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0, g = 0, b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}

// ---- WCAG ---------------------------------------------------------------------------------

export function relativeLuminance(r8, g8, b8) {
  return 0.2126 * LUT[r8] + 0.7152 * LUT[g8] + 0.0722 * LUT[b8];
}
