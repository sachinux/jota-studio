// Style thumbnails. Real output of the real pipeline (same code as the preview and the export), rendered
// small, colour-painted with the document's current palette, and shown as <img src=blob:>. Browser only.
//
// - Renders lazily, one batch per animation frame with a time budget, so scrolling never stalls.
// - Geometry is cached per style, so a palette change repaints without regenerating any geometry.
// - Results are cached by style + colour state (least recently used, capped); URLs are revoked on eviction
//   unless a card is still showing them.

import { createDefaultDoc } from '../presets/doc.js';
import { render } from '../renderer/pipeline.js';

const SIZE = 160;      // px, artboard of every thumbnail
const MAX_ENTRIES = 240;
const BUDGET_MS = 10;

export function createThumbnails({ registry, defaults }) {
  const base = createDefaultDoc(registry, defaults);
  base.artboard = { w: SIZE, h: SIZE, unit: 'px', preset: 'custom' };
  base.logo = { ...base.logo, enabled: false };

  const geometry = new Map();   // style key -> pipeline cache (geometry only)
  const urls = new Map();       // result key -> blob URL, oldest first
  const inUse = new Set();      // result keys currently shown by a card
  const colourIds = new WeakMap();
  let nextColourId = 1;
  const queue = [];
  let pumping = false;

  const colourId = (c) => {
    let id = colourIds.get(c);
    if (!id) { id = nextColourId++; colourIds.set(c, id); }
    return id;
  };
  const keyOf = (engineId, styleId, colour) => `${engineId}/${styleId}|${colourId(colour)}`;

  function draw(engineId, styleId, colour) {
    const sk = `${engineId}/${styleId}`;
    if (!geometry.has(sk)) geometry.set(sk, {});
    const doc = { ...base, engine: { id: engineId, style: styleId, params: {} } };
    try {
      const r = render(doc, registry, { cache: geometry.get(sk), colourOverride: colour });
      return r.svg ? URL.createObjectURL(new Blob([r.svg], { type: 'image/svg+xml' })) : null;
    } catch { return null; }
  }

  function remember(key, url) {
    urls.set(key, url);
    if (urls.size <= MAX_ENTRIES) return;
    for (const [k, u] of urls) {
      if (urls.size <= MAX_ENTRIES) break;
      if (inUse.has(k)) continue;
      if (u) URL.revokeObjectURL(u);
      urls.delete(k);
    }
  }

  function pump() {
    pumping = false;
    const t0 = performance.now();
    while (queue.length && performance.now() - t0 < BUDGET_MS) {
      const job = queue.shift();
      if (!job.alive()) continue;
      let url = urls.get(job.key);
      if (url === undefined) { url = draw(job.engineId, job.styleId, job.colour); remember(job.key, url); }
      job.done(url, job.key);
    }
    if (queue.length) { pumping = true; requestAnimationFrame(pump); }
  }

  return {
    keyOf,
    /** Calls done(url, key) now if cached, otherwise on a later frame. alive() lets the caller withdraw. */
    request(engineId, styleId, colour, done, alive = () => true) {
      const key = keyOf(engineId, styleId, colour);
      const hit = urls.get(key);
      if (hit !== undefined) { urls.delete(key); urls.set(key, hit); done(hit, key); return; }
      queue.push({ key, engineId, styleId, colour, done, alive });
      if (!pumping) { pumping = true; requestAnimationFrame(pump); }
    },
    pin: (key) => inUse.add(key),
    unpin: (key) => inUse.delete(key),
    get size() { return urls.size; },
  };
}
