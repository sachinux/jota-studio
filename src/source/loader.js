// Source loader (browser only). Turns an uploaded file into a decoded source for the remix:
//   image  PNG, JPG or WebP, checked by magic bytes, decoded by the browser, reduced on a Canvas
//   svg    parsed and sanitised by parseSvgSource (never inserted into the page), then rasterised from the
//          SANITISED markup so the analysis field matches the shapes the remix will use
// The original bytes are returned untouched for storage. Nothing here touches the network.

import { createField, FIELD_MAX } from './field.js';
import { parseSvgSource, sanitisedMarkup, MAX_SVG_CHARS } from './svg-source.js';

export const MAX_FILE_BYTES = 20 * 1024 * 1024;
export const MAX_PIXELS = 64e6;
export const ACCEPT = 'image/png,image/jpeg,image/webp,image/svg+xml,.png,.jpg,.jpeg,.webp,.svg';

/** What the bytes really are, whatever the file name or MIME type claims. */
export function sniff(bytes) {
  const u = new Uint8Array(bytes.slice ? bytes.slice(0, 16) : bytes);
  if (u[0] === 0x89 && u[1] === 0x50 && u[2] === 0x4e && u[3] === 0x47) return 'image/png';
  if (u[0] === 0xff && u[1] === 0xd8 && u[2] === 0xff) return 'image/jpeg';
  if (u[0] === 0x52 && u[1] === 0x49 && u[2] === 0x46 && u[3] === 0x46 && u[8] === 0x57 && u[9] === 0x45 && u[10] === 0x42 && u[11] === 0x50) return 'image/webp';
  const head = new TextDecoder('utf-8').decode(new Uint8Array(bytes.slice ? bytes.slice(0, 4096) : bytes)).replace(/^﻿/, '').trimStart();
  if (head.startsWith('<') && /<svg[\s>]/i.test(head)) return 'image/svg+xml';
  return null;
}

async function contentId(bytes) {
  try {
    if (globalThis.crypto?.subtle) {
      const d = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
      return [...d.slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('');
    }
  } catch { /* insecure context: fall through */ }
  const u = new Uint8Array(bytes);
  let a = 0x811c9dc5, b = 0x01000193 ^ u.length;
  for (let i = 0; i < u.length; i++) { a = Math.imul(a ^ u[i], 16777619); b = Math.imul(b + u[i] + i, 2246822519) ^ (b >>> 13); }
  const hex = (n) => (n >>> 0).toString(16).padStart(8, '0');
  return hex(a) + hex(b) + hex(a ^ b) + hex(u.length);
}

function canvasOf(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

/** Draw a bitmap or image into RGBA analysis pixels, halving step by step so thin detail is averaged, not skipped. */
function rasterise(drawable, sw, sh) {
  const s = Math.min(1, FIELD_MAX / Math.max(sw, sh));
  const tw = Math.max(1, Math.round(sw * s)), th = Math.max(1, Math.round(sh * s));
  let src = drawable, w = sw, h = sh;
  while (w >= tw * 2 && h >= th * 2) {
    const c = canvasOf(Math.ceil(w / 2), Math.ceil(h / 2));
    const x = c.getContext('2d');
    x.imageSmoothingQuality = 'high';
    x.drawImage(src, 0, 0, c.width, c.height);
    src = c; w = c.width; h = c.height;
  }
  const out = canvasOf(tw, th);
  const ctx = out.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, tw, th);
  const img = ctx.getImageData(0, 0, tw, th);
  return createField(tw, th, new Uint8ClampedArray(img.data));
}

const clipName = (n) => String(n || 'Untitled').replace(/[\u0000-\u001f]/g, '').slice(0, 160) || 'Untitled';

/**
 * @param bytes ArrayBuffer of the original file
 * @returns { kind: 'image'|'svg', meta, source, warnings }  source = what render() needs
 */
export async function decodeSource(bytes, name = 'Untitled') {
  if (bytes.byteLength > MAX_FILE_BYTES) throw new Error('File is larger than 20 MB');
  const mime = sniff(bytes);
  if (!mime) throw new Error('Not a PNG, JPG, WebP or SVG file');
  const id = await contentId(bytes);

  if (mime === 'image/svg+xml') {
    const text = new TextDecoder('utf-8').decode(bytes);
    if (text.length > MAX_SVG_CHARS) throw new Error('SVG is too large');
    const model = parseSvgSource(text);
    if (!model.ok) throw new Error(`SVG rejected: ${model.error}`);
    // well-formedness by the browser parser, as for the wordmark; the result is discarded, never attached to the page
    const dom = new DOMParser().parseFromString(text, 'image/svg+xml');
    if (dom.querySelector('parsererror')) throw new Error('SVG rejected: not well-formed XML');
    const long = Math.max(model.viewBox.w, model.viewBox.h);
    const k = FIELD_MAX / long;
    const tw = Math.max(1, Math.round(model.viewBox.w * k)), th = Math.max(1, Math.round(model.viewBox.h * k));
    const url = URL.createObjectURL(new Blob([sanitisedMarkup(model, tw, th)], { type: 'image/svg+xml' }));
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const field = rasterise(img, tw, th);
      return {
        kind: 'svg',
        meta: { id, name: clipName(name), mime, w: Math.round(model.viewBox.w), h: Math.round(model.viewBox.h), bytes: bytes.byteLength },
        source: { kind: 'svg', field, shapes: model.shapes, viewBox: model.viewBox, aspect: model.aspect },
        warnings: model.warnings ?? [],
      };
    } finally { URL.revokeObjectURL(url); }
  }

  let bmp;
  try { bmp = await createImageBitmap(new Blob([bytes], { type: mime })); } catch { throw new Error('This image could not be decoded'); }
  try {
    if (bmp.width * bmp.height > MAX_PIXELS) throw new Error('Image is larger than 64 megapixels');
    const field = rasterise(bmp, bmp.width, bmp.height);
    return {
      kind: 'image',
      meta: { id, name: clipName(name), mime, w: bmp.width, h: bmp.height, bytes: bytes.byteLength },
      source: { kind: 'image', field, aspect: bmp.width / bmp.height },
      warnings: [],
    };
  } finally { bmp.close?.(); }
}

export async function decodeFile(file) {
  if (file.size > MAX_FILE_BYTES) throw new Error('File is larger than 20 MB');
  const bytes = await file.arrayBuffer();
  const out = await decodeSource(bytes, file.name);
  return { ...out, bytes };
}

/** Markup for a preview the page can show with <img src=blob:>. The sanitised model for SVG, the original bytes for images. */
export function previewBlob(rec, decoded) {
  if (decoded?.kind === 'svg') return new Blob([sanitisedMarkup({ shapes: decoded.source.shapes, viewBox: decoded.source.viewBox }, decoded.source.viewBox.w, decoded.source.viewBox.h)], { type: 'image/svg+xml' });
  return new Blob([rec.bytes], { type: rec.mime });
}
