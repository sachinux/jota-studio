import test from 'node:test';
import assert from 'node:assert/strict';
import { createField, reduceField } from '../src/source/field.js';
import { makePlacement, createSampler } from '../src/source/sampler.js';
import { remixScene, modeAvailability } from '../src/source/remix.js';
import { applySourceColours, nearestColour, mixHex } from '../src/source/paint.js';
import { parsePathData } from '../src/source/path-data.js';
import { parseSvgSource, sanitisedMarkup } from '../src/source/svg-source.js';
import { SOURCE_PARAMS, SOURCE_DEFAULTS, defaultSource, sanitiseSource, sourceValues } from '../src/source/params.js';
import { isVisible } from '../src/core/schema.js';
import { circle, rect, line, createScene, layer, nodeBBox, nodeCentroid, geometrySignature } from '../src/core/scene.js';
import { render } from '../src/renderer/pipeline.js';
import { createDefaultDoc, parseDoc, serializeDoc } from '../src/presets/doc.js';
import { runEngine } from '../src/engines/index.js';
import { registry, defaults, checkSvg, sceneNodes } from './helpers.js';

const FRAME = { w: 1000, h: 1000, unit: 'px' };

/** Raster field from a function (x01, y01) -> [r,g,b,a] (0..255). */
function fieldOf(w, h, fn) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set(fn((x + 0.5) / w, (y + 0.5) / h), (y * w + x) * 4);
  return createField(w, h, data);
}
const WHITE = [255, 255, 255, 255], BLACK = [0, 0, 0, 255];
const halves = () => fieldOf(64, 64, (x) => (x < 0.5 ? WHITE : BLACK)); // white left, black right
const ramp = () => fieldOf(64, 64, (x) => { const v = Math.round(x * 255); return [v, v, v, 255]; });
const imageSrc = (field) => ({ kind: 'image', field, aspect: field.aspect });
const values = (p = {}) => ({ ...SOURCE_DEFAULTS, ...p });
const sceneOf = (nodes) => createScene(FRAME, [layer('artwork', nodes)]);
const dots = () => {
  const out = [];
  for (let j = 0; j < 10; j++) for (let i = 0; i < 10; i++) out.push(circle(50 + i * 100, 50 + j * 100, 20, { id: `d${j}.${i}`, seq: j * 10 + i }));
  return out;
};

/* ---------- placement and sampling ---------- */

test('placement: unit and artboard coordinates are inverse for any scale, offset and rotation', () => {
  for (const s of [values(), values({ sScale: 250, sX: 12, sY: -30, sRotation: 37 }), values({ sAspect: false, sRotation: -90, sScale: 40 })]) {
    const p = makePlacement(s, { w: 1200, h: 800 }, 2);
    for (const [x, y] of [[0, 0], [600, 400], [1000, 120], [33, 777]]) {
      const [u, v] = p.toUnit(x, y);
      const [bx, by] = p.toArtboard(u, v);
      assert.ok(Math.abs(bx - x) < 1e-6 && Math.abs(by - y) < 1e-6);
    }
  }
});

test('placement: preserve aspect fits inside the artboard, off fills it', () => {
  const fit = makePlacement(values(), { w: 1000, h: 1000 }, 2);
  assert.equal(fit.wb, 1000);
  assert.equal(fit.hb, 500);
  const fill = makePlacement(values({ sAspect: false }), { w: 1000, h: 1000 }, 2);
  assert.equal(fill.wb, 1000);
  assert.equal(fill.hb, 1000);
  const tall = makePlacement(values(), { w: 1000, h: 1000 }, 0.5);
  assert.equal(tall.wb, 500);
  assert.equal(tall.hb, 1000);
});

test('placement: scale, offset and rotation move the source box as asked', () => {
  const p = makePlacement(values({ sScale: 50, sX: 10, sY: -20 }), FRAME, 1);
  assert.deepEqual(p.toArtboard(0.5, 0.5), [600, 300]);
  assert.equal(p.wb, 500);
  const r = makePlacement(values({ sRotation: 90 }), FRAME, 1);
  const [x, y] = r.toArtboard(1, 0.5); // right edge midpoint turns to the bottom
  assert.ok(Math.abs(x - 500) < 1e-6 && Math.abs(y - 1000) < 1e-6);
});

test('sampler: reads colour and brightness, and is zero outside the source', () => {
  const s = createSampler(halves(), values({ sScale: 50 }), FRAME);
  const o = s.at(375, 500); // inside, left half (white)
  assert.ok(o.inside && o.lum > 0.99 && o.mask === 1);
  const b = s.at(625, 500);
  assert.ok(b.inside && b.lum < 0.01 && b.mask === 0);
  const out = s.at(10, 10);
  assert.equal(out.inside, false);
  assert.equal(out.mask, 0);
});

