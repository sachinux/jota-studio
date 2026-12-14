import test from 'node:test';
import assert from 'node:assert/strict';
import { runEngine } from '../../src/engines/index.js';
import { makeField } from '../../src/engines/styles/curves/contour.js';
import { geometrySignature } from '../../src/core/scene.js';
import { FRAMES, pointInNode, samplePoints, sceneNodes } from '../helpers.js';

const run = (style, params, frame = FRAMES.square) => runEngine('curves', style, params, frame);
const nodesOf = (style, params, frame) => sceneNodes(run(style, params, frame).scene);
const DEG = Math.PI / 180;
const pts = (n) => n.sub.flatMap((s) => s.pts);
function distToPolyline(n, x, y) {
  let best = Infinity;
  for (const s of n.sub) for (let i = 1; i < s.pts.length; i++) {
    const [ax, ay] = s.pts[i - 1], [bx, by] = s.pts[i], dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2));
    best = Math.min(best, Math.hypot(x - ax - t * dx, y - ay - t * dy));
  }
  return best;
}

test('interwoven: at every crossing exactly one strand passes and the other is cut open', () => {
  const frame = FRAMES.square;
  const params = { lineCount: 1, direction: 0, frequency: 4, amplitude: 3, phase: 0, thickness: 0.6, braidGap: 0.8 };
  const r = run('interwoven', params, frame);
  const p = r.params, S = frame.w, k = (2 * Math.PI * p.frequency) / S, sw = (S * p.thickness) / 100;
  const nodes = sceneNodes(r.scene);
  let checked = 0;
  for (let n = -6; n <= 6; n++) {
    const x = frame.w / 2 + (n * Math.PI) / k, y = frame.h / 2;
    if (x < 0.1 * frame.w || x > 0.9 * frame.w) continue;
    const near = nodes.filter((nd) => distToPolyline(nd, x, y) < sw / 2);
    assert.equal(near.length, 1, `crossing ${n}`);
    checked++;
  }
  assert.ok(checked >= 5);
});

test('variable-width waves: ribbon area equals the integral of the width along the centre line', () => {
  const frame = FRAMES.square;
  const r = run('variable-waves', { lineCount: 1, direction: 0, amplitude: 2, frequency: 2, thickness: 2, waveDepth: 0.6, waveWidthFreq: 4 }, frame);
  const p = r.params, S = frame.w;
  const [node] = sceneNodes(r.scene);
  const pp = pts(node);
  let a = 0;
  for (let i = 0; i < pp.length; i++) { const [x1, y1] = pp[i], [x2, y2] = pp[(i + 1) % pp.length]; a += x1 * y2 - x2 * y1; }
  const k = (2 * Math.PI * p.frequency) / S, kw = (2 * Math.PI * p.waveWidthFreq) / S, amp = (S * p.amplitude) / 100, w = (S * p.thickness) / 100;
  const L = Math.hypot(frame.w, frame.h) * 1.02 + 2 * amp + 2 * w;
  let exact = 0;
  const N = 200000;
  for (let i = 0; i < N; i++) {
    const x = -L / 2 + ((i + 0.5) * L) / N;
    exact += w * (1 + p.waveDepth * Math.sin(kw * x)) * Math.hypot(1, amp * k * Math.cos(k * x)) * (L / N);
  }
  assert.ok(Math.abs(Math.abs(a / 2) - exact) / exact < 0.01, `area ${Math.abs(a / 2)} vs ${exact}`);
});

test('stepped lines: treads and risers are exact and axis aligned; turning bounds the climb', () => {
  const frame = FRAMES.square;
  const r = run('stepped-lines', { lineCount: 1, direction: 0, stepRun: 6, stepRise: 3, stepRound: 0, stepTurn: 4 }, frame);
  const [n] = sceneNodes(r.scene);
  const q = pts(n), S = frame.w, run_ = 0.06 * S, rise = 0.03 * S;
  let treads = 0, risers = 0;
  for (let i = 1; i < q.length; i++) {
    const dx = q[i][0] - q[i - 1][0], dy = q[i][1] - q[i - 1][1];
    if (Math.abs(dy) < 1e-9 && Math.abs(dx) > 1e-9) { treads++; assert.ok(Math.abs(Math.abs(dx) - run_) < 1e-6 || i === 1 || i === q.length - 1); }
    else if (Math.abs(dx) < 1e-9 && Math.abs(dy) > 1e-9) { risers++; assert.ok(Math.abs(Math.abs(dy) - rise) < 1e-6); }
    else if (Math.abs(dx) > 1e-9 || Math.abs(dy) > 1e-9) assert.fail('diagonal segment');
  }
  assert.ok(treads > 5 && risers > 5);
  const ys = q.map((v) => v[1]);
  assert.ok(Math.abs(Math.max(...ys) - Math.min(...ys) - 4 * rise) < 1e-6);
});

