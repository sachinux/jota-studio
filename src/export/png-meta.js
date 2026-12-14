// PNG helpers that need no browser: size caps, the pHYs (physical size) chunk, CRC32. Pure and testable.

export const MAX_SIDE = 16384;
export const MAX_PIXELS = 120e6;

/** Check a target size. Returns { ok, w, h, error? } with whole pixels. */
export function checkSize(w, h) {
  const W = Math.round(w), H = Math.round(h);
  if (!(W >= 1 && H >= 1)) return { ok: false, w: W, h: H, error: 'Export size is empty' };
  if (W > MAX_SIDE || H > MAX_SIDE) return { ok: false, w: W, h: H, error: `PNG would be ${W} × ${H} px. The limit is ${MAX_SIDE} px per side. Choose a smaller scale.` };
  if (W * H > MAX_PIXELS) return { ok: false, w: W, h: H, error: `PNG would be ${(W * H / 1e6).toFixed(0)} megapixels. The limit is ${MAX_PIXELS / 1e6} megapixels. Choose a smaller scale.` };
  return { ok: true, w: W, h: H };
}

let table = null;
export function crc32(bytes) {
  if (!table) {
    table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0; }
  }
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = table[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Return a copy of a PNG with a pHYs chunk (pixels per metre from dpi), replacing any existing one. */
export function withDpi(png, dpi) {
  const u = png instanceof Uint8Array ? png : new Uint8Array(png);
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (u.length < 33 || sig.some((b, i) => u[i] !== b)) throw new Error('Not a PNG');
  const view = new DataView(u.buffer, u.byteOffset, u.byteLength);
  // drop an existing pHYs, then insert ours straight after IHDR (it must come before IDAT)
  const parts = [u.subarray(0, 8)];
  let pos = 8;
  while (pos + 12 <= u.length) {
    const len = view.getUint32(pos);
    const type = String.fromCharCode(u[pos + 4], u[pos + 5], u[pos + 6], u[pos + 7]);
    const end = pos + 12 + len;
    if (type !== 'pHYs') parts.push(u.subarray(pos, end));
    if (type === 'IHDR') parts.push(physChunk(dpi));
    pos = end;
  }
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

function physChunk(dpi) {
  const ppm = Math.round(dpi / 0.0254);
  const c = new Uint8Array(21);
  const v = new DataView(c.buffer);
  v.setUint32(0, 9);
  c.set([0x70, 0x48, 0x59, 0x73], 4); // pHYs
  v.setUint32(8, ppm); v.setUint32(12, ppm); c[16] = 1; // unit: metre
  v.setUint32(17, crc32(c.subarray(4, 17)));
  return c;
}

/** Read the dpi back out of a PNG (for tests). Returns null without a pHYs chunk. */
export function readDpi(png) {
  const u = png instanceof Uint8Array ? png : new Uint8Array(png);
  const v = new DataView(u.buffer, u.byteOffset, u.byteLength);
  for (let pos = 8; pos + 12 <= u.length;) {
    const len = v.getUint32(pos);
    if (String.fromCharCode(u[pos + 4], u[pos + 5], u[pos + 6], u[pos + 7]) === 'pHYs' && u[pos + 16] === 1) return Math.round(v.getUint32(pos + 8) * 0.0254);
    pos += 12 + len;
  }
  return null;
}