test('sampler: brightness, contrast, invert and threshold behave', () => {
  const grey = fieldOf(16, 16, () => [128, 128, 128, 255]);
  const lum = (p) => createSampler(grey, values(p), FRAME).at(500, 500).lum;
  assert.ok(Math.abs(lum({}) - 128 / 255) < 0.01);
  assert.ok(lum({ sBrightness: 40 }) > lum({}));
  assert.ok(lum({ sBrightness: -40 }) < lum({}));
  assert.ok(Math.abs(lum({ sInvert: true }) - (1 - 128 / 255)) < 0.01);
  const lighter = fieldOf(16, 16, () => [200, 200, 200, 255]);
  const lumL = (p) => createSampler(lighter, values(p), FRAME).at(500, 500).lum;
  assert.ok(lumL({ sContrast: 60 }) > lumL({}), 'contrast pushes light values lighter');
  const mask = (p) => createSampler(grey, values(p), FRAME).at(500, 500).mask;
  assert.equal(mask({ sThreshold: 40 }), 1);
  assert.equal(mask({ sThreshold: 60 }), 0);
});

test('sampler: transparent pixels give an alpha mask, and auto picks alpha when the image has any', () => {
  const f = fieldOf(32, 32, (x) => (x < 0.5 ? [0, 0, 0, 255] : [0, 0, 0, 0]));
  assert.equal(f.hasAlpha, true);
  const s = createSampler(f, values(), FRAME);
  assert.equal(s.at(250, 500).mask, 1, 'black but opaque counts as shape');
  assert.equal(s.at(750, 500).mask, 0);
});

test('field: reduction keeps the aspect ratio and averages area', () => {
  const f = fieldOf(400, 200, (x) => (x < 0.5 ? WHITE : BLACK));
  const r = reduceField(f, 100);
  assert.equal(r.w, 100);
  assert.equal(r.h, 50);
  assert.equal(r.data[3], 255);
  assert.equal(reduceField(f, 100), r, 'cached');
  assert.equal(reduceField(f, 1000), f, 'never enlarged');
  assert.throws(() => createField(2, 2, new Uint8ClampedArray(3)));
});

/* ---------- mask and inverse ---------- */

test('mask and inverse split the elements exactly, with nothing lost or doubled', () => {
  const sc = sceneOf(dots());
  const src = imageSrc(halves());
  const m = remixScene(sc, FRAME, values(), 'mask', src);
  const inv = remixScene(sc, FRAME, values(), 'inverse', src);
  assert.ok(m.applied && inv.applied);
  const a = m.scene.layers[0].nodes, b = inv.scene.layers[0].nodes;
  assert.equal(a.length + b.length, 100);
  assert.equal(a.length, 50);
  assert.ok(a.every((n) => n.cx < 500));
  assert.ok(b.every((n) => n.cx > 500));
  assert.equal(new Set([...a, ...b].map((n) => n.hints.id)).size, 100);
});

test('mask intensity below 100 lets some outside elements through, and the same ones every time', () => {
  const sc = sceneOf(dots());
  const src = imageSrc(halves());
  const v = values({ sIntensity: 60 });
  const r1 = remixScene(sc, FRAME, v, 'mask', src).scene.layers[0].nodes;
  const r2 = remixScene(sc, FRAME, v, 'mask', src).scene.layers[0].nodes;
  assert.ok(r1.length > 50 && r1.length < 100);
  assert.deepEqual(r1.map((n) => n.hints.id), r2.map((n) => n.hints.id));
  assert.equal(remixScene(sc, FRAME, values({ sIntensity: 0 }), 'mask', src).scene.layers[0].nodes.length, 100);
});

test('mask density thins what remains and never adds', () => {
  const sc = sceneOf(dots());
  const src = imageSrc(halves());
  const full = remixScene(sc, FRAME, values(), 'mask', src).scene.layers[0].nodes;
  const half = remixScene(sc, FRAME, values({ sDensity: 50 }), 'mask', src).scene.layers[0].nodes;
  assert.ok(half.length < full.length && half.length > 5);
  const ids = new Set(full.map((n) => n.hints.id));
  assert.ok(half.every((n) => ids.has(n.hints.id)));
  assert.equal(remixScene(sc, FRAME, values({ sDensity: 0 }), 'mask', src).scene.layers[0].nodes.length, 0);
});

test('mask cuts a stroke exactly at the source edge', () => {
  const sc = sceneOf([line(0, 500, 1000, 500, { id: 'l', kind: 'stroke', strokeWidth: 6 })]);
  const src = imageSrc(halves());
  const m = remixScene(sc, FRAME, values({ sIntensity: 100 }), 'mask', src).scene.layers[0].nodes;
  assert.equal(m.length, 1);
  const b = nodeBBox(m[0]);
  assert.ok(b.x0 < 1 && Math.abs(b.x1 - 500) < 2, `cut at ${b.x1}`);
  const inv = remixScene(sc, FRAME, values({ sIntensity: 100 }), 'inverse', src).scene.layers[0].nodes;
  const bi = nodeBBox(inv[0]);
  assert.ok(Math.abs(bi.x0 - 500) < 2 && bi.x1 > 999);
  assert.equal(m[0].hints.kind, 'stroke');
  assert.equal(m[0].style.strokeWidth, 6);
});

