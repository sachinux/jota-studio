import test from 'node:test';
import assert from 'node:assert/strict';
import { hash01, makeRng, hashHex } from '../../src/core/rng.js';
import { convert, frameFor, DIGITAL_PRESETS, PRINT_PRESETS } from '../../src/core/units.js';
import { multiply, rotate, apply, invert, reflectAbout, translate, scale, isUniform, rotateAbout } from '../../src/core/matrix.js';
import { PathBuilder, shoelace } from '../../src/core/geom/path.js';
import { fitCurve, maxCurveError, appendSegments, curvatureAt } from '../../src/core/geom/curves.js';
import { circle, rect, polygon, path, line, createScene, layer, nodeMeasures, geometrySignature } from '../../src/core/scene.js';
import { validateParams, defaultsOf, isVisible } from '../../src/core/schema.js';
import { createStore } from '../../src/core/history.js';

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `expected ${b}, got ${a}`);

test('rng: same parts give the same stream, different parts differ', () => {
  const a = makeRng(1, 'dots', 'x'), b = makeRng(1, 'dots', 'x'), c = makeRng(2, 'dots', 'x');
  const sa = Array.from({ length: 20 }, () => a.next()), sb = Array.from({ length: 20 }, () => b.next());
  assert.deepEqual(sa, sb);
  assert.notDeepEqual(sa, Array.from({ length: 20 }, () => c.next()));
  assert.ok(sa.every((v) => v >= 0 && v < 1));
});

test('rng: hash01 is stateless, stable and roughly uniform', () => {
  assert.equal(hash01(5, 'k', 'a'), hash01(5, 'k', 'a'));
  let s = 0;
  const n = 20000;
  for (let i = 0; i < n; i++) s += hash01(7, 'node', i);
  near(s / n, 0.5, 0.01);
  assert.match(hashHex('x'), /^[0-9a-f]{32}$/);
});

test('rng: shuffle is a deterministic permutation', () => {
  const arr = [...Array(30).keys()];
  const s1 = makeRng(9).shuffle(arr), s2 = makeRng(9).shuffle(arr);
  assert.deepEqual(s1, s2);
  assert.deepEqual([...s1].sort((x, y) => x - y), arr);
});

test('units: A4 is 210 x 297 mm = 793.70 x 1122.52 px', () => {
  near(convert(210, 'mm', 'px'), 793.7007874, 1e-6);
  near(convert(297, 'mm', 'px'), 1122.5196850, 1e-6);
  near(convert(1, 'in', 'mm'), 25.4);
  near(convert(72, 'pt', 'in'), 1);
  near(convert(convert(123.456, 'mm', 'in'), 'in', 'mm'), 123.456, 1e-9);
  const f = frameFor({ w: 21, h: 29.7, unit: 'cm' });
  assert.equal(f.unit, 'mm'); near(f.w, 210); near(f.h, 297, 1e-9);
  assert.equal(frameFor(DIGITAL_PRESETS[0]).unit, 'px');
  assert.equal(PRINT_PRESETS.find((p) => p.id === 'a0').h, 1189);
});

test('matrix: compose, invert, reflect, uniformity', () => {
  const m = multiply(translate(10, 5), multiply(rotate(30), scale(2)));
  const [x, y] = apply(m, 3, 4);
  const [bx, by] = apply(invert(m), x, y);
  near(bx, 3); near(by, 4);
  const r = reflectAbout(90, 5, 0); // vertical mirror line at x = 5
  const [rx, ry] = apply(r, 8, 2);
  near(rx, 2, 1e-9); near(ry, 2, 1e-9);
  assert.equal(isUniform(multiply(rotateAbout(45, 1, 1), scale(3))), true);
  assert.equal(isUniform(scale(2, 3)), false);
});

test('path: arc commands are exact and flattened area matches pi r^2', () => {
  const pb = new PathBuilder().arc(0, 0, 10, 0, Math.PI * 2).close();
  assert.ok(pb.cmds.filter((c) => c[0] === 'A').length === 4);
  near(Math.abs(shoelace(pb.sub[0].pts)), Math.PI * 100, 0.1);
  const end = pb.cmds.find((c) => c[0] === 'A');
  near(end[6], 0, 1e-9); near(end[7], 10, 1e-9);
});

test('curves: Hermite fit stays within tolerance of a sine wave and joins with G1 continuity', () => {
  const fn = (t) => [t, 20 * Math.sin(t / 15)];
  const dfn = (t) => [1, (20 / 15) * Math.cos(t / 15)];
  const tol = 0.01;
  const segs = fitCurve(fn, -200, 200, { tol, dfn, minSegments: 8 });
  const err = maxCurveError(fn, -200, 200, segs, 12);
  assert.ok(err < tol * 2, `error ${err}`);
  for (let i = 1; i < segs.length; i++) {
    const a = segs[i - 1], b = segs[i];
    near(a[3][0], b[0][0]); near(a[3][1], b[0][1]);
    const t1 = [a[3][0] - a[2][0], a[3][1] - a[2][1]], t2 = [b[1][0] - b[0][0], b[1][1] - b[0][1]];
    const cross = t1[0] * t2[1] - t1[1] * t2[0];
    const dot = t1[0] * t2[0] + t1[1] * t2[1];
    assert.ok(Math.abs(Math.atan2(cross, dot)) < 1e-6, 'tangent break at join');
  }
  const pb = appendSegments(new PathBuilder(), segs);
  assert.equal(pb.cmds.length, segs.length + 1);
});

