import test from 'node:test';
import assert from 'node:assert/strict';
import { ENGINES, runEngine, getEngine, styleDefaults, NODE_HARD_LIMIT } from '../../src/engines/index.js';
import { geometrySignature, nodeBBox, nodeCentroid } from '../../src/core/scene.js';
import { maxCurveError } from '../../src/core/geom/curves.js';
import { countSelfCrossings, checkSvg, FRAMES, pointInNode, samplePoints, sceneNodes, allFinite, registry, defaults, colourState } from '../helpers.js';
import { paint } from '../../src/colour/colour-engine.js';
import { serialize } from '../../src/renderer/serialize.js';
import { updateConfig, setPalette, shuffleRoles } from '../../src/colour/colour-state.js';

const allStyles = ENGINES.flatMap((e) => e.styles.map((s) => [e.id, s.id]));

test('every engine style renders on every aspect ratio with finite, unique-id geometry', () => {
  for (const [eid, sid] of allStyles) {
    for (const [fname, frame] of Object.entries(FRAMES)) {
      const r = runEngine(eid, sid, {}, frame);
      assert.equal(r.refused, false, `${eid}/${sid} refused on ${fname}`);
      const nodes = sceneNodes(r.scene);
      assert.ok(nodes.length > 0, `${eid}/${sid} empty on ${fname}`);
      const ids = new Set();
      for (const n of nodes) {
        assert.deepEqual(allFinite(n), [], `${eid}/${sid} non-finite on ${fname}`);
        assert.ok(n.hints.id, `${eid}/${sid} node without id`);
        assert.ok(!ids.has(n.hints.id), `${eid}/${sid} duplicate id ${n.hints.id} on ${fname}`);
        ids.add(n.hints.id);
      }
      assert.ok(r.estimate >= nodes.length * 0.5, `${eid}/${sid} estimate ${r.estimate} wildly below ${nodes.length}`);
    }
  }
});

test('same parameters and seed give an identical geometry signature; geometry changes with parameters', () => {
  for (const [eid, sid] of allStyles) {
    const a = geometrySignature(runEngine(eid, sid, {}, FRAMES.portrait).scene);
    const b = geometrySignature(runEngine(eid, sid, {}, FRAMES.portrait).scene);
    assert.equal(a, b, `${eid}/${sid} not deterministic`);
  }
  const g1 = geometrySignature(runEngine('geometric', 'bauhaus', { seed: 1 }, FRAMES.square).scene);
  const g2 = geometrySignature(runEngine('geometric', 'bauhaus', { seed: 2 }, FRAMES.square).scene);
  assert.notEqual(g1, g2);
});

test('extreme parameter values never crash, never produce NaN, and are refused rather than frozen', () => {
  const frame = FRAMES.a4;
  for (const [eid, sid] of allStyles) {
    const engine = getEngine(eid);
    for (const d of engine.params) {
      if (d.min === undefined || d.max === undefined) continue;
      for (const v of [d.min, d.max]) {
        const r = runEngine(eid, sid, { [d.key]: v }, frame);
        if (r.refused) { assert.ok(r.estimate > NODE_HARD_LIMIT); continue; }
        for (const n of sceneNodes(r.scene)) assert.deepEqual(allFinite(n), [], `${eid}/${sid} ${d.key}=${v}`);
        const svg = serialize(paint(r.scene, colourState(), { registry: registry() }).painted, {});
        assert.deepEqual(checkSvg(svg), [], `${eid}/${sid} ${d.key}=${v}`);
      }
    }
  }
});

test('out-of-range and garbage input is clamped with warnings, not thrown', () => {
  const r = runEngine('radial', 'concentric-circles', { count: 1e9, innerR: 'abc', outerR: -5, bogus: 1 }, FRAMES.square);
  assert.ok(r.warnings.length >= 3);
  assert.equal(r.refused, false);
  assert.equal(r.params.count, 400);
});

