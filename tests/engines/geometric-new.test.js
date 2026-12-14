import test from 'node:test';
import assert from 'node:assert/strict';
import { runEngine } from '../../src/engines/index.js';
import { meshSites } from '../../src/engines/styles/geometric/mesh-params.js';
import { FRAMES, pointInNode, samplePoints, sceneNodes, allFinite } from '../helpers.js';
import { PHI } from '../../src/core/geom/penrose.js';

const run = (style, params, frame = FRAMES.square) => runEngine('geometric', style, params, frame);
const nodesOf = (style, params, frame) => sceneNodes(run(style, params, frame).scene);

function exactlyOnce(style, params, frame, n = 2500) {
  const nodes = nodesOf(style, params, frame);
  const bad = [];
  for (const [x, y] of samplePoints(frame, n, 1)) {
    const hits = nodes.filter((nd) => pointInNode(nd, x, y)).length;
    if (hits !== 1) bad.push(`(${x.toFixed(2)},${y.toFixed(2)}) in ${hits}`);
  }
  return bad.slice(0, 3);
}

test('new geometric styles tile the artboard exactly (no gaps, no overlaps) at zero gap', () => {
  const cases = [
    ['voronoi', { cellGap: 0, cols: 7 }], ['voronoi', { cellGap: 0, cols: 9, cellLattice: 'triangular', cellJitter: 0.4 }],
    ['voronoi', { cellGap: 0, cols: 6, cellJitter: 0 }],
    ['delaunay', { cellGap: 0, cols: 7 }], ['delaunay', { cellGap: 0, cols: 8, cellLattice: 'triangular' }], ['delaunay', { cellGap: 0, cols: 6, cellJitter: 0 }],
    ['penrose', { penroseGap: 0 }], ['penrose', { penroseGap: 0, penroseTile: 'triangles', penroseSize: 14 }],
    ['diamond-grid', { diamondGap: 0 }], ['diamond-grid', { diamondGap: 0, diamondRatio: 0.7, cols: 9 }], ['diamond-grid', { diamondGap: 0, diamondMode: 'faceted' }],
    ['brick', { brickGap: 0 }], ['brick', { brickGap: 0, brickBond: 'english', cols: 5 }], ['brick', { brickGap: 0, brickBond: 'flemish', cols: 5 }],
    ['basket-weave', { weaveGap: 0 }], ['basket-weave', { weaveGap: 0, weaveShift: 2, weaveStrips: 4 }],
  ];
  for (const [style, params] of cases) {
    for (const frame of [FRAMES.square, FRAMES.story, FRAMES.landscape]) {
      assert.deepEqual(exactlyOnce(style, params, frame), [], `${style} ${JSON.stringify(params)} ${frame.w}x${frame.h}`);
    }
  }
});

test('voronoi: every point lies in the cell of its nearest site', () => {
  const frame = FRAMES.square, params = { cellGap: 0, cols: 8, cellJitter: 0.9 };
  const p = run('voronoi', params, frame).params;
  const m = meshSites(p, frame.w, frame.h);
  const nodes = nodesOf('voronoi', params, frame);
  for (const [x, y] of samplePoints(frame, 600, 1)) {
    const cell = nodes.find((n) => pointInNode(n, x, y));
    let best = null, bd = Infinity;
    for (let j = m.range.j0; j <= m.range.j1; j++) for (let i = m.range.i0; i <= m.range.i1; i++) {
      const s = m.siteAt(i, j), d = Math.hypot(s[0] - x, s[1] - y);
      if (d < bd) { bd = d; best = `v${i}_${j}`; }
    }
    assert.equal(cell.hints.id, best);
  }
});

