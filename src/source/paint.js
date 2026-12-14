// Source colours, applied AFTER the colour engine. The remix tags nodes with the colour the source gives
// them (hints.src, as #RRGGBB). Here that colour either stands as it is (original) or is matched to the
// nearest colour of the active palette, then mixed with what the colour engine chose by hints.srcMix.
// The palette system itself is untouched: this only reads the active colours.

const lin = (c) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const rgbOf = (hex) => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];

/** sRGB hex to OKLab (Ottosson). */
export function oklab(hex) {
  const [r, g, b] = rgbOf(hex).map(lin);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

export function nearestColour(hex, palette) {
  const lab = oklab(hex);
  let best = palette[0], bd = Infinity;
  for (const p of palette) {
    const q = oklab(p);
    const d = (lab[0] - q[0]) ** 2 + (lab[1] - q[1]) ** 2 + (lab[2] - q[2]) ** 2;
    if (d < bd) { bd = d; best = p; }
  }
  return best;
}

export function mixHex(a, b, t) {
  if (t >= 1) return b;
  if (t <= 0) return a;
  const A = rgbOf(a), B = rgbOf(b);
  return `#${A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}

/** @param painted scene after colour.paint, palette = active palette hex list */
export function applySourceColours(painted, palette) {
  const cache = new Map();
  const match = (hex) => { let m = cache.get(hex); if (!m) { m = nearestColour(hex, palette); cache.set(hex, m); } return m; };
  let touched = 0;
  const layers = painted.layers.map((l) => ({
    id: l.id,
    nodes: l.nodes.map((n) => {
      const src = n.hints.src;
      if (!src || !n.paint) return n;
      const target = n.hints.srcMode === 'palette' && palette.length ? match(src) : src;
      const mix = n.hints.srcMix ?? 1;
      const recolour = (c) => (c ? { ...c, hex: mixHex(c.hex, target, mix) } : c);
      touched++;
      return { ...n, paint: { fill: recolour(n.paint.fill), stroke: recolour(n.paint.stroke) } };
    }),
  }));
  return touched ? { ...painted, layers } : painted;
}