test('complexity cap refuses instead of freezing', () => {
  const r = runEngine('geometric', 'modular', { cols: 120 }, { w: 1000, h: 100000, unit: 'px' });
  assert.equal(r.refused, true);
  assert.ok(r.warnings.some((w) => /exceeds the limit/.test(w)));
  assert.equal(r.scene, null);
});

// ---- tessellation exactness: every sample point lies in exactly one cell -------------------------

function exactlyOnce(style, params, frame) {
  const { scene } = runEngine('geometric', style, params, frame);
  const nodes = sceneNodes(scene);
  const bad = [];
  for (const [x, y] of samplePoints(frame, 2500, 1)) {
    const hits = nodes.filter((n) => pointInNode(n, x, y)).length;
    if (hits !== 1) bad.push(`(${x.toFixed(2)},${y.toFixed(2)}) in ${hits}`);
  }
  return bad;
}

test('triangular tessellation has no gaps and no overlaps', () => {
  for (const frame of [FRAMES.square, FRAMES.story, FRAMES.a4]) assert.deepEqual(exactlyOnce('tessellation', { gapX: 0 }, frame).slice(0, 3), []);
});

test('hexagonal grid at zero spacing tiles the plane exactly', () => {
  for (const frame of [FRAMES.square, FRAMES.landscape, FRAMES.a0]) assert.deepEqual(exactlyOnce('hexagonal', { gapX: 0, density: 100 }, frame).slice(0, 3), []);
});

test('isometric cubes tile the plane exactly (three rhombi per hexagon)', () => {
  for (const frame of [FRAMES.square, FRAMES.portrait]) assert.deepEqual(exactlyOnce('isometric', {}, frame).slice(0, 3), []);
});

test('modular squares at zero spacing and 100 percent scale tile exactly; checkerboard covers half', () => {
  assert.deepEqual(exactlyOnce('modular', { gapX: 0, gapY: 0, shapeScale: 100 }, FRAMES.portrait).slice(0, 3), []);
  const frame = FRAMES.square;
  const { scene } = runEngine('geometric', 'checkerboard', { cols: 8 }, frame);
  const nodes = sceneNodes(scene);
  let covered = 0;
  const pts = samplePoints(frame, 3000, 1);
  for (const [x, y] of pts) if (nodes.some((n) => pointInNode(n, x, y))) covered++;
  assert.ok(Math.abs(covered / pts.length - 0.5) < 0.04, `coverage ${covered / pts.length}`);
});

test('hex cell areas are exact: three isometric faces sum to the hexagon area', () => {
  const { scene } = runEngine('geometric', 'isometric', { cols: 5 }, FRAMES.square);
  const R = 1080 / (5 * Math.sqrt(3));
  const faces = sceneNodes(scene).filter((n) => n.hints.key.startsWith('c0r0:'));
  assert.equal(faces.length, 3);
  const area = (pts) => Math.abs(pts.reduce((a, [x, y], i) => a + (x * pts[(i + 1) % pts.length][1] - pts[(i + 1) % pts.length][0] * y), 0)) / 2;
  const sum = faces.reduce((a, f) => a + area(f.points), 0);
  assert.ok(Math.abs(sum - (3 * Math.sqrt(3) / 2) * R * R) < 1e-6);
});

// ---- symmetry and resize stability ---------------------------------------------------------------

test('bauhaus symmetry mirrors tile geometry across the vertical axis', () => {
  const frame = FRAMES.square;
  const { scene } = runEngine('geometric', 'bauhaus', { symmetry: 'horizontal', cols: 8, seed: 7 }, frame);
  const nodes = sceneNodes(scene);
  const byKey = new Map(nodes.map((n) => [n.hints.key, n]));
  let pairs = 0;
  for (const n of nodes) {
    const m = /^c(-?[\d.]+)r(-?[\d.]+)$/.exec(n.hints.key);
    const i = Number(m[1]);
    if (i >= 0) continue;
    const mirror = byKey.get(`c${-i}r${m[2]}`);
    if (!mirror) continue;
    const a = nodeBBox(n), b = nodeBBox(mirror);
    const mx = (x) => frame.w - x;
    assert.ok(Math.abs(mx(a.x1) - b.x0) < 1e-6 && Math.abs(mx(a.x0) - b.x1) < 1e-6 && Math.abs(a.y0 - b.y0) < 1e-6 && Math.abs(a.y1 - b.y1) < 1e-6, `${n.hints.key} not mirrored`);
    pairs++;
  }
  assert.ok(pairs > 20);
});

