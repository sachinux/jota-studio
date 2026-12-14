// Penrose tiling (P3). Tile edge length is a continuous parameter: the subdivision depth is derived from it,
// and the wheel radius is then set to edge * phi^depth, so the patch always covers the artboard.
import { polygon } from '../../../core/scene.js';
import { penroseTriangles, pairRhombs, PHI } from '../../../core/geom/penrose.js';
import { insetConvex } from '../../../core/geom/polygon.js';
import { num, choice, angle } from '../../style-kit.js';
import { kindOf, counter, DEG } from '../common.js';

const plan = (p, W, H, S) => {
  const e = (S * p.penroseSize) / 100;
  const cx = W / 2 + (S * p.penroseX) / 100, cy = H / 2 + (S * p.penroseY) / 100;
  const far = Math.max(Math.hypot(cx, cy), Math.hypot(W - cx, cy), Math.hypot(cx, H - cy), Math.hypot(W - cx, H - cy)) + 3 * e;
  const need = far / Math.cos(Math.PI / 10);
  const depth = Math.max(1, Math.ceil(Math.log(need / e) / Math.log(PHI)));
  return { e, cx, cy, depth, R: e * PHI ** depth };
};

export default {
  id: 'penrose', label: 'Penrose tiling',
  defaults: { render: 'fill', penroseSize: 9 },
  uses: ['render', 'strokeWidth'],
  params: [
    num('penroseSize', 'Tile edge', 9, 1.5, 40, 0.1, { unit: '%', group: 'Style', remix: { min: 5, max: 16 } }),
    choice('penroseTile', 'Tiles', 'rhombs', [['rhombs', 'Rhombs'], ['triangles', 'Robinson triangles']], { group: 'Style' }),
    num('penroseGap', 'Gap', 0.3, 0, 3, 0.05, { unit: '%', group: 'Style', remix: { min: 0, max: 0.8 } }),
    angle('penroseRot', 'Rotation', 0, -180, 180, 0.5, { group: 'Transform', remix: { min: 0, max: 72 } }),
    num('penroseX', 'Symmetry centre X', 0, -50, 50, 0.5, { unit: '%', group: 'Transform', remix: { min: -15, max: 15 } }),
    num('penroseY', 'Symmetry centre Y', 0, -50, 50, 0.5, { unit: '%', group: 'Transform', remix: { min: -15, max: 15 } }),
  ],
  estimate(p, f) {
    const S = Math.min(f.w, f.h), e = (S * p.penroseSize) / 100;
    const n = ((f.w + 6 * e) * (f.h + 6 * e)) / (0.62 * e * e);
    return Math.ceil(n * (p.penroseTile === 'triangles' ? 2.1 : 1.1));
  },
  generate({ p, W, H, S }) {
    const { e, cx, cy, depth, R } = plan(p, W, H, S);
    const { tris, leg } = penroseTriangles({ cx, cy, R, rot: p.penroseRot * DEG - Math.PI / 2, depth, rect: [0, 0, W, H] });
    const kind = kindOf(p.render), sw = (S * p.strokeWidth) / 100, g = (S * p.penroseGap) / 200;
    const next = counter();
    const nodes = [];
    const hit = (pts) => {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const [x, y] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      return x1 >= 0 && x0 <= W && y1 >= 0 && y0 <= H;
    };
    const key = (pts) => pts.map(([x, y]) => `${Math.round((x - cx) / e * 100)}.${Math.round((y - cy) / e * 100)}`).join('_');
    const emit = (pts, group) => {
      if (!hit(pts)) return;
      const id = `p${key(pts)}`;
      const q = g > 0 ? insetConvex(pts, g) : pts;
      if (q.length < 3) return;
      nodes.push(polygon(q, { id, key: id, seq: next(), group, kind, strokeWidth: kind === 'fill' ? 0 : sw, join: 'round' }));
    };
    if (p.penroseTile === 'triangles') for (const [col, A, B, C] of tris) emit([A, B, C], col === 0 ? 'acute' : 'obtuse');
    else {
      const { rhombs, singles } = pairRhombs(tris, leg);
      for (const r of rhombs) emit(r.pts, r.thick ? 'thick' : 'thin');
      for (const [col, A, B, C] of singles) emit([A, B, C], col === 0 ? 'thin' : 'thick');
    }
    return nodes;
  },
};
