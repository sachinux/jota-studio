import test from 'node:test';
import assert from 'node:assert/strict';
import { BLEND_MODES, IMAGE_LAYER_PARAMS, defaultImageLayer, sanitiseImageLayer, imageLayerMarkup } from '../src/renderer/image-layer.js';
import { makePlacement } from '../src/source/sampler.js';
import { SOURCE_DEFAULTS } from '../src/source/params.js';
import { crc32, withDpi, readDpi, checkSize, MAX_SIDE } from '../src/export/png-meta.js';
import { render } from '../src/renderer/pipeline.js';
import { createDefaultDoc, parseDoc, serializeDoc } from '../src/presets/doc.js';
import { registry, defaults } from './helpers.js';

const FRAME = { w: 1000, h: 500, unit: 'px' };
const ASSET = { id: 'a'.repeat(32), name: 'photo.png', mime: 'image/png', w: 400, h: 400, bytes: 1234 };
const layer = (p = {}) => ({ ...defaultImageLayer(), visible: true, ...p });
const place = (src = {}) => makePlacement({ ...SOURCE_DEFAULTS, ...src }, FRAME, 1);
// a document whose Source is the uploaded image; the blend settings apply to that same file
const docWith = (p = {}, src = {}) => {
  const d = createDefaultDoc(registry(), defaults());
  return { ...d, source: { ...d.source, kind: 'image', assets: { image: ASSET, svg: null }, ...src }, imageLayer: layer(p) };
};
const HREF = 'data:image/png;base64,AAAA';

test('blend modes: the 16 standard modes, CSS ids and Figma enum names', () => {
  assert.deepEqual(BLEND_MODES.map((m) => m.figma), ['NORMAL', 'MULTIPLY', 'SCREEN', 'OVERLAY', 'DARKEN', 'LIGHTEN', 'COLOR_DODGE', 'COLOR_BURN', 'HARD_LIGHT', 'SOFT_LIGHT', 'DIFFERENCE', 'EXCLUSION', 'HUE', 'SATURATION', 'COLOR', 'LUMINOSITY']);
  assert.equal(new Set(BLEND_MODES.map((m) => m.id)).size, 16);
  for (const m of BLEND_MODES) assert.equal(m.figma, m.id.toUpperCase().replace(/-/g, '_'));
});

test('settings: four blend controls, hidden by default, no file and no placement of their own', () => {
  assert.deepEqual(IMAGE_LAYER_PARAMS.map((d) => d.key), ['visible', 'mode', 'opacity', 'order']);
  assert.deepEqual(defaultImageLayer(), { visible: false, mode: 'normal', opacity: 100, order: 'above' });
});

test('markup: every mode carries CSS blend, metadata, clip and the original href', () => {
  for (const m of BLEND_MODES) {
    const out = imageLayerMarkup(layer({ mode: m.id }), { href: HREF, place: place(), frame: FRAME, bleed: 0 });
    assert.ok(out.markup.includes(`data-blend-mode="${m.id}"`));
    assert.ok(out.markup.includes(`data-figma-blend-mode="${m.figma}"`));
    assert.equal(out.markup.includes(`mix-blend-mode:${m.id}`), m.id !== 'normal');
    assert.equal(out.isolate, m.id !== 'normal');
    assert.ok(out.markup.includes('clip-path="url(#jota-image-clip)"') && out.markup.includes(`href="${HREF}"`));
  }
});

test('markup: sits exactly where Source placement puts the image', () => {
  const a = imageLayerMarkup(layer(), { href: HREF, place: place(), frame: FRAME });
  assert.ok(a.markup.includes('x="250" y="0" width="500" height="500"') && !a.markup.includes('transform='));
  const b = imageLayerMarkup(layer(), { href: HREF, place: place({ sScale: 50, sX: 10, sY: -20 }), frame: FRAME });
  assert.ok(b.markup.includes('x="475" y="25" width="250" height="250"'));
  const c = imageLayerMarkup(layer(), { href: HREF, place: place({ sRotation: 30 }), frame: FRAME });
  assert.ok(c.markup.includes('rotate(30 500 250)'));
});

test('markup: opacity, bleed clip and href escaping', () => {
  const out = imageLayerMarkup(layer({ opacity: 40 }), { href: 'x"><script>', place: place(), frame: FRAME, bleed: 10 });
  assert.ok(out.markup.includes(' opacity="0.4"') && out.markup.includes('data-opacity="40"'));
  assert.ok(out.markup.includes('x="-10" y="-10" width="1020" height="520"'));
  assert.ok(!out.markup.includes('<script>'));
  assert.ok(!imageLayerMarkup(layer(), { href: HREF, place: place(), frame: FRAME }).markup.includes(' opacity="'));
});