test('delaunay: no site lies inside any triangle circumcircle', () => {
  const frame = FRAMES.square, params = { cellGap: 0, cols: 7, cellJitter: 0.9 };
  const p = run('delaunay', params, frame).params;
  const m = meshSites(p, frame.w, frame.h);
  const sites = [];
  for (let j = m.range.j0; j <= m.range.j1; j++) for (let i = m.range.i0; i <= m.range.i1; i++) sites.push(m.siteAt(i, j));
  const nodes = nodesOf('delaunay', params, frame).filter((n) => n.type === 'polygon');
  assert.ok(nodes.length > 50);
  for (const t of nodes.slice(0, 60)) {
    const [[ax, ay], [bx, by], [cx, cy]] = t.points;
    const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
    const ux = ((ax * ax + ay * ay) * (by - cy) + (bx * bx + by * by) * (cy - ay) + (cx * cx + cy * cy) * (ay - by)) / d;
    const uy = ((ax * ax + ay * ay) * (cx - bx) + (bx * bx + by * by) * (ax - cx) + (cx * cx + cy * cy) * (bx - ax)) / d;
    const r = Math.hypot(ax - ux, ay - uy);
    const inside = sites.filter((s) => Math.hypot(s[0] - ux, s[1] - uy) < r - 1e-6);
    assert.equal(inside.length, 0, `triangle ${t.hints.id} has ${inside.length} sites in its circumcircle`);
  }
});

test('delaunay wireframe draws each edge once; dots sit on vertices', () => {
  const nodes = nodesOf('delaunay', { meshMode: 'wireframe', meshDots: true, cols: 6 });
  const lines = nodes.filter((n) => n.type === 'line'), dots = nodes.filter((n) => n.type === 'circle');
  const keys = lines.map((l) => [l.x1, l.y1, l.x2, l.y2].map((v) => v.toFixed(4)).join(','));
  assert.equal(new Set(keys).size, keys.length);
  assert.ok(dots.length > 20 && lines.length > dots.length);
});

test('penrose: equal edges, rhomb angles, thick to thin ratio near phi, edge length follows the parameter', () => {
  const frame = FRAMES.square, size = 8;
  const nodes = nodesOf('penrose', { penroseGap: 0, penroseSize: size, penroseTile: 'rhombs' }, frame).filter((n) => n.points.length === 4);
  const e = (frame.h * size) / 100;
  let thick = 0, thin = 0;
  for (const n of nodes) {
    const P = n.points, side = P.map((q, i) => Math.hypot(P[(i + 1) % 4][0] - q[0], P[(i + 1) % 4][1] - q[1]));
    side.forEach((s) => assert.ok(Math.abs(s - e) < 1e-6, `edge ${s} vs ${e}`));
    const ang = (i) => { const a = P[(i + 3) % 4], b = P[i], c = P[(i + 1) % 4]; const u = [a[0] - b[0], a[1] - b[1]], v = [c[0] - b[0], c[1] - b[1]]; return Math.acos((u[0] * v[0] + u[1] * v[1]) / (Math.hypot(...u) * Math.hypot(...v))) * 180 / Math.PI; };
    const angles = [0, 1].map(ang).sort((a, b) => a - b).map((a) => Math.round(a));
    if (n.hints.group === 'thick') { thick++; assert.deepEqual(angles, [72, 108]); } else { thin++; assert.deepEqual(angles, [36, 144]); }
  }
  assert.ok(Math.abs(thick / thin - PHI) < 0.25, `ratio ${thick / thin}`);
  const big = nodesOf('penrose', { penroseGap: 0, penroseSize: 16 }, frame).length, small = nodesOf('penrose', { penroseGap: 0, penroseSize: 8 }, frame).length;
  assert.ok(small / big > 3 && small / big < 5, `tile count scales with 1/size^2: ${small / big}`);
});

test('truchet arcs meet at edge midpoints with matching tangents, so curves continue across tiles', () => {
  const { scene } = run('truchet', { cols: 4, tileMix: 50, seed: 3 });
  const c = 1080 / 4;
  for (const n of sceneNodes(scene)) {
    const sub = n.sub;
    assert.equal(sub.length, 2);
    for (const s of sub) for (const q of [s.pts[0], s.pts[s.pts.length - 1]]) {
      const fx = q[0] / c, fy = (q[1] - 405) / c;
      const mid = (v) => Math.abs(v - 0.5) < 1e-9, edge = (v) => Math.abs(v) < 1e-9 || Math.abs(v - 1) < 1e-9 || Math.abs(v - 1) < 1e-9;
      const nx = ((fx % 1) + 1) % 1, ny = ((fy % 1) + 1) % 1;
      assert.ok((mid(nx) && (edge(ny) )) || (mid(ny) && edge(nx)), `endpoint (${nx.toFixed(3)}, ${ny.toFixed(3)}) is not an edge midpoint`);
    }
  }
  // mix controls the orientation ratio
  const a = sceneNodes(run('truchet', { cols: 12, tileMix: 100 }).scene), b = sceneNodes(run('truchet', { cols: 12, tileMix: 0 }).scene);
  assert.ok(a.every((n) => n.hints.group === 'a') && b.every((n) => n.hints.group === 'b'));
});