test('a stroke wholly inside the mask is returned untouched', () => {
  const l = line(0, 500, 400, 500, { id: 'l', kind: 'stroke', strokeWidth: 4 });
  const out = remixScene(sceneOf([l]), FRAME, values(), 'mask', imageSrc(halves())).scene.layers[0].nodes;
  assert.equal(out.length, 1);
  assert.equal(out[0], l);
});

/* ---------- luminance ---------- */

test('luminance: element size follows source brightness, monotonic along a ramp', () => {
  const row = [];
  for (let i = 0; i < 9; i++) row.push(circle(60 + i * 110, 500, 40, { id: `c${i}`, seq: i }));
  const out = remixScene(sceneOf(row), FRAME, values({ sMin: 10, sMax: 100 }), 'luminance', imageSrc(ramp())).scene.layers[0].nodes;
  assert.equal(out.length, 9);
  for (let i = 1; i < out.length; i++) assert.ok(out[i].r > out[i - 1].r, `r${i}`);
  assert.ok(out.every((n) => n.r <= 40 + 1e-9));
  assert.ok(out.every((n, i) => Math.abs(n.cx - (60 + i * 110)) < 1e-9), 'scaled about its own centre');
});

test('luminance: intensity 0 leaves the artwork alone, and inverse brightness flips the order', () => {
  const row = [circle(100, 500, 40, { id: 'a' }), circle(900, 500, 40, { id: 'b' })];
  const same = remixScene(sceneOf(row), FRAME, values({ sIntensity: 0 }), 'luminance', imageSrc(ramp())).scene.layers[0].nodes;
  assert.deepEqual(same.map((n) => n.r), [40, 40]);
  const inv = remixScene(sceneOf(row), FRAME, values({ sInvert: true }), 'luminance', imageSrc(ramp())).scene.layers[0].nodes;
  assert.ok(inv[0].r > inv[1].r);
});

test('luminance: a stroke becomes a ribbon whose width follows brightness', () => {
  const sc = sceneOf([line(50, 500, 950, 500, { id: 'l', kind: 'stroke', strokeWidth: 20 })]);
  const out = remixScene(sc, FRAME, values({ sMin: 0, sMax: 100 }), 'luminance', imageSrc(ramp())).scene.layers[0].nodes;
  assert.equal(out.length, 1);
  assert.equal(out[0].hints.kind, 'fill');
  assert.equal(out[0].style.strokeWidth, 0);
  const pts = out[0].sub.flatMap((s) => s.pts);
  const widthNear = (x) => {
    const near = pts.filter((p) => Math.abs(p[0] - x) < 25);
    return Math.max(...near.map((p) => p[1])) - Math.min(...near.map((p) => p[1]));
  };
  assert.ok(widthNear(850) > widthNear(550) && widthNear(550) > widthNear(150), 'wider where brighter');
  assert.ok(widthNear(850) < 20.5);
});

/* ---------- displacement ---------- */

test('displace: zero amount is the identity for move, and keeps shapes in place for warp', () => {
  const sc = sceneOf(dots());
  const move = remixScene(sc, FRAME, values({ sAmount: 0, sWarp: 'move' }), 'displace', imageSrc(halves())).scene.layers[0].nodes;
  assert.deepEqual(move.map((n) => [n.cx, n.cy]), sceneOf(dots()).layers[0].nodes.map((n) => [n.cx, n.cy]));
  const warp = remixScene(sc, FRAME, values({ sAmount: 0 }), 'displace', imageSrc(halves())).scene.layers[0].nodes;
  warp.forEach((n, i) => {
    const [x, y] = nodeCentroid(n);
    assert.ok(Math.abs(x - (50 + (i % 10) * 100)) < 0.5 && Math.abs(y - (50 + Math.floor(i / 10) * 100)) < 0.5);
  });
});

test('displace: a flat source moves nothing when following edges', () => {
  const flat = fieldOf(32, 32, () => [120, 120, 120, 255]);
  const out = remixScene(sceneOf(dots()), FRAME, values({ sAmount: 10, sWarp: 'move' }), 'displace', imageSrc(flat)).scene.layers[0].nodes;
  assert.ok(out.every((n, i) => n.cx === 50 + (i % 10) * 100));
});

test('displace: move shifts whole elements near an edge and keeps their size; warp reshapes them', () => {
  const sc = sceneOf([circle(480, 500, 30, { id: 'e' })]);
  const moved = remixScene(sc, FRAME, values({ sAmount: 8, sWarp: 'move' }), 'displace', imageSrc(halves())).scene.layers[0].nodes[0];
  assert.ok(Math.abs(moved.cx - 480) > 5, 'pushed along the brightness gradient');
  assert.equal(moved.r, 30);
  const warped = remixScene(sc, FRAME, values({ sAmount: 8 }), 'displace', imageSrc(halves())).scene.layers[0].nodes[0];
  assert.equal(warped.type, 'path');
  assert.ok(warped.sub[0].pts.length > 8);
});