test('sanitise: bad values fall back, an old own file is dropped, no throw', () => {
  assert.deepEqual(sanitiseImageLayer(null).layer, defaultImageLayer());
  const { layer: l } = sanitiseImageLayer({ asset: ASSET, mode: 'bogus', opacity: 900, order: 'sideways', x: 5 });
  assert.deepEqual(Object.keys(l).sort(), ['mode', 'opacity', 'order', 'visible']);
  assert.equal(l.mode, 'normal'); assert.equal(l.opacity, 100); assert.equal(l.order, 'above');
  assert.equal(sanitiseImageLayer({ mode: 'multiply', visible: true }).layer.mode, 'multiply');
});

test('doc: round trip keeps the settings; documents without them still load', () => {
  const d = docWith({ mode: 'screen', opacity: 55, order: 'below' });
  const back = parseDoc(serializeDoc(d), registry(), defaults());
  assert.ok(back.ok);
  assert.deepEqual(back.doc.imageLayer, d.imageLayer);
  const old = JSON.parse(serializeDoc(createDefaultDoc(registry(), defaults())));
  delete old.imageLayer;
  assert.deepEqual(parseDoc(old, registry(), defaults()).doc.imageLayer, defaultImageLayer());
});

test('pipeline: no change unless shown; the layer is the Source image in the right place', () => {
  const none = createDefaultDoc(registry(), defaults());
  const base = render(none, registry(), {}).svg;
  assert.ok(!base.includes('<image') && !base.includes('mix-blend-mode') && !base.includes('isolation'));
  // hidden by default, even with an image uploaded and a mode chosen
  const hidden = render(docWith({ visible: false, mode: 'multiply' }), registry(), { imageHref: () => HREF, sources: new Map() });
  assert.ok(!hidden.svg.includes('<image') && !hidden.imageLayer.present);

  const above = render(docWith({ mode: 'multiply' }), registry(), { imageHref: () => HREF });
  assert.ok(above.imageLayer.present && above.svg.includes('<image') && above.svg.includes('isolation:isolate'));
  assert.ok(above.svg.indexOf('id="artwork-crop"') < above.svg.indexOf('id="image-layer"'));
  const below = render(docWith({ order: 'below' }), registry(), { imageHref: () => HREF });
  assert.ok(below.svg.indexOf('id="image-layer"') < below.svg.indexOf('id="artwork-crop"'));
  assert.ok(!below.svg.includes('isolation'));
});

test('pipeline: placement follows the Source controls, href is asked for the Source file', () => {
  const asked = [];
  const r = render(docWith({}, { params: { sScale: 50 } }), registry(), { imageHref: (id) => { asked.push(id); return HREF; } });
  assert.deepEqual([...new Set(asked)], [ASSET.id]);
  const w = Number(r.svg.match(/<image [^>]*width="([\d.]+)"/)[1]);
  const full = Number(render(docWith(), registry(), { imageHref: () => HREF }).svg.match(/<image [^>]*width="([\d.]+)"/)[1]);
  assert.ok(Math.abs(w * 2 - full) < 0.01);
});

test('pipeline: only an image Source can be blended; pending without an href; deterministic', () => {
  assert.ok(render(docWith({}), registry(), {}).imageLayer.pending);
  const svgSrc = docWith({}, { kind: 'svg' });
  assert.ok(!render(svgSrc, registry(), { imageHref: () => HREF }).svg.includes('<image'));
  const proc = docWith({}, { kind: 'procedural' });
  assert.ok(!render(proc, registry(), { imageHref: () => HREF }).svg.includes('<image'));
  const a = render(docWith({ mode: 'hue' }, { params: { sRotation: 12 } }), registry(), { imageHref: () => HREF }).svg;
  assert.equal(a, render(docWith({ mode: 'hue' }, { params: { sRotation: 12 } }), registry(), { imageHref: () => HREF }).svg);
});

/* ---------- PNG metadata ---------- */

const tinyPng = () => {
  const ihdr = new Uint8Array(25); const v = new DataView(ihdr.buffer);
  v.setUint32(0, 13); ihdr.set([0x49, 0x48, 0x44, 0x52], 4); v.setUint32(8, 1); v.setUint32(12, 1); ihdr[16] = 8; ihdr[17] = 6;
  v.setUint32(21, crc32(ihdr.subarray(4, 21)));
  const iend = new Uint8Array([0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);
  const out = new Uint8Array(8 + 25 + 12);
  out.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]); out.set(ihdr, 8); out.set(iend, 33);
  return out;
};

test('png: crc32 known value, pHYs inserted after IHDR and replaced on repeat', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  const a = withDpi(tinyPng(), 192);
  assert.equal(readDpi(a), 192);
  assert.equal(a.length, tinyPng().length + 21);
  assert.equal(String.fromCharCode(...a.subarray(37, 41)), 'pHYs');
  const b = withDpi(a, 384);
  assert.equal(readDpi(b), 384); assert.equal(b.length, a.length);
  assert.throws(() => withDpi(new Uint8Array(40), 96));
});

test('png: size caps', () => {
  assert.ok(checkSize(1080, 1080).ok);
  assert.ok(!checkSize(MAX_SIDE + 1, 10).ok);
  assert.ok(!checkSize(15000, 15000).ok);
  assert.ok(!checkSize(0, 10).ok);
});