test('stepped lines: rounded corners are exact quarter arcs', () => {
  const [n] = nodesOf('stepped-lines', { lineCount: 1, direction: 0, stepRun: 10, stepRise: 6, stepRound: 100 });
  const arcs = n.cmds.filter((c) => c[0] === 'A');
  assert.ok(arcs.length > 6);
  const r0 = arcs[0][1];
  for (const a of arcs) assert.ok(Math.abs(a[1] - r0) < 1e-9 && a[1] === a[2]);
  assert.ok(Math.abs(r0 - 0.5 * 0.06 * 1080 * 1) < 1e-6 || r0 > 0); // radius = half the shorter of run and rise
  assert.ok(Math.abs(r0 - 0.03 * 1080) < 1e-6);
});

test('wave interference: second wave off reduces to a plain sine; on, it follows the sum of both waves', () => {
  const frame = FRAMES.square, S = frame.w;
  for (const amp2 of [0, 1]) {
    const r = run('wave-interference', { lineCount: 1, direction: 0, amplitude: 2, frequency: 3, waveFreq2: 5, waveAngle2: 30, waveAmp2: amp2, wavePhase2: 40 }, frame);
    const p = r.params, [n] = sceneNodes(r.scene);
    const k1 = (2 * Math.PI * p.frequency) / S, k2 = (2 * Math.PI * p.waveFreq2) / S, a1 = (S * p.amplitude) / 100;
    let worst = 0;
    for (const [x, y] of pts(n)) {
      const u = x - frame.w / 2;
      const want = a1 * Math.sin(k1 * u) + a1 * amp2 * Math.sin(k2 * u * Math.cos(30 * DEG) + 40 * DEG);
      worst = Math.max(worst, Math.abs(y - frame.h / 2 - want));
    }
    assert.ok(worst < 2e-3 * S, `amp2 ${amp2} error ${worst}`);
  }
});

test('contour lines: every contour vertex sits on its level of the field', () => {
  const frame = FRAMES.square;
  for (const field of ['hills', 'waves', 'lattice']) {
    const r = run('contour-lines', { contourField: field, contourScale: 25, contourStep: 0.15, contourOffset: 0.3, direction: 20 }, frame);
    const p = r.params, f = makeField(p, frame.w), nodes = sceneNodes(r.scene);
    assert.ok(nodes.length > 4, field);
    let worst = 0, checked = 0;
    for (const n of nodes) {
      const k = Number(n.hints.id.match(/^ct(-?\d+):/)[1]);
      const lvl = k * p.contourStep + p.contourOffset * p.contourStep;
      for (const c of n.cmds) {
        const [x, y] = c[0] === 'C' ? [c[5], c[6]] : [c[1], c[2]];
        if (c[0] === 'Z') continue;
        worst = Math.max(worst, Math.abs(f(x - frame.w / 2, y - frame.h / 2) - lvl));
        checked++;
      }
    }
    assert.ok(checked > 50 && worst < 1e-3, `${field}: worst ${worst} over ${checked}`);
  }
});

test('contour lines: deterministic, and the seed changes the field', () => {
  const a = geometrySignature(run('contour-lines', { contourSeed: 3 }).scene);
  assert.equal(a, geometrySignature(run('contour-lines', { contourSeed: 3 }).scene));
  assert.notEqual(a, geometrySignature(run('contour-lines', { contourSeed: 4 }).scene));
});

test('guilloche: closed curve with exactly k lobes and the analytic maximum radius', () => {
  const frame = FRAMES.square;
  for (const k of [3, 7, 12]) {
    const r = run('guilloche', { guilCols: 1, guilLines: 1, guilLobes: k, guilLoop: 0.7, guilSize: 0.9 }, frame);
    const [n] = sceneNodes(r.scene);
    const q = pts(n);
    const rad = q.map(([x, y]) => Math.hypot(x - frame.w / 2, y - frame.h / 2));
    let peaks = 0;
    const m = rad.length;
    for (let i = 0; i < m; i++) if (rad[i] > rad[(i + m - 1) % m] && rad[i] >= rad[(i + 1) % m] && rad[i] > (Math.max(...rad) + Math.min(...rad)) / 2) peaks++;
    assert.equal(peaks, k, `k=${k}`);
    const R = (frame.w / 2) * 0.9;
    assert.ok(Math.abs(Math.max(...rad) - R) < 1e-3 * R, `max radius ${Math.max(...rad)} vs ${R}`);
    assert.ok(Math.hypot(q[0][0] - q[m - 1][0], q[0][1] - q[m - 1][1]) < 1e-6 * frame.w);
  }
});