test('displace: fixed angle moves along that angle by source brightness', () => {
  const sc = sceneOf([circle(100, 500, 20, { id: 'w' }), circle(900, 500, 20, { id: 'k' })]);
  const out = remixScene(sc, FRAME, values({ sAmount: 5, sDirection: 'angle', sAngle: 0, sWarp: 'move' }), 'displace', imageSrc(halves())).scene.layers[0].nodes;
  assert.ok(out[0].cx > 100, 'white pushes forward');
  assert.ok(out[1].cx < 900, 'black pushes back');
  assert.ok(Math.abs(out[0].cy - 500) < 1e-9);
});

/* ---------- colour ---------- */

test('colour mapping tags elements with the source colour and keeps geometry', () => {
  const src = imageSrc(fieldOf(32, 32, (x) => (x < 0.5 ? [255, 0, 0, 255] : [0, 0, 255, 255])));
  const sc = sceneOf(dots());
  const out = remixScene(sc, FRAME, values(), 'colour', src).scene.layers[0].nodes;
  assert.equal(out.length, 100);
  assert.equal(out[0].hints.src, '#FF0000');
  assert.equal(out[9].hints.src, '#0000FF');
  assert.deepEqual(out.map((n) => [n.cx, n.r]), dots().map((n) => [n.cx, n.r]));
});

test('colour mapping splits a stroke where the colour changes', () => {
  const src = imageSrc(fieldOf(32, 32, (x) => (x < 0.5 ? [255, 0, 0, 255] : [0, 0, 255, 255])));
  const out = remixScene(sceneOf([line(0, 500, 1000, 500, { id: 'l', kind: 'stroke', strokeWidth: 4 })]), FRAME, values(), 'colour', src).scene.layers[0].nodes;
  assert.equal(out.length, 2);
  assert.deepEqual(out.map((n) => n.hints.src), ['#FF0000', '#0000FF']);
  assert.ok(Math.abs(nodeBBox(out[0]).x1 - 500) < 30);
});