test('curves: numeric derivative gives the same quality, curvature of a circle is 1/r', () => {
  const fn = (t) => [30 * Math.cos(t), 30 * Math.sin(t)];
  const segs = fitCurve(fn, 0, Math.PI * 2, { tol: 0.005, minSegments: 8 });
  assert.ok(maxCurveError(fn, 0, Math.PI * 2, segs, 10) < 0.01);
  near(Math.abs(curvatureAt(fn, 1.1)), 1 / 30, 1e-4);
});

test('scene: measures, signature ignores nothing geometric and is stable', () => {
  const sq = rect(0, 0, 10, 20, { id: 'a' });
  near(nodeMeasures(sq).area, 200);
  near(nodeMeasures(circle(0, 0, 5, { id: 'c' })).area, Math.PI * 25);
  near(nodeMeasures(polygon([[0, 0], [4, 0], [4, 3]], { id: 'p' })).area, 6);
  const ln = line(0, 0, 30, 40, { id: 'l', strokeWidth: 2 });
  near(nodeMeasures(ln).area, 100);
  const mk = (x) => createScene({ w: 100, h: 100, unit: 'px' }, [layer('artwork', [rect(x, 0, 10, 10, { id: 'a' })])]);
  assert.equal(geometrySignature(mk(1)), geometrySignature(mk(1)));
  assert.notEqual(geometrySignature(mk(1)), geometrySignature(mk(2)));
  const pb = new PathBuilder().moveTo(0, 0).lineTo(10, 0).lineTo(10, 10).close();
  near(nodeMeasures(path(pb, { id: 'z' })).area, 50);
});

test('schema: coerce, clamp, drop unknown, conditional visibility', () => {
  const d = [
    { key: 'n', type: 'int', default: 5, min: 1, max: 10 },
    { key: 'a', type: 'number', default: 1, min: 0, max: 2 },
    { key: 'm', type: 'enum', default: 'x', options: [{ value: 'x' }, { value: 'y' }] },
    { key: 'on', type: 'bool', default: false },
    { key: 'only', type: 'number', default: 0, visibleWhen: { m: 'y' } },
  ];
  const { values, warnings } = validateParams(d, { n: 99.4, a: 'abc', m: 'z', on: 'true', bogus: 1 });
  assert.deepEqual(values, { n: 10, a: 1, m: 'x', on: true, only: 0 });
  assert.equal(warnings.length, 4);
  assert.deepEqual(defaultsOf(d), { n: 5, a: 1, m: 'x', on: false, only: 0 });
  assert.equal(isVisible(d[4], { m: 'x' }), false);
  assert.equal(isVisible(d[4], { m: 'y' }), true);
  assert.equal(validateParams(d, { n: NaN }).values.n, 5);
});

test('history: undo, redo, and gesture coalescing', () => {
  const s = createStore({ v: 0 });
  s.update((st) => ({ v: st.v + 1 }), { gesture: 'drag' });
  s.update((st) => ({ v: st.v + 1 }), { gesture: 'drag' });
  s.update((st) => ({ v: st.v + 1 }), { gesture: 'drag' });
  assert.equal(s.get().v, 3);
  s.undo();
  assert.equal(s.get().v, 0, 'a drag is one undo step');
  s.redo();
  assert.equal(s.get().v, 3);
  s.endGesture();
  s.update((st) => ({ v: st.v + 10 }));
  s.undo();
  assert.equal(s.get().v, 3);
  assert.equal(s.canRedo(), true);
  s.update((st) => st, {});
  assert.equal(s.canRedo(), true, 'no-op update does not clear redo');
});

test('purity: engines, core and colour (non-browser files) never touch the DOM or Math.random', async () => {
  const { readdirSync, readFileSync, statSync } = await import('node:fs');
  const { join } = await import('node:path');
  const browserOnly = new Set(['colour-picker.js', 'colour-panel.js', 'coverage-measure.js', 'extraction-decode.js']);
  const walk = (dir) => readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
  const root = new URL('../../src/', import.meta.url).pathname;
  for (const dir of ['core', 'engines', 'colour']) {
    for (const file of walk(join(root, dir)).filter((f) => f.endsWith('.js'))) {
      if (browserOnly.has(file.split('/').pop())) continue;
      const src = readFileSync(file, 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
      assert.doesNotMatch(src, /\b(document|window|localStorage|indexedDB)\b/, `${file} touches the DOM`);
      assert.doesNotMatch(src, /Math\.random|Date\.now|new Date\(/, `${file} uses uncontrolled randomness or time`);
    }
  }
});

test('formatDimensions: rounds for display only, by unit, and never alters its input', async () => {
  const { formatDimensions } = await import('../../src/core/units.js');
  assert.equal(formatDimensions({ w: 1080, h: 1350, unit: 'px' }), '1080 × 1350 px');
  assert.equal(formatDimensions({ w: 1079.6, h: 1080.4, unit: 'px' }), '1080 × 1080 px');
  assert.equal(formatDimensions({ w: 4.256, h: 0.5, unit: 'px' }), '4.26 × 0.5 px');
  assert.equal(formatDimensions({ w: 210, h: 297, unit: 'mm' }), '210 × 297 mm');
  assert.equal(formatDimensions({ w: 285.7501, h: 285.75, unit: 'mm' }), '285.8 × 285.8 mm');
  assert.equal(formatDimensions({ w: 8.2677, h: 11.6929, unit: 'in' }), '8.27 × 11.69 in');
  const a = { w: 1079.6, h: 1080.4, unit: 'px' };
  formatDimensions(a);
  assert.deepEqual(a, { w: 1079.6, h: 1080.4, unit: 'px' });
});