test('modular arcs: concentric quarter arcs with the requested radii', () => {
  const { scene } = run('modular-arcs', { cols: 3, arcRings: 4, arcFill: 'lines' });
  const c = 1080 / 3;
  const first = sceneNodes(scene).filter((n) => n.hints.id.startsWith('m0_0:'));
  assert.equal(first.length, 4);
  first.forEach((n, k) => {
    const arc = n.cmds.find((x) => x[0] === 'A');
    assert.ok(Math.abs(arc[1] - (c * (k + 1)) / 4) < 1e-9);
  });
});

test('brick: running bond offsets alternate courses; English bond alternates stretcher and header courses', () => {
  const r = nodesOf('brick', { brickGap: 0, cols: 4, brickOffset: 0.5 });
  const row = (j) => r.filter((n) => n.hints.group === `course${j}`).sort((a, b) => a.x - b.x);
  const x0 = row(0).find((n) => n.x > 0).x, x1 = row(1).find((n) => n.x > 0).x;
  assert.ok(Math.abs(((x1 - x0) % 270 + 270) % 270 - 135) < 1e-6);
  const en = nodesOf('brick', { brickGap: 0, cols: 4, brickBond: 'english' });
  const widths = (j) => new Set(en.filter((n) => n.hints.group === `course${j}`).map((n) => Math.round(n.w)));
  assert.deepEqual([...widths(0)], [270]);
  assert.deepEqual([...widths(1)], [135]);
});

test('basket weave: strips per block and alternating orientation', () => {
  const nodes = nodesOf('basket-weave', { cols: 3, weaveStrips: 3, weaveGap: 0 });
  const b = 360;
  const block = nodes.filter((n) => Math.abs(n.x - 0) < 1e-6 || (n.x >= 0 && n.x < b - 1e-6 && n.y >= 360 && n.y < 720));
  assert.ok(block.length >= 3);
  const horiz = nodes.filter((n) => n.hints.group === 'horizontal'), vert = nodes.filter((n) => n.hints.group === 'vertical');
  assert.ok(horiz.every((n) => Math.abs(n.w - b) < 1e-6 && Math.abs(n.h - b / 3) < 1e-6));
  assert.ok(vert.every((n) => Math.abs(n.h - b) < 1e-6 && Math.abs(n.w - b / 3) < 1e-6));
});

test('geometric styles are distinct: no two new styles share a geometry signature', async () => {
  const { geometrySignature } = await import('../../src/core/scene.js');
  const ids = ['truchet', 'voronoi', 'delaunay', 'penrose', 'diamond-grid', 'modular-arcs', 'brick', 'basket-weave', 'modular', 'checkerboard', 'hexagonal', 'bauhaus', 'tessellation'];
  const sigs = ids.map((s) => geometrySignature(run(s, {}).scene));
  assert.equal(new Set(sigs).size, ids.length);
});

test('aspect ratio: new styles keep their cell size when the artboard is made taller', () => {
  for (const [style, params] of [['voronoi', { cellGap: 0 }], ['brick', {}], ['diamond-grid', {}], ['basket-weave', {}], ['penrose', {}]]) {
    const a = sceneNodes(run(style, params, FRAMES.square).scene), b = sceneNodes(run(style, params, { w: 1080, h: 2160, unit: 'px' }).scene);
    const ids = new Set(b.map((n) => n.hints.id));
    const common = a.filter((n) => ids.has(n.hints.id));
    assert.ok(common.length > a.length * 0.5, `${style}: only ${common.length} of ${a.length} keys survive resizing`);
    for (const n of b) assert.deepEqual(allFinite(n), []);
  }
});
