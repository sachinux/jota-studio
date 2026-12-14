// Colour input validation and parsing. Accepts HEX, rgb()/rgba(), hsl()/hsla(), oklch().
// Returns { ok, colour } or { ok:false, error }. Never throws, never returns a partial colour.

import { fromHex, fromRgb, fromHsl, fromOklch } from './colour-model.js';
import { isHex } from './colour-spaces.js';

const NUM = '[-+]?(?:\\d+\\.?\\d*|\\.\\d+)';
const fn = (name) => new RegExp(`^${name}\\(\\s*(.+?)\\s*\\)$`, 'i');

function splitArgs(inner) {
  // "r, g, b, a" | "r g b / a"
  return inner.replace('/', ' ').split(/[\s,]+/).filter(Boolean);
}

function num(s, { pct = null } = {}) {
  const m = new RegExp(`^(${NUM})(%?)$`).exec(s);
  if (!m) return NaN;
  const v = parseFloat(m[1]);
  return m[2] === '%' ? (pct === null ? NaN : (v / 100) * pct) : v;
}

function alphaOf(s) {
  if (s === undefined) return 1;
  const v = num(s, { pct: 1 });
  return Number.isFinite(v) && v >= 0 && v <= 1 ? v : NaN;
}

export function parseColour(input) {
  if (typeof input !== 'string' || !input.trim()) return { ok: false, error: 'Empty value' };
  const s = input.trim();

  if (/^transparent$/i.test(s)) {
    const c = fromHex('#000000');
    return { ok: true, colour: Object.freeze({ ...c, alpha: 0 }) };
  }
  if (s.startsWith('#') || isHex(s)) {
    const c = fromHex(s);
    return c ? { ok: true, colour: c } : { ok: false, error: 'Invalid HEX' };
  }

  let m = fn('rgba?').exec(s);
  if (m) {
    const a = splitArgs(m[1]);
    if (a.length < 3 || a.length > 4) return { ok: false, error: 'RGB needs 3 or 4 values' };
    const [r, g, b] = a.slice(0, 3).map((x) => num(x, { pct: 255 }));
    const al = alphaOf(a[3]);
    if (![r, g, b, al].every(Number.isFinite)) return { ok: false, error: 'Invalid RGB value' };
    if ([r, g, b].some((v) => v < 0 || v > 255)) return { ok: false, error: 'RGB must be 0 to 255' };
    return { ok: true, colour: fromRgb(r, g, b, al) };
  }

  m = fn('hsla?').exec(s);
  if (m) {
    const a = splitArgs(m[1]);
    if (a.length < 3 || a.length > 4) return { ok: false, error: 'HSL needs 3 or 4 values' };
    const h = num(a[0].replace(/deg$/i, ''));
    const sat = num(a[1], { pct: 100 }), l = num(a[2], { pct: 100 });
    const al = alphaOf(a[3]);
    if (![h, sat, l, al].every(Number.isFinite)) return { ok: false, error: 'Invalid HSL value' };
    if (sat < 0 || sat > 100 || l < 0 || l > 100) return { ok: false, error: 'S and L must be 0 to 100' };
    return { ok: true, colour: fromHsl(((h % 360) + 360) % 360, sat, l, al) };
  }

  m = fn('oklch').exec(s);
  if (m) {
    const a = splitArgs(m[1]);
    if (a.length < 3 || a.length > 4) return { ok: false, error: 'OKLCH needs 3 or 4 values' };
    const L = num(a[0], { pct: 1 }), C = num(a[1], { pct: 0.4 });
    const h = num(a[2].replace(/deg$/i, ''));
    const al = alphaOf(a[3]);
    if (![L, C, h, al].every(Number.isFinite)) return { ok: false, error: 'Invalid OKLCH value' };
    if (L < 0 || L > 1) return { ok: false, error: 'L must be 0 to 1' };
    if (C < 0 || C > 0.5) return { ok: false, error: 'C must be 0 to 0.5' };
    return { ok: true, colour: fromOklch(L, C, ((h % 360) + 360) % 360, al) };
  }

  return { ok: false, error: 'Unrecognised colour format' };
}

export function isValidHexColour(str) {
  return isHex(str);
}
