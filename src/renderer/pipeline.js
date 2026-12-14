// Render pipeline: document -> SVG string. Pure, DOM-free, shared by preview and every export.

import { runEngine } from '../engines/index.js';
import { frameFor, convert } from '../core/units.js';
import { paint } from '../colour/colour-engine.js';
import { applyTreatments, toVector } from '../core/vector.js';
import { remixScene, modeAvailability } from '../source/remix.js';
import { applySourceColours } from '../source/paint.js';
import { sourceValues } from '../source/params.js';
import { imageLayerMarkup } from './image-layer.js';
import { makePlacement } from '../source/sampler.js';
import { resolvePalette } from '../colour/colour-state.js';
import { serialize } from './serialize.js';
import { parseWordmark, wordmarkMarkup } from './wordmark.js';

const wordmarkCache = new Map();
function cachedWordmark(source) {
  if (!wordmarkCache.has(source)) {
    if (wordmarkCache.size > 8) wordmarkCache.clear();
    wordmarkCache.set(source, parseWordmark(source));
  }
  return wordmarkCache.get(source);
}

/**
 * @param doc            the document
 * @param registry       palette registry
 * @param opts           { cache, colourOverride, nodeIds, treatments, sources, imageHref }
 *                       imageHref(assetId) -> string|null: the href for the Source image when it is shown with a blend
 *                       (blob URL in preview, data URL in export)
 *                       sources: Map of asset id -> decoded source ({ kind, field, shapes, viewBox, aspect })
 *                       treatments: post-treatments run on the vector model between engine and colour
 *                       ({ id, params, apply(vectorModel, params) -> vectorModel }), see core/vector.js
 * @returns {{ svg, frame, params, warnings, estimate, refused, report, nodeCount, scene, vector(), source }}
 */
export function render(doc, registry, opts = {}) {
  const frame = frameFor(doc.artboard);
  const cache = opts.cache ?? {};
  const key = JSON.stringify([doc.engine, frame]);
  let gen;
  if (cache.gen && cache.gen.key === key) gen = cache.gen.value;
  else {
    gen = runEngine(doc.engine.id, doc.engine.style, doc.engine.params, frame);
    cache.gen = { key, value: gen };
  }
  if (gen.refused) return { svg: null, frame, params: gen.params, warnings: gen.warnings, estimate: gen.estimate, refused: true, report: null, nodeCount: 0 };

  // geometry after any post-treatments; cached with the engine result so colour changes never redo it
  let scene = gen.scene;
  let treatedKey = '';
  if (opts.treatments?.length) {
    const tkey = `${key}|${JSON.stringify(opts.treatments.map((t) => [t.id, t.params ?? null]))}`;
    treatedKey = tkey;
    if (cache.treated && cache.treated.key === tkey) scene = cache.treated.value;
    else {
      scene = applyTreatments(gen.scene, opts.treatments);
      cache.treated = { key: tkey, value: scene };
    }
  }

  // source remix: reshapes the scene from an uploaded image or SVG. Cached with the geometry.
  const sourceReport = { kind: 'procedural', mode: null, applied: false, pending: false, availability: null, warnings: [] };
  const ss = doc.source;
  const asset = ss && ss.kind !== 'procedural' ? ss.assets?.[ss.kind] : null;
  if (asset) {
    Object.assign(sourceReport, { kind: ss.kind, mode: ss.mode });
    const runtime = opts.sources?.get(asset.id);
    sourceReport.availability = modeAvailability(ss.kind, scene);
    if (!runtime) sourceReport.pending = true;
    else if (sourceReport.availability[ss.mode]?.enabled) {
      const rkey = `${key}|${treatedKey}|${JSON.stringify([ss.mode, ss.params, asset.id])}`;
      let rem;
      if (cache.remixed && cache.remixed.key === rkey) rem = cache.remixed.value;
      else {
        rem = remixScene(scene, frame, sourceValues(ss), ss.mode, runtime);
        cache.remixed = { key: rkey, value: rem };
      }
      scene = rem.scene;
      sourceReport.applied = rem.applied;
      sourceReport.warnings = rem.warnings;
    } else sourceReport.warnings = [`${ss.mode}: ${sourceReport.availability[ss.mode]?.reason ?? 'not available'}`];
  }

  const colour = opts.colourOverride ?? doc.colour;
  let { painted, report } = paint(scene, colour, { registry });
  if (sourceReport.applied) {
    const pal = resolvePalette(colour, registry);
    painted = applySourceColours(painted, colour.activeSlots.filter((i) => i < pal.length).map((i) => pal[i].hex));
  }
  const bleed = convert(doc.bleed, doc.artboard.unit, frame.unit);
  const warnings = gen.warnings.slice();
  warnings.push(...sourceReport.warnings);
  let wordmark = null;
  if (doc.logo?.enabled && doc.logo.source) {
    const wm = cachedWordmark(doc.logo.source);
    if (wm.ok) wordmark = wordmarkMarkup(wm, doc.logo, frame);
    else warnings.push(`Wordmark not drawn: ${wm.error}`);
  }
  // image layer (opt-in): a raster picture with a blend mode, added only when the user has one
  const imageReport = { present: false, pending: false, mode: null, order: null };
  let imageLayer = null;
  const il = doc.imageLayer;
  const imgAsset = ss?.kind === 'image' ? ss.assets?.image : null;   // the Source image itself, no second file
  if (il?.visible && imgAsset) {
    imageReport.mode = il.mode;
    imageReport.order = il.order;
    const href = opts.imageHref ? opts.imageHref(imgAsset.id) : null;
    if (href) {
      const place = makePlacement(sourceValues(ss), frame, imgAsset.w / imgAsset.h);
      imageLayer = imageLayerMarkup(il, { href, place, frame, bleed });
      imageReport.present = true;
    } else imageReport.pending = true;
  }
  const svg = serialize(painted, { artboard: doc.artboard, global: doc.global, bleed, title: doc.project.name, nodeIds: opts.nodeIds, wordmark, imageLayer });
  const nodeCount = scene.layers.reduce((a, l) => a + l.nodes.length, 0);
  let vec = null;
  return { svg, frame, params: gen.params, warnings, estimate: gen.estimate, refused: false, report, nodeCount, scene, vector: () => (vec ??= toVector(scene)), source: sourceReport, imageLayer: imageReport };
}
