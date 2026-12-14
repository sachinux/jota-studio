// Source field: an RGBA raster of the uploaded artwork at analysis size (long side at most FIELD_MAX).
// The browser loader fills it from a Canvas; everything after that is pure and testable. Straight (not
// premultiplied) alpha, 8 bits per channel, row-major.

export const FIELD_MAX = 512;

export function createField(w, h, data) {
  if (!(w > 0 && h > 0) || data.length !== w * h * 4) throw new Error('Source field: size does not match data');
  let translucent = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] < 250) translucent++;
  return { w, h, data, aspect: w / h, hasAlpha: translucent / (w * h) > 0.005 };
}

const cache = new WeakMap();

/** Area-averaged copy no larger than maxSide on its long side (premultiplied, so edges stay clean). */
export function reduceField(f, maxSide) {
  const m = Math.max(1, Math.round(maxSide));
  if (Math.max(f.w, f.h) <= m) return f;
  const hit = cache.get(f)?.get(m);
  if (hit) return hit;
  const s = m / Math.max(f.w, f.h);
  const nw = Math.max(1, Math.round(f.w * s)), nh = Math.max(1, Math.round(f.h * s));
  const out = new Uint8ClampedArray(nw * nh * 4);
  const kx = f.w / nw, ky = f.h / nh;
  for (let y = 0; y < nh; y++) {
    const y0 = y * ky, y1 = (y + 1) * ky;
    for (let x = 0; x < nw; x++) {
      const x0 = x * kx, x1 = (x + 1) * kx;
      let r = 0, g = 0, b = 0, a = 0, wsum = 0;
      for (let yy = Math.floor(y0); yy < Math.min(f.h, Math.ceil(y1)); yy++) {
        const wy = Math.min(yy + 1, y1) - Math.max(yy, y0);
        for (let xx = Math.floor(x0); xx < Math.min(f.w, Math.ceil(x1)); xx++) {
          const w = wy * (Math.min(xx + 1, x1) - Math.max(xx, x0));
          const i = (yy * f.w + xx) * 4, al = f.data[i + 3] / 255;
          r += f.data[i] * al * w; g += f.data[i + 1] * al * w; b += f.data[i + 2] * al * w; a += al * w; wsum += w;
        }
      }
      const o = (y * nw + x) * 4;
      if (a > 0) { out[o] = r / a; out[o + 1] = g / a; out[o + 2] = b / a; }
      out[o + 3] = wsum > 0 ? (a / wsum) * 255 : 0;
    }
  }
  const red = { w: nw, h: nh, data: out, aspect: f.aspect, hasAlpha: f.hasAlpha };
  if (!cache.has(f)) cache.set(f, new Map());
  cache.get(f).set(m, red);
  return red;
}
