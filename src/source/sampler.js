// Placement and sampling. Placement maps artboard points into the source and back; the sampler reads the
// field there, applies brightness, contrast and inversion, and answers the questions the remix modes ask:
// brightness, colour, inside-the-shape, local gradient. Pure and deterministic.

import { reduceField } from './field.js';
import { multiply, translate, scale, rotate } from '../core/matrix.js';

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const DEG = Math.PI / 180;

/**
 * The source box on the artboard. With preserve-aspect the source is fitted inside the artboard (never
 * distorted); without it the source fills the artboard exactly. Scale, offset and rotation act about the
 * artboard centre.
 */
export function makePlacement(s, frame, aspect) {
  const W = frame.w, H = frame.h;
  let wb = W, hb = H;
  if (s.sAspect) { if (aspect >= W / H) hb = W / aspect; else wb = H * aspect; }
  const k = s.sScale / 100, rot = s.sRotation * DEG;
  const ox = (s.sX / 100) * W, oy = (s.sY / 100) * H;
  const cr = Math.cos(rot), sr = Math.sin(rot);
  const cx = W / 2 + ox, cy = H / 2 + oy;
  return {
    wb: wb * k, hb: hb * k, cx, cy, rot,
    /** artboard point -> unit source coordinates (0..1 inside the source) */
    toUnit(x, y) {
      const dx = x - cx, dy = y - cy;
      return [(cr * dx + sr * dy) / (wb * k) + 0.5, (-sr * dx + cr * dy) / (hb * k) + 0.5];
    },
    /** unit source coordinates -> artboard point */
    toArtboard(u, v) {
      const px = (u - 0.5) * wb * k, py = (v - 0.5) * hb * k;
      return [cx + cr * px - sr * py, cy + sr * px + cr * py];
    },
    /** matrix from a source space of size (w, h) at origin (x0, y0) to the artboard */
    matrixFor(w, h, x0 = 0, y0 = 0) {
      return multiply(translate(cx, cy), multiply(rotate(s.sRotation), multiply(scale((wb * k) / w, (hb * k) / h), translate(-w / 2 - x0, -h / 2 - y0))));
    },
  };
}

export function createSampler(field, s, frame) {
  const f = reduceField(field, s.sResolution);
  const place = makePlacement(s, frame, field.aspect);
  const c = Math.pow(4, s.sContrast / 100), b = (s.sBrightness / 100) * 0.5;
  const tone = (v) => { const t = clamp01((v - 0.5) * c + 0.5 + b); return s.sInvert ? 1 - t : t; };
  const by = s.sMaskBy === 'auto' || s.sMaskBy === undefined ? (field.hasAlpha ? 'alpha' : 'luminance') : s.sMaskBy;
  const thr = (s.sThreshold ?? 50) / 100;
  const cell = Math.max(frame.w, frame.h) / Math.max(f.w, f.h);
  const { w, h, data } = f;

  function at(x, y, out = {}) {
    const [u, v] = place.toUnit(x, y);
    if (u < 0 || u > 1 || v < 0 || v > 1) { out.r = out.g = out.b = out.a = out.lum = out.mask = 0; out.inside = false; return out; }
    const fx = u * w - 0.5, fy = v * h - 0.5;
    const x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
    let r = 0, g = 0, bl = 0, a = 0;
    for (let j = 0; j < 2; j++) {
      const yy = Math.min(h - 1, Math.max(0, y0 + j)), wy = j ? ty : 1 - ty;
      for (let i = 0; i < 2; i++) {
        const xx = Math.min(w - 1, Math.max(0, x0 + i)), wgt = wy * (i ? tx : 1 - tx);
        const o = (yy * w + xx) * 4, al = (data[o + 3] / 255) * wgt;
        r += data[o] * al; g += data[o + 1] * al; bl += data[o + 2] * al; a += al;
      }
    }
    if (a > 1e-9) { r /= a * 255; g /= a * 255; bl /= a * 255; } else { r = g = bl = 0; }
    r = tone(r); g = tone(g); bl = tone(bl);
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * bl;
    out.r = r; out.g = g; out.b = bl; out.a = a; out.lum = lum * a;
    out.mask = (by === 'alpha' ? a : lum * a) >= thr ? 1 : 0;
    out.inside = true;
    return out;
  }

  const tmp = {}, tmp2 = {};
  /** Gradient of brightness, per artboard unit. */
  function gradient(x, y) {
    const e = cell;
    const gx = (at(x + e, y, tmp).lum - at(x - e, y, tmp2).lum) / (2 * e);
    const gy = (at(x, y + e, tmp).lum - at(x, y - e, tmp2).lum) / (2 * e);
    return [gx, gy];
  }

  return { at, gradient, place, cell, field: f };
}

export const toHex = (r, g, b) => {
  const q = (v) => Math.max(0, Math.min(255, Math.round(v * 255))).toString(16).padStart(2, '0');
  return `#${q(r)}${q(g)}${q(b)}`.toUpperCase();
};