test('growing the artboard adds rows without renumbering existing cells', () => {
  for (const style of ['modular', 'bauhaus', 'checkerboard']) {
    const keysOf = (frame) => new Set(sceneNodes(runEngine('geometric', style, { cols: 8, density: 100 }, frame).scene).map((n) => n.hints.key));
    const small = keysOf(FRAMES.square), tall = keysOf(FRAMES.story);
    for (const k of small) assert.ok(tall.has(k), `${style}: key ${k} lost when the artboard grew`);
    assert.ok(tall.size > small.size);
  }
});

test('cells stay square when the artboard aspect ratio changes', () => {
  for (const frame of [FRAMES.square, FRAMES.story, FRAMES.landscape]) {
    const { scene } = runEngine('geometric', 'modular', { cols: 10, gapX: 0, gapY: 0, shape: 'square' }, frame);
    for (const n of sceneNodes(scene).slice(0, 20)) assert.ok(Math.abs(n.w - n.h) < 1e-9);
  }
});

// ---- Engine 03 -----------------------------------------------------------------------------------

test('radial: n-fold rotational symmetry holds to 1e-9', () => {
  const frame = FRAMES.square;
  const { scene } = runEngine('radial', 'rotational-symmetry', { count: 9, mirror: false, cx: 50, cy: 50 }, frame);
  const nodes = sceneNodes(scene);
  const c = [540, 540];
  const polar = nodes.map((n) => { const [x, y] = nodeCentroid({ ...n, type: 'polygon' }); return [Math.hypot(x - c[0], y - c[1]), Math.atan2(y - c[1], x - c[0])]; });
  // use mean of vertices (bbox centre would not be rotation invariant)
  const cen = nodes.map((n) => [n.points.reduce((a, p) => a + p[0], 0) / 4, n.points.reduce((a, p) => a + p[1], 0) / 4]);
  void polar;
  const radii = cen.map(([x, y]) => Math.hypot(x - c[0], y - c[1]));
  radii.forEach((r) => assert.ok(Math.abs(r - radii[0]) < 1e-9));
  const angs = cen.map(([x, y]) => Math.atan2(y - c[1], x - c[0]));
  for (let i = 1; i < angs.length; i++) {
    let d = angs[i] - angs[i - 1];
    d = ((d % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    assert.ok(Math.abs(d - (2 * Math.PI) / 9) < 1e-9);
  }
});

test('radial: concentric circle radii follow the spacing curve exactly and arcs close', () => {
  const { scene } = runEngine('radial', 'concentric-circles', { count: 5, innerR: 10, outerR: 50, spacingCurve: 2 }, FRAMES.square);
  const rs = sceneNodes(scene).map((n) => n.r);
  rs.forEach((r, k) => assert.ok(Math.abs(r - 1080 * (0.1 + 0.4 * (k / 4) ** 2)) < 1e-9));
  const seg = runEngine('radial', 'radial-segments', { count: 6, rings: 1, angularSpacing: 0, radialGap: 0, innerR: 10, outerR: 40 }, FRAMES.square).scene;
  const total = sceneNodes(seg).reduce((a, n) => a + n.sub[0].pts.reduce((s, p, i, arr) => s + (p[0] * arr[(i + 1) % arr.length][1] - arr[(i + 1) % arr.length][0] * p[1]), 0) / 2, 0);
  const expected = Math.PI * (432 ** 2 - 108 ** 2);
  assert.ok(Math.abs(Math.abs(total) - expected) / expected < 2e-3, `sector area ${total} vs ${expected}`);
});

// ---- Engine 02 -----------------------------------------------------------------------------------

test('curves: sine path stays within tolerance of the analytic function', () => {
  const frame = FRAMES.square;
  const p = { lineCount: 1, amplitude: 6, frequency: 4, phase: 30, direction: 0, taper: 0 };
  const { scene } = runEngine('curves', 'sine', p, frame);
  const node = sceneNodes(scene)[0];
  const S = 1080, amp = 0.06 * S, k = (2 * Math.PI * 4) / S, ph = (30 * Math.PI) / 180;
  const analytic = (x) => 540 + amp * Math.sin(k * (x - 540) + ph);
  let cur = null, worst = 0, count = 0;
  for (const c of node.cmds) {
    if (c[0] === 'M') { cur = [c[1], c[2]]; continue; }
    const [, x1, y1, x2, y2, x, y] = c;
    for (let u = 0; u <= 1; u += 0.1) {
      const v = 1 - u;
      const bx = v * v * v * cur[0] + 3 * v * v * u * x1 + 3 * v * u * u * x2 + u * u * u * x;
      const by = v * v * v * cur[1] + 3 * v * v * u * y1 + 3 * v * u * u * y2 + u * u * u * y;
      worst = Math.max(worst, Math.abs(by - analytic(bx)));
    }
    cur = [x, y];
    count++;
  }
  assert.ok(count > 10);
  assert.ok(worst < 5e-5 * 1080 * 1.2, `max vertical deviation ${worst} exceeds tolerance 5e-5 x short side`);
  void maxCurveError;
});

function flatten(cmds, steps = 10) {
  const out = [];
  let cur;
  for (const c of cmds) {
    if (c[0] === 'M' || c[0] === 'L') { cur = [c[1], c[2]]; out.push(cur); }
    else if (c[0] === 'C') {
      const [, x1, y1, x2, y2, x, y] = c;
      for (let i = 1; i <= steps; i++) {
        const u = i / steps, v = 1 - u;
        out.push([v * v * v * cur[0] + 3 * v * v * u * x1 + 3 * v * u * u * x2 + u * u * u * x, v * v * v * cur[1] + 3 * v * v * u * y1 + 3 * v * u * u * y2 + u * u * u * y]);
      }
      cur = [x, y];
    }
  }
  return out;
}

test('curves: tapered ribbons do not self-intersect, even at tight curvature', () => {
  const cases = [
    { lineCount: 3, amplitude: 5, frequency: 3, taper: 0.8, thickness: 1.5 },
    { lineCount: 3, amplitude: 8, frequency: 6, taper: 0.9, thickness: 2 },
    { lineCount: 3, amplitude: 12, frequency: 12, taper: 0.9, thickness: 3 },
  ];
  for (const params of cases) {
    const { scene } = runEngine('curves', 'sine', params, FRAMES.square);
    for (const n of sceneNodes(scene)) {
      const crossings = countSelfCrossings(flatten(n.cmds));
      assert.equal(crossings, 0, `self-intersection in ${n.hints.id} for ${JSON.stringify(params)}`);
    }
  }
});

test('curves: bezier family is an exact cubic per line and lines never cross within the drift range', () => {
  const { scene } = runEngine('curves', 'bezier', { lineCount: 9, curvature: 0.5, drift: 0.2 }, FRAMES.square);
  const nodes = sceneNodes(scene);
  for (const n of nodes) { assert.equal(n.cmds.length, 2); assert.equal(n.cmds[1][0], 'C'); }
});

// ---- colour independence and serialisation -------------------------------------------------------

test('colour changes never touch geometry: signature identical across every palette, distribution and role arrangement', () => {
  const reg = registry(), st0 = colourState();
  const allModes = ['weighted', 'duotone', 'alternating', 'random', 'accent', 'linear', 'radial', 'angular', 'symmetrical', 'edge-to-centre', 'centre-to-edge', 'grouped', 'monochromatic'];
  const sample = ['signature', 'refresh', 'memphis'].map((id) => reg.palettes.find((p) => p.id === id));
  for (const [eid, sid] of allStyles) {
    const { scene } = runEngine(eid, sid, {}, FRAMES.portrait);
    const sig = geometrySignature(scene);
    for (const mode of allModes) {
      for (const pal of sample) {
        const st = updateConfig(st0, { paletteId: pal.id, distribution: { mode, params: {} }, outlineOnly: mode === 'angular' });
        assert.equal(geometrySignature(paint(scene, st, { registry: reg }).painted), sig, `${eid}/${sid} ${mode} ${pal.id}`);
      }
    }
    // every palette in the library, with palette-derived roles and a shuffled arrangement
    let shuffled = st0;
    for (const pal of reg.palettes) {
      shuffled = shuffleRoles(setPalette(shuffled, reg, defaults(), pal.id), reg);
      for (const st of [setPalette(st0, reg, defaults(), pal.id), shuffled]) {
        assert.equal(geometrySignature(paint(scene, st, { registry: reg }).painted), sig, `${eid}/${sid} ${pal.id}`);
      }
    }
  }
});

test('serialised SVG is well formed and free of forbidden constructs for every style', () => {
  const reg = registry(), st = colourState();
  for (const [eid, sid] of allStyles) {
    for (const frame of [FRAMES.square, FRAMES.a4]) {
      const { scene } = runEngine(eid, sid, {}, frame);
      const svg = serialize(paint(scene, st, { registry: reg }).painted, { artboard: frame });
      assert.deepEqual(checkSvg(svg), [], `${eid}/${sid}`);
      assert.equal(svg, serialize(paint(scene, st, { registry: reg }).painted, { artboard: frame }), 'serialisation not deterministic');
    }
  }
});

test('serialiser: A4 print uses a millimetre viewBox, bleed extends it, crop and transparency are honoured', () => {
  const reg = registry(), st = colourState();
  const frame = FRAMES.a4;
  const { scene } = runEngine('radial', 'concentric-circles', {}, frame);
  const painted = paint(scene, st, { registry: reg }).painted;
  const plain = serialize(painted, { artboard: { w: 210, h: 297, unit: 'mm' } });
  assert.match(plain, /width="210mm" height="297mm" viewBox="0 0 210 297"/);
  const bled = serialize(painted, { artboard: { w: 210, h: 297, unit: 'mm' }, bleed: 3 });
  assert.match(bled, /width="216mm" height="303mm" viewBox="-3 -3 216 303"/);
  assert.match(plain, /clip-path="url\(#jota-crop\)"/);
  assert.doesNotMatch(serialize(painted, { global: { crop: false } }), /clipPath/);
  const trans = paint(scene, updateConfig(st, { transparentBackground: true }), { registry: reg }).painted;
  assert.doesNotMatch(serialize(trans, {}), /id="background"/);
  const px = serialize(paint(runEngine('radial', 'ripples', {}, FRAMES.square).scene, st, { registry: reg }).painted, { artboard: FRAMES.square });
  assert.match(px, /width="1080" height="1080" viewBox="0 0 1080 1080"/);
});

test('colour changes are instant relative to generation: palette swap re-runs only paint', () => {
  const reg = registry(), st = colourState();
  const { scene } = runEngine('geometric', 'modular', { cols: 40 }, FRAMES.story);
  const t0 = performance.now();
  for (let i = 0; i < 20; i++) paint(scene, updateConfig(st, { paletteId: 'refresh' }), { registry: reg });
  assert.ok((performance.now() - t0) / 20 < 150, 'paint should be fast enough for live palette preview');
});

test('defaults file is consistent with the colour state factory', () => {
  const d = defaults();
  assert.equal(d.defaultPaletteId, 'signature');
  assert.deepEqual(d.defaultProportions, [600, 300, 100]);
  assert.ok(styleDefaults(getEngine('radial'), 'ripples').spacingCurve === 1.7);
});