test('guilloche: loop depth above 1 is stable around the cusp value', () => {
  for (const loop of [0.999, 1, 1.001]) {
    const nodes = nodesOf('guilloche', { guilLoop: loop, guilLines: 4 });
    for (const n of nodes) for (const [x, y] of pts(n)) assert.ok(Number.isFinite(x) && Number.isFinite(y));
  }
});

test('flowing ribbons: lenses are pointed, chain tip to tip, and alternate face groups', () => {
  const frame = FRAMES.square;
  const r = run('flowing-ribbons', { lineCount: 1, direction: 0, amplitude: 3, ribbonTwist: 8 }, frame);
  const nodes = sceneNodes(r.scene).sort((a, b) => a.hints.seq - b.hints.seq);
  assert.ok(nodes.length > 8);
  for (let i = 0; i + 1 < nodes.length; i++) {
    const a = nodes[i], b = nodes[i + 1];
    const tip = a.cmds.find((c) => c[0] === 'L'); // right tip of lens i
    assert.ok(Math.hypot(tip[1] - b.cmds[0][1], tip[2] - b.cmds[0][2]) < 1e-6 * frame.w, `lens ${i} to ${i + 1}`);
    assert.notEqual(a.hints.group, b.hints.group);
  }
});

test('herringbone: planks cover the artboard exactly once, for every ratio and angle', () => {
  for (const frame of [FRAMES.square, FRAMES.landscape, FRAMES.story]) {
    for (const ratio of [2, 3, 5]) {
      for (const direction of [45, 0, 17]) {
        const nodes = nodesOf('herringbone', { herringGap: 0, herringRound: 0, herringRatio: ratio, herringSize: 7, direction }, frame);
        const bad = [];
        for (const [x, y] of samplePoints(frame, 1500, 1)) {
          const hits = nodes.filter((nd) => pointInNode(nd, x, y)).length;
          if (hits !== 1) bad.push(`(${x.toFixed(2)},${y.toFixed(2)}) in ${hits}`);
        }
        assert.deepEqual(bad.slice(0, 3), [], `ratio ${ratio} angle ${direction} ${frame.w}x${frame.h}`);
      }
    }
  }
});

test('herringbone: plank sides are exactly 1 : n, and rounded corners use exact arcs', () => {
  const [pl] = nodesOf('herringbone', { herringGap: 0, herringRound: 0, herringRatio: 4, herringSize: 8, direction: 0 });
  const q = pl.sub[0].pts, d = (i, j) => Math.hypot(q[i][0] - q[j][0], q[i][1] - q[j][1]);
  const sides = [d(0, 1), d(1, 2)].sort((a, b) => a - b);
  assert.ok(Math.abs(sides[1] / sides[0] - 4) < 1e-9);
  const rounded = nodesOf('herringbone', { herringGap: 0.1, herringRound: 100, herringRatio: 4, direction: 0 });
  assert.ok(rounded.every((n) => n.cmds.filter((c) => c[0] === 'A').length === 4));
});

test('keys survive resizing for lattice styles', () => {
  const keys = (style, frame, params = {}) => new Set(nodesOf(style, params, frame).map((n) => n.hints.key));
  for (const [style, params] of [['herringbone', {}], ['guilloche', { guilLines: 3 }], ['stepped-lines', {}], ['variable-waves', {}], ['flowing-ribbons', {}]]) {
    const a = keys(style, FRAMES.square, params), b = keys(style, FRAMES.story, params);
    const common = [...a].filter((k) => b.has(k));
    assert.ok(common.length >= a.size * 0.3, `${style}: ${common.length}/${a.size} shared keys`);
  }
});

test('the eight new curve styles are visibly different from each other and from the originals', () => {
  const sigs = new Map();
  for (const s of ['parallel', 'sine', 'bezier', 'chevron', 'crosshatch', 'interwoven', 'variable-waves', 'stepped-lines', 'wave-interference', 'contour-lines', 'guilloche', 'flowing-ribbons', 'herringbone']) {
    const sig = geometrySignature(run(s, {}).scene);
    assert.ok(!sigs.has(sig), `${s} duplicates ${sigs.get(sig)}`);
    sigs.set(sig, s);
  }
});
