// Colour model. Every colour keeps an AUTHORITATIVE SOURCE (what the user entered).
// All other representations are derived from that source in one step, never chained, so repeated
// conversions cannot drift. A hex source always reproduces exactly that hex.

import {
  parseHex, rgb8ToHex, rgb8ToOklch, rgbToHsl, hslToRgb, linearToOklab, oklabToOklch, srgb8ToLinear,
  relativeLuminance, clamp8,
} from './colour-spaces.js';
import { gamutMapOklch } from './gamut-mapping.js';
import { linearToHex } from './colour-spaces.js';

const round = (v, d) => Math.round(v * 10 ** d) / 10 ** d;

/** colour = { src: 'hex'|'oklch'|'hsl'|'rgb', input, hex, alpha } */
export function fromHex(str) {
  const p = parseHex(str);
  if (!p) return null;
  return Object.freeze({ src: 'hex', input: rgb8ToHex(p.r, p.g, p.b), hex: rgb8ToHex(p.r, p.g, p.b), alpha: p.a });
}

export function fromRgb(r, g, b, alpha = 1) {
  const R = clamp8(r), G = clamp8(g), B = clamp8(b);
  const hex = rgb8ToHex(R, G, B);
  return Object.freeze({ src: 'rgb', input: { r: R, g: G, b: B }, hex, alpha: clampAlpha(alpha) });
}

export function fromHsl(h, s, l, alpha = 1) {
  const [r, g, b] = hslToRgb(h, s, l);
  const hex = rgb8ToHex(clamp8(r), clamp8(g), clamp8(b));
  return Object.freeze({ src: 'hsl', input: { h, s, l }, hex, alpha: clampAlpha(alpha) });
}

/** OKLCH input may be out of sRGB; hex is the gamut-mapped result, the OKLCH source is kept. */
export function fromOklch(L, C, h, alpha = 1) {
  const m = gamutMapOklch(L, C, h);
  const hex = linearToHex(m.linear[0], m.linear[1], m.linear[2]);
  return Object.freeze({ src: 'oklch', input: { L, C, h }, hex, alpha: clampAlpha(alpha), outOfGamut: m.mapped });
}

const clampAlpha = (a) => Math.min(1, Math.max(0, Number.isFinite(a) ? round(a, 3) : 1));

export function toRgb(colour) {
  const p = parseHex(colour.hex);
  return { r: p.r, g: p.g, b: p.b };
}

/** OKLCH derived from the authoritative source. */
export function toOklch(colour) {
  if (colour.src === 'oklch') return { ...colour.input };
  const { r, g, b } = toRgb(colour);
  const [L, C, h] = rgb8ToOklch(r, g, b);
  return { L, C, h };
}

export function toHsl(colour) {
  if (colour.src === 'hsl') return { ...colour.input };
  const { r, g, b } = toRgb(colour);
  const [h, s, l] = rgbToHsl(r, g, b);
  return { h, s, l };
}

export function toOklab(colour) {
  const { r, g, b } = toRgb(colour);
  return linearToOklab(srgb8ToLinear(r), srgb8ToLinear(g), srgb8ToLinear(b));
}

export function luminance(colour) {
  const { r, g, b } = toRgb(colour);
  return relativeLuminance(r, g, b);
}

export { oklabToOklch };
