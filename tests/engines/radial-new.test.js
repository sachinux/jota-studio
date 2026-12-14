import test from 'node:test';
import assert from 'node:assert/strict';
import { runEngine } from '../../src/engines/index.js';
import { geometrySignature } from '../../src/core/scene.js';
import { FRAMES, pointInNode, samplePoints, sceneNodes } from '../helpers.js';

const run = (style, params, frame = FRAMES.square) => runEngine('radial', style, params, frame);
const nodesOf = (style, params, frame) => sceneNodes(run(style, params, frame).scene);
const S = FRAMES.square.w, C = FRAMES.square.w / 2;
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} vs ${b}`);
const pts = (n) => n.sub.flatMap((s) => s.pts);

test('polar grid: ring spacing follows its rule exactly', () => {
  const rings = (spacing, extra = {}) => nodesOf('polar-grid', { polarSpacing: spacing, rings: 9, innerR: 5, outerR: 45, ...extra }).filter((n) => n.type === 'circle').map((n) => n.r);
  const lin = rings('linear');
  for (let k = 1; k < lin.length; k++) near(lin[k] - lin[k - 1], lin[1] - lin[0], 1e-9, 'linear');
  const area = rings('area');
  for (let k = 1; k < area.length; k++) near(area[k] ** 2 - area[k - 1] ** 2, area[1] ** 2 - area[0] ** 2, 1e-6, 'area');
  const log = rings('log');
  for (let k = 1; k < log.length; k++) near(log[k] / log[k - 1], log[1] / log[0], 1e-9, 'log');
  near(lin[0], 0.05 * S, 1e-9); near(lin[lin.length - 1], 0.45 * S, 1e-9);
});

test('polar grid: square cells are close to square across the grid', () => {
  const count = 36, rs = nodesOf('polar-grid', { polarSpacing: 'square', count, innerR: 8, outerR: 46 }).filter((n) => n.type === 'circle').map((n) => n.r);
  assert.ok(rs.length > 4);
  for (let k = 1; k < rs.length; k++) {
    const h = rs[k] - rs[k - 1], w = ((rs[k] + rs[k - 1]) / 2) * ((2 * Math.PI) / count);
    assert.ok(h / w > 0.8 && h / w < 1.03, `cell ${k}: h/w ${h / w}`);
  }
});

test('polar grid: spokes are evenly spaced and a sector draws arcs', () => {
  const spokes = nodesOf('polar-grid', { count: 20, minor: 0, rotation: 7 }).filter((n) => n.hints.id.startsWith('spoke'));
  assert.equal(spokes.length, 20);
  spokes.forEach((n, i) => near(Math.atan2(n.y2 - C, n.x2 - C), ((7 + 18 * i) * Math.PI) / 180 > Math.PI ? ((7 + 18 * i) * Math.PI) / 180 - 2 * Math.PI : ((7 + 18 * i) * Math.PI) / 180, 1e-9));
  const sector = nodesOf('polar-grid', { polarSpan: 120, count: 6, rings: 3 });
  assert.equal(sector.filter((n) => n.type === 'circle').length, 0);
  assert.equal(sector.filter((n) => n.hints.id.startsWith('spoke')).length, 7);
  assert.ok(sector.filter((n) => n.type === 'path').every((n) => n.cmds.some((c) => c[0] === 'A')));
  const minor = nodesOf('polar-grid', { count: 8, polarMinor: 2 }).filter((n) => n.hints.id.startsWith('minor'));
  assert.equal(minor.length, 16);
});

test('eccentric rings: tangent mode makes every circle touch the outermost at one point', () => {
  const cs = nodesOf('eccentric-rings', { eccMode: 'tangent', eccAngle: -30, count: 14 }).filter((n) => n.type === 'circle');
  const outer = cs[cs.length - 1];
  const touch = [outer.cx + outer.r * Math.cos((-30 * Math.PI) / 180), outer.cy + outer.r * Math.sin((-30 * Math.PI) / 180)];
  for (const c of cs) near(Math.hypot(touch[0] - c.cx, touch[1] - c.cy), c.r, 1e-9, 'tangent point');
});

test('eccentric rings: filled bands stay nested however far the drift is pushed', () => {
  const r = run('eccentric-rings', { eccMode: 'drift', eccShift: 100, render: 'fill', count: 10 });
  assert.ok(r.warnings.some((w) => /nested/.test(w)));
  const bands = sceneNodes(r.scene).map((n) => { const r0 = n.cmds.find((c) => c[0] === 'A')[1], m = n.cmds[0]; return { r: r0, x: m[1] - r0, y: m[2] };  });
  assert.equal(bands.length, 10);
  for (let k = 1; k < bands.length; k++) {
    const d = Math.hypot(bands[k].x - bands[k - 1].x, bands[k].y - bands[k - 1].y);
    assert.ok(d <= bands[k].r - bands[k - 1].r + 1e-9, `band ${k}: centres ${d} apart, radii differ by ${bands[k].r - bands[k - 1].r}`);
  }
});

test('radial fan: blades at overlap 1 with no taper or skew tile the annulus exactly once', () => {
  const nodes = nodesOf('radial-fan', { count: 20, fanOverlap: 1, fanTaper: 1, fanSkew: 0, fanEnd: 'arc', innerR: 12, outerR: 44 });
  assert.equal(nodes.length, 20);
  const bad = [];
  for (const [x, y] of samplePoints(FRAMES.square, 3000, 1)) {
    const r = Math.hypot(x - C, y - C);
    if (r < 0.12 * S + 0.5 || r > 0.44 * S - 0.5) continue;
    const hits = nodes.filter((n) => pointInNode(n, x, y)).length;
    if (hits !== 1) bad.push(`${hits}`);
  }
  assert.deepEqual(bad.slice(0, 3), []);
});

test('radial fan: wide blades overlap, stacking order changes paint order only', () => {
  const a = nodesOf('radial-fan', { fanStack: 'forward' }), b = nodesOf('radial-fan', { fanStack: 'reverse' });
  assert.equal(a.length, b.length);
  assert.notEqual(a[0].hints.id, b[0].hints.id);
  assert.deepEqual(a.map((n) => n.hints.id).sort(), b.map((n) => n.hints.id).sort());
  const maxR = Math.max(...a.flatMap((n) => pts(n)).map(([x, y]) => Math.hypot(x - C, y - C)));
  near(maxR, 0.46 * S, 1e-6, 'rim radius');
});

test('spiral burst: every arm follows its spiral equation', () => {
  const unwrap = (q) => { let prev = Math.atan2(q[0][1] - C, q[0][0] - C), acc = prev; const th = [acc]; for (let i = 1; i < q.length; i++) { const a = Math.atan2(q[i][1] - C, q[i][0] - C); let d = a - prev; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; acc += d; th.push(acc); prev = a; } return th; };
  for (const type of ['archimedean', 'log', 'fermat']) {
    const r = run('spiral-burst', { spiralType: type, spiralTurns: 1.5, taper: 0, count: 1, innerR: 4, outerR: 44, rotation: 0 });
    const q = pts(sceneNodes(r.scene)[0]), th = unwrap(q);
    const rad = q.map(([x, y]) => Math.hypot(x - C, y - C));
    const Th = 1.5 * 2 * Math.PI, r1 = 0.44 * S, r0 = type === 'log' ? Math.max(0.04 * S, r1 * 0.02) : 0.04 * S;
    let worst = 0;
    for (let i = 0; i < q.length; i++) {
      const u = type === 'fermat' ? Math.sqrt(Math.max(th[i] - th[0], 0) / Th) : (th[i] - th[0]) / Th;
      const want = type === 'log' ? r0 * Math.pow(r1 / r0, u) : r0 + (r1 - r0) * u;
      worst = Math.max(worst, Math.abs(rad[i] - want) / r1);
    }
    assert.ok(worst < 2e-3, `${type}: worst relative error ${worst}`);
  }
});

test('spiral burst: zero turns gives straight rays; a taper makes filled ribbons', () => {
  const rays = nodesOf('spiral-burst', { spiralTurns: 0, taper: 0, count: 8 });
  for (const n of rays) { const q = pts(n); const a = Math.atan2(q[0][1] - C, q[0][0] - C); for (const [x, y] of q) near(Math.sin(Math.atan2(y - C, x - C) - a), 0, 1e-6, 'straight'); }
  assert.ok(nodesOf('spiral-burst', { taper: 0.8 }).every((n) => n.hints.kind === 'fill'));
});

test('segmented rings: counts follow the radius rule, duty sets the arc length, shift staggers rings', () => {
  const nodes = nodesOf('segmented-rings', { segCount: 60, segScale: 1, segDuty: 0.5, segShift: 0, rings: 5, innerR: 10, outerR: 40 });
  const byRing = new Map();
  for (const n of nodes) { const k = Number(n.hints.id.split(':')[1]); byRing.set(k, [...(byRing.get(k) ?? []), n]); }
  const rs = [...byRing.keys()].sort((a, b) => a - b).map((k) => 0.1 * S + (0.3 * S * k) / 4);
  [...byRing.keys()].sort((a, b) => a - b).forEach((k, i) => assert.equal(byRing.get(k).length, Math.round(60 * (rs[i] / rs[4]))));
  const first = byRing.get(4)[0], arc = first.cmds.find((c) => c[0] === 'A');
  const a0 = Math.atan2(first.cmds[0][2] - C, first.cmds[0][1] - C), a1 = Math.atan2(arc[7] - C, arc[6] - C);
  near(((a1 - a0 + 2 * Math.PI) % (2 * Math.PI)), (2 * Math.PI / 60) * 0.5, 1e-9, 'duty');
  near(arc[1], rs[4], 1e-9, 'arc radius');
  const shifted = nodesOf('segmented-rings', { segScale: 0, segShift: 0.5, segDuty: 0.5, rings: 2, segCount: 10 });
  const s0 = shifted.find((n) => n.hints.id === 'seg:0:0').cmds[0], s1 = shifted.find((n) => n.hints.id === 'seg:1:0').cmds[0];
  assert.notEqual(Math.atan2(s0[2] - C, s0[1] - C).toFixed(6), Math.atan2(s1[2] - C, s1[1] - C).toFixed(6));
});

test('segmented rings: duty 1 closes every ring with touching segments', () => {
  const nodes = nodesOf('segmented-rings', { segScale: 0, segDuty: 1, segShift: 0, rings: 2, segCount: 12 }).filter((n) => n.hints.id.startsWith('seg:1:'));
  assert.equal(nodes.length, 12);
  for (let i = 0; i < 12; i++) {
    const end = nodes[i].cmds[nodes[i].cmds.length - 1], start = nodes[(i + 1) % 12].cmds[0];
    assert.ok(Math.hypot(end[6] - start[1], end[7] - start[2]) < 1e-9);
  }
});

test('radial interference: sources sit on one circle and each ring radius is m * pitch (+ phase)', () => {
  const cs = nodesOf('radial-interference', { interSources: 4, interSpread: 15, interPitch: 3, interPhase: 0.25, innerR: 0, outerR: 40 }).filter((n) => n.type === 'circle');
  const bySrc = new Map();
  for (const c of cs) { const j = Number(c.hints.id.match(/^src(\d+):/)[1]); bySrc.set(j, [...(bySrc.get(j) ?? []), c]); }
  assert.equal(bySrc.size, 4);
  for (const [j, list] of bySrc) {
    near(Math.hypot(list[0].cx - C, list[0].cy - C), 0.15 * S, 1e-9, 'source distance');
    for (const c of list) { assert.equal(c.cx, list[0].cx); const m = Number(c.hints.id.split(':')[1]); near(c.r, m * 0.03 * S + 0.25 * 0.03 * S * j, 1e-9, 'radius'); assert.ok(c.r <= 0.4 * S + 1e-9); }
  }
});

test('progressive scaling: gain 1 makes every ring an exact scaled copy of the outer one', () => {
  const polys = nodesOf('progressive-scaling', { motif: 'square', orient: 'upright', scaleGain: 1, scaleRadii: 'geometric', scaleCount: 'constant', count: 12, rings: 6, scaleTwist: 0 });
  const rings = new Map();
  for (const n of polys) { const k = Number(n.hints.id.split(':')[1]); const c = n.points.reduce((a, q) => [a[0] + q[0] / 4, a[1] + q[1] / 4], [0, 0]); rings.set(k, { side: Math.hypot(n.points[1][0] - n.points[0][0], n.points[1][1] - n.points[0][1]), r: Math.hypot(c[0] - C, c[1] - C) }); }
  const ratios = [...rings.values()].map((v) => v.side / v.r);
  for (const q of ratios) near(q, ratios[0], 1e-9 * 100, 'side / radius');
  assert.equal(rings.size, 6);
});

test('progressive scaling: motif count follows the radius when asked, constant otherwise', () => {
  const count = (mode) => { const m = new Map(); for (const n of nodesOf('progressive-scaling', { scaleCount: mode, count: 40, rings: 5 })) { const k = n.hints.id.split(':')[1]; m.set(k, (m.get(k) ?? 0) + 1); } return [...m.values()]; };
  const prop = count('proportional'), con = count('constant');
  assert.ok(prop[0] < prop[prop.length - 1] && prop[prop.length - 1] === 40);
  assert.ok(con.every((v) => v === 40));
});

test('every new radial style is distinct and survives resizing with stable keys', () => {
  const sigs = new Map();
  for (const s of ['concentric-circles', 'concentric-polygons', 'radial-burst', 'ripples', 'radial-segments', 'circular-repetition', 'rotational-symmetry', 'polar-grid', 'eccentric-rings', 'radial-fan', 'spiral-burst', 'segmented-rings', 'radial-interference', 'progressive-scaling']) {
    const sig = geometrySignature(run(s, {}).scene);
    assert.ok(!sigs.has(sig), `${s} duplicates ${sigs.get(sig)}`);
    sigs.set(sig, s);
    const a = new Set(nodesOf(s, {}, FRAMES.square).map((n) => n.hints.key)), b = new Set(nodesOf(s, {}, FRAMES.story).map((n) => n.hints.key));
    assert.ok([...a].every((k) => b.has(k)), `${s} keys change with the artboard`);
  }
});