test('source colours: original keeps them, palette snaps to the nearest palette colour, intensity mixes', () => {
  const src = imageSrc(fieldOf(8, 8, () => [250, 10, 10, 255]));
  const sc = sceneOf([circle(500, 500, 50, { id: 'c' })]);
  const tagged = (v) => remixScene(sc, FRAME, values(v), 'colour', src).scene;
  const paintOf = (scene) => ({ ...scene, layers: scene.layers.map((l) => ({ ...l, nodes: l.nodes.map((n) => ({ ...n, paint: { fill: { hex: '#123456', opacity: 1 }, stroke: null } })) })) });
  const orig = applySourceColours(paintOf(tagged({ sColours: 'original' })), ['#00FF00', '#FF0000']);
  assert.match(orig.layers[0].nodes[0].paint.fill.hex, /^#FA0A0A$/i);
  const pal = applySourceColours(paintOf(tagged({ sColours: 'palette' })), ['#00FF00', '#FF3030', '#0000FF']);
  assert.equal(pal.layers[0].nodes[0].paint.fill.hex, '#FF3030');
  const mixed = applySourceColours(paintOf(tagged({ sColours: 'palette', sIntensity: 50 })), ['#FF3030']);
  assert.notEqual(mixed.layers[0].nodes[0].paint.fill.hex, '#FF3030');
  assert.notEqual(mixed.layers[0].nodes[0].paint.fill.hex, '#123456');
  assert.equal(nearestColour('#101010', ['#FFFFFF', '#222222']), '#222222');
  assert.equal(mixHex('#000000', '#FFFFFF', 0.5), '#808080');
});

/* ---------- symbol and overlay ---------- */

const STAR = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect x="10" y="10" width="80" height="80" fill="#C8F16A"/><circle cx="50" cy="50" r="20" fill="#182416"/></svg>';
function svgSource(text, fieldFn) {
  const model = parseSvgSource(text);
  assert.ok(model.ok, model.error);
  return { kind: 'svg', field: fieldFn ?? fieldOf(32, 32, () => WHITE), shapes: model.shapes, viewBox: model.viewBox, aspect: model.aspect };
}

test('symbol repetition places the SVG at each element, only inside the mask', () => {
  const src = svgSource(STAR, halves());
  const out = remixScene(sceneOf(dots()), FRAME, values({ sSymbolSize: 6, sMin: 100, sMax: 100 }), 'symbol', src);
  assert.ok(out.applied);
  const nodes = out.scene.layers[0].nodes;
  assert.equal(nodes.length, 50 * 2, 'two shapes per symbol, 50 anchors in the white half');
  assert.ok(nodes.every((n) => nodeCentroid(n)[0] < 500));
  const b = nodeBBox(nodes[0]);
  assert.ok(Math.abs((b.x1 - b.x0) - 48) < 1, 'size is 6% of the short side times the shape extent');
});

test('symbol repetition keeps the original element when the replace roll misses', () => {
  const src = svgSource(STAR, fieldOf(8, 8, () => WHITE));
  const none = remixScene(sceneOf(dots()), FRAME, values({ sIntensity: 0 }), 'symbol', src).scene.layers[0].nodes;
  assert.equal(none.length, 100);
  assert.ok(none.every((n) => n.type === 'circle'));
});

test('symbol repetition repeats along a stroke at even spacing', () => {
  const src = svgSource(STAR, fieldOf(8, 8, () => WHITE));
  const out = remixScene(sceneOf([line(0, 500, 1000, 500, { id: 'l', kind: 'stroke', strokeWidth: 2 })]), FRAME, values({ sSymbolSize: 5, sMin: 100, sMax: 100 }), 'symbol', src).scene.layers[0].nodes;
  const xs = [...new Set(out.map((n) => Math.round(nodeCentroid(n)[0])))];
  assert.ok(xs.length > 10);
});

test('symbol repetition needs an SVG source, and reports why', () => {
  const sc = sceneOf(dots());
  const av = modeAvailability('image', sc);
  assert.equal(av.symbol.enabled, false);
  assert.match(av.symbol.reason, /SVG/);
  assert.equal(modeAvailability('svg', sc).symbol.enabled, true);
  const r = remixScene(sc, FRAME, values(), 'symbol', imageSrc(halves()));
  assert.equal(r.applied, false);
  assert.equal(r.scene, sc);
  assert.equal(modeAvailability('image', sceneOf([])).mask.enabled, false);
  assert.equal(modeAvailability('image', sceneOf([])).overlay.enabled, true);
});

test('overlay draws an SVG source as editable shapes in its own layer, below or above', () => {
  const src = svgSource(STAR);
  const below = remixScene(sceneOf(dots()), FRAME, values({ sOrder: 'below' }), 'overlay', src).scene;
  assert.deepEqual(below.layers.map((l) => l.id), ['source', 'artwork']);
  assert.equal(below.layers[0].nodes.length, 2);
  assert.equal(below.layers[1].nodes.length, 100, 'artwork untouched');
  const above = remixScene(sceneOf(dots()), FRAME, values({ sOrder: 'above' }), 'overlay', src).scene;
  assert.deepEqual(above.layers.map((l) => l.id), ['artwork', 'source']);
  const b = nodeBBox(below.layers[0].nodes[0]);
  assert.ok(Math.abs(b.x0 - 100) < 1 && Math.abs(b.x1 - 900) < 1, 'viewBox 0..100 fitted to the 1000 artboard');
});

test('overlay of an image is a run-merged mosaic of editable polygons', () => {
  const out = remixScene(sceneOf(dots()), FRAME, values({ sOrder: 'above' }), 'overlay', imageSrc(halves())).scene;
  const mosaic = out.layers[1].nodes;
  assert.equal(mosaic.length, 64 * 2, 'one white run and one black run per row');
  assert.ok(mosaic.every((n) => n.type === 'polygon' && /^#[0-9A-F]{6}$/.test(n.hints.src)));
  const area = mosaic.reduce((a, n) => {
    const p = n.points; let s = 0;
    for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; s += p[i][0] * q[1] - q[0] * p[i][1]; }
    return a + Math.abs(s) / 2;
  }, 0);
  assert.ok(Math.abs(area - 1e6) < 1, `mosaic covers the whole placed image, got ${area}`);
});

/* ---------- invariants ---------- */

test('every mode is deterministic and never mutates its input', () => {
  const sc = sceneOf([...dots(), line(0, 300, 1000, 300, { id: 'l', kind: 'stroke', strokeWidth: 5 })]);
  const before = JSON.stringify(sc);
  for (const [mode, src] of [['mask', imageSrc(halves())], ['inverse', imageSrc(halves())], ['luminance', imageSrc(ramp())], ['colour', imageSrc(halves())], ['displace', imageSrc(halves())], ['symbol', svgSource(STAR, halves())], ['overlay', svgSource(STAR)]]) {
    const v = values({ sSeed: 7, sIntensity: 80 });
    const a = remixScene(sc, FRAME, v, mode, src), b = remixScene(sc, FRAME, v, mode, src);
    assert.equal(JSON.stringify(a.scene), JSON.stringify(b.scene), mode);
    assert.equal(JSON.stringify(sc), before, `${mode} left the input alone`);
    assert.equal(a.applied, true, mode);
    assert.equal(geometrySignature(a.scene), geometrySignature(b.scene), mode);
  }
});

test('remix seed changes which elements are kept', () => {
  const sc = sceneOf(dots());
  const ids = (seed) => remixScene(sc, FRAME, values({ sDensity: 50, sSeed: seed }), 'mask', imageSrc(halves())).scene.layers[0].nodes.map((n) => n.hints.id).join();
  assert.notEqual(ids(1), ids(2));
  assert.equal(ids(1), ids(1));
});

test('remix works on every engine at its defaults, with finite geometry', () => {
  for (const [eid, sid] of [['geometric', 'modular'], ['curves', 'sine'], ['radial', 'ripples'], ['geometric', 'herringbone'], ['curves', 'contour'], ['radial', 'spirograph']]) {
    let r;
    try { r = runEngine(eid, sid, {}, FRAME); } catch { continue; }
    for (const mode of ['mask', 'inverse', 'luminance', 'colour', 'displace']) {
      const out = remixScene(r.scene, FRAME, values({ sResolution: 48 }), mode, imageSrc(ramp()));
      assert.ok(out.applied, `${eid}/${sid} ${mode}`);
      for (const n of sceneNodes(out.scene)) {
        const b = nodeBBox(n);
        assert.ok(Object.values(b).every(Number.isFinite), `${eid}/${sid} ${mode} ${n.hints.id}`);
      }
    }
  }
});

/* ---------- SVG source ---------- */

test('path data: relative, shorthand and arc commands become absolute M L C A Z', () => {
  const r = parsePathData('m10 10 h20 v20 h-20 z M0 0 q5 5 10 0 t10 0 M5 5 a5 5 0 1 0 10 0');
  assert.ok(!r.error, r.error);
  assert.ok(r.cmds.every((c) => 'MLCAZ'.includes(c[0])));
  assert.deepEqual(r.cmds.slice(0, 5), [['M', 10, 10], ['L', 30, 10], ['L', 30, 30], ['L', 10, 30], ['Z']]);
  assert.ok(parsePathData('M0 0 L').error || parsePathData('M0 0 L').cmds.length >= 1);
  assert.ok(parsePathData('X 1 2').error);
});

test('svg source: scripts, images, text, event handlers and external references are removed', () => {
  const dirty = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 100 50" onload="alert(1)">
    <script>alert(1)</script><image href="http://evil.test/x.png" width="10" height="10"/><text x="1" y="1">hi</text>
    <foreignObject><div>x</div></foreignObject><use xlink:href="#a"/>
    <rect x="0" y="0" width="50" height="50" fill="#ff0000" onclick="alert(1)"/></svg>`;
  const m = parseSvgSource(dirty);
  assert.ok(m.ok);
  assert.equal(m.shapes.length, 1);
  assert.ok(m.dropped > 0 || m.warnings.length > 0);
  assert.equal(m.viewBox.w, 100);
  assert.equal(m.aspect, 2);
  const out = sanitisedMarkup(m);
  for (const bad of ['script', 'onload', 'onclick', 'evil.test', 'image', '<text', 'foreignObject', '<use', 'href']) assert.ok(!out.includes(bad), `markup contains ${bad}`);
  assert.match(out, /^<svg /);
});

test('svg source: styles, transforms and shape types are read; gradients flatten to a colour', () => {
  const m = parseSvgSource(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"><style>.a{fill:#00ff00}</style>
    <defs><linearGradient id="g"><stop offset="0" stop-color="#ff0000"/><stop offset="1" stop-color="#0000ff"/></linearGradient></defs>
    <g transform="translate(100 0) scale(2)"><rect class="a" x="0" y="0" width="10" height="10"/></g>
    <circle cx="10" cy="10" r="5" fill="rgb(0,0,255)" stroke="#fff" stroke-width="2"/>
    <polygon points="0,0 10,0 10,10" fill="url(#g)"/><ellipse cx="5" cy="5" rx="3" ry="2"/><line x1="0" y1="0" x2="9" y2="9" stroke="black"/></svg>`);
  assert.ok(m.ok);
  assert.equal(m.shapes.length, 5);
  assert.equal(m.shapes[0].fill.toLowerCase(), '#00ff00');
  assert.equal(m.shapes[0].cmds[0][1], 100, 'group transform applied');
  assert.equal(m.shapes[1].fill.toLowerCase(), '#0000ff');
  assert.equal(m.shapes[1].stroke.toLowerCase(), '#ffffff');
  assert.match(m.shapes[2].fill, /^#[0-9a-f]{6}$/i);
});

test('svg source: malformed or hostile files are rejected with a reason, never thrown', () => {
  for (const bad of [
    '', 'not xml', '<svg>', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect></svg>',
    '<!DOCTYPE svg [<!ENTITY a "b">]><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"/>',
    '<html></html>', '<svg xmlns="http://www.w3.org/2000/svg"/>',
  ]) {
    const m = parseSvgSource(bad);
    assert.equal(m.ok, false, JSON.stringify(bad));
    assert.ok(typeof m.error === 'string' && m.error.length > 0);
  }
  assert.equal(parseSvgSource('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="5" height="5"/></svg>' + ' '.repeat(2_100_000)).ok, false);
});

/* ---------- parameters, document, pipeline ---------- */

test('parameters: only the ones a mode uses are visible', () => {
  const vis = (mode, extra = {}) => SOURCE_PARAMS.filter((d) => isVisible(d, { ...SOURCE_DEFAULTS, srcMode: mode, ...extra })).map((d) => d.key);
  assert.ok(vis('mask').includes('sThreshold') && !vis('mask').includes('sAmount'));
  assert.ok(vis('luminance').includes('sMin') && !vis('luminance').includes('sThreshold'));
  assert.ok(vis('displace').includes('sAmount') && !vis('displace').includes('sAngle'));
  assert.ok(vis('displace', { sDirection: 'angle' }).includes('sAngle'));
  assert.ok(vis('symbol').includes('sSymbolSize'));
  assert.ok(vis('overlay').includes('sOrder') && !vis('overlay').includes('sIntensity'));
  for (const m of ['mask', 'inverse', 'luminance', 'colour', 'displace', 'symbol', 'overlay']) {
    for (const k of ['sScale', 'sX', 'sY', 'sRotation', 'sAspect', 'sBrightness', 'sContrast', 'sInvert', 'sResolution']) assert.ok(vis(m).includes(k), `${m} shows ${k}`);
  }
});

test('sanitiseSource: bad input falls back, good input survives, nothing throws', () => {
  assert.deepEqual(sanitiseSource(undefined).source, defaultSource());
  assert.deepEqual(sanitiseSource('x').source, defaultSource());
  const good = { kind: 'image', mode: 'luminance', assets: { image: { id: 'abcdef0123456789', name: 'a.png', mime: 'image/png', w: 10, h: 10, bytes: 99 }, svg: null }, params: { sScale: 150, sMin: 5, bogus: 1, sThreshold: 9999 } };
  const r = sanitiseSource(good);
  assert.equal(r.source.kind, 'image');
  assert.equal(r.source.mode, 'luminance');
  assert.equal(r.source.params.sScale, 150);
  assert.ok(!('bogus' in r.source.params));
  assert.ok(r.warnings.length > 0);
  const missing = sanitiseSource({ kind: 'svg', mode: 'nope', assets: {}, params: {} });
  assert.equal(missing.source.kind, 'procedural');
  assert.equal(missing.source.mode, 'mask');
  assert.ok(missing.warnings.some((w) => /svg/.test(w)));
  const badId = sanitiseSource({ kind: 'image', assets: { image: { id: '../../x', name: 'a' } } });
  assert.equal(badId.source.assets.image, null);
  assert.equal(sourceValues(defaultSource()).sScale, 100);
});

test('document: old files without a source still load, and settings round trip', () => {
  const reg = registry(), def = defaults();
  const doc = createDefaultDoc(reg, def);
  assert.deepEqual(doc.source, defaultSource());
  const legacy = JSON.parse(serializeDoc(doc));
  delete legacy.source;
  const r = parseDoc(legacy, reg, def);
  assert.ok(r.ok);
  assert.deepEqual(r.doc.source, defaultSource());
  doc.source = { kind: 'svg', mode: 'symbol', assets: { image: null, svg: { id: '0123456789abcdef', name: 'm.svg', mime: 'image/svg+xml', w: 100, h: 100, bytes: 400 } }, params: { sSymbolSize: 9 } };
  const back = parseDoc(serializeDoc(doc), reg, def);
  assert.ok(back.ok);
  assert.deepEqual(back.doc.source, doc.source);
});

function sourceDoc(kind, mode, params = {}) {
  const reg = registry();
  const doc = createDefaultDoc(reg, defaults());
  doc.artboard = { w: 1000, h: 1000, unit: 'px', preset: 'custom' };
  const asset = { id: 'abcdef0123456789', name: 's', mime: kind === 'svg' ? 'image/svg+xml' : 'image/png', w: 64, h: 64, bytes: 1 };
  doc.source = { kind, mode, assets: { image: kind === 'image' ? asset : null, svg: kind === 'svg' ? asset : null }, params };
  return { reg, doc };
}

test('pipeline: remix runs for the active source, reports itself, and exports plain vector SVG', () => {
  const { reg, doc } = sourceDoc('image', 'mask');
  const plain = render({ ...doc, source: defaultSource() }, reg);
  assert.equal(plain.source.kind, 'procedural');
  assert.equal(plain.source.applied, false);
  const sources = new Map([['abcdef0123456789', imageSrc(halves())]]);
  const r = render(doc, reg, { sources });
  assert.equal(r.source.applied, true);
  assert.equal(r.source.kind, 'image');
  assert.equal(r.source.availability.symbol.enabled, false);
  assert.ok(r.nodeCount > 0 && r.nodeCount < plain.nodeCount);
  assert.deepEqual(checkSvg(r.svg), []);
  assert.ok(!r.svg.includes('<image') && !r.svg.includes('<text'));
  assert.equal(r.svg, render(doc, reg, { sources }).svg, 'byte identical');
});

test('pipeline: a source that has not loaded yet is pending, not an error', () => {
  const { reg, doc } = sourceDoc('image', 'mask');
  const r = render(doc, reg, { sources: new Map() });
  assert.equal(r.source.pending, true);
  assert.equal(r.source.applied, false);
  assert.ok(r.svg);
});

test('pipeline: a disabled mode is skipped with the reason as a warning', () => {
  const { reg, doc } = sourceDoc('image', 'symbol');
  const r = render(doc, reg, { sources: new Map([['abcdef0123456789', imageSrc(halves())]]) });
  assert.equal(r.source.applied, false);
  assert.ok(r.warnings.some((w) => /symbol/.test(w) && /SVG/.test(w)));
});

test('pipeline: colour changes never alter remixed geometry, and the remix is computed once', () => {
  const { reg, doc } = sourceDoc('image', 'luminance');
  const sources = new Map([['abcdef0123456789', imageSrc(ramp())]]);
  const cache = {};
  const a = render(doc, reg, { sources, cache });
  const remixed = cache.remixed;
  const other = { ...doc, colour: { ...doc.colour, paletteId: 'kinetic' } };
  const b = render(other, reg, { sources, cache });
  assert.equal(cache.remixed, remixed, 'remix reused');
  assert.equal(geometrySignature(a.scene), geometrySignature(b.scene));
  assert.notEqual(a.svg, b.svg);
  const c = render({ ...doc, source: { ...doc.source, params: { sIntensity: 40 } } }, reg, { sources, cache });
  assert.notEqual(cache.remixed, remixed, 'remix settings invalidate it');
  assert.notEqual(geometrySignature(c.scene), geometrySignature(a.scene));
});

test('pipeline: palette mapping repaints source colours from the active palette', () => {
  const { reg, doc } = sourceDoc('image', 'colour', { sColours: 'palette' });
  const sources = new Map([['abcdef0123456789', imageSrc(fieldOf(16, 16, () => [255, 40, 40, 255]))]]);
  const hexes = (svg) => new Set(svg.match(/#[0-9A-Fa-f]{6}/g).map((s) => s.toUpperCase()));
  const pal = (id) => new Set(reg.palettes.find((p) => p.id === id).colours.map((c) => c.hex.toUpperCase()));
  for (const id of ['signature', 'kinetic']) {
    const r = render({ ...doc, colour: { ...doc.colour, paletteId: id } }, reg, { sources });
    const used = hexes(r.svg), allowed = pal(id);
    for (const h of used) assert.ok(allowed.has(h), `${id}: ${h} is not in the palette`);
  }
  const orig = render({ ...doc, source: { ...doc.source, params: { sColours: 'original' } } }, reg, { sources });
  assert.ok(hexes(orig.svg).has('#FF2828'), 'original colour kept');
});

test('pipeline: svg source with overlay adds a source layer to the export', () => {
  const { reg, doc } = sourceDoc('svg', 'overlay');
  const r = render(doc, reg, { sources: new Map([['abcdef0123456789', svgSource(STAR)]]) });
  assert.equal(r.source.applied, true);
  assert.match(r.svg, /id="layer-source"/);
  assert.deepEqual(checkSvg(r.svg), []);
});

test('sanitiseSource keeps an embedded file only when it is a base64 image data URL', () => {
  const mk = (data) => sanitiseSource({ kind: 'image', assets: { image: { id: 'abcdef0123456789', name: 'a.png', mime: 'image/png', w: 1, h: 1, bytes: 1, data } } }).source.assets.image;
  assert.equal(mk('data:image/png;base64,iVBORw0KGgo=').data, 'data:image/png;base64,iVBORw0KGgo=');
  assert.equal(mk('data:text/html;base64,PHNjcmlwdD4=').data, undefined);
  assert.equal(mk('javascript:alert(1)').data, undefined);
  assert.equal(mk('data:image/png;base64,@@@').data, undefined);
  assert.equal(mk(42).data, undefined);
});

test('colour mapping keeps exact source colours and does not shatter a stroke at a blended edge', () => {
  const brand = fieldOf(16, 16, () => [0xc8, 0xf1, 0x6a, 255]);
  const n = remixScene(sceneOf([circle(500, 500, 50, { id: 'c' })]), FRAME, values(), 'colour', imageSrc(brand)).scene.layers[0].nodes[0];
  assert.equal(n.hints.src, '#C8F16A');
  const two = fieldOf(32, 32, (x) => (x < 0.5 ? [255, 0, 0, 255] : [0, 0, 255, 255]));
  const out = remixScene(sceneOf([line(0, 500, 1000, 500, { id: 'l', kind: 'stroke', strokeWidth: 4 })]), FRAME, values({ sResolution: 32 }), 'colour', imageSrc(two)).scene.layers[0].nodes;
  assert.equal(out.length, 2);
});
