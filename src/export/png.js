// PNG export (browser only). Draws the SAME SVG string the preview shows, so blend modes and the embedded image
// composite exactly as the browser composites them. The canvas is used for export only.

import { checkSize, withDpi } from './png-meta.js';

/**
 * @param svg   the exported SVG string (image layer embedded as a data: URL)
 * @param opts  { w, h }  target size in pixels, including bleed;  dpi
 * @returns Blob (image/png) with a pHYs chunk
 */
export async function svgToPng(svg, { w, h, dpi = 96 }) {
  const size = checkSize(w, h);
  if (!size.ok) throw new Error(size.error);
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.src = url;
    try { await img.decode(); } catch { throw new Error('The browser could not draw this design to PNG'); }
    const canvas = document.createElement('canvas');
    canvas.width = size.w; canvas.height = size.h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Not enough memory for a PNG this size. Choose a smaller scale.');
    ctx.drawImage(img, 0, 0, size.w, size.h);
    const blob = await new Promise((res) => canvas.toBlob(res, 'image/png'));
    if (!blob) throw new Error('Not enough memory for a PNG this size. Choose a smaller scale.');
    const bytes = withDpi(new Uint8Array(await blob.arrayBuffer()), dpi);
    return new Blob([bytes], { type: 'image/png' });
  } finally { URL.revokeObjectURL(url); }
}
