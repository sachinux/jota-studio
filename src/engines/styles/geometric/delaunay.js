// Delaunay triangulation of a jittered lattice, taken as the exact dual of the local Voronoi cells:
// every Voronoi vertex is the circumcentre of one triangle, so each triangle's circumcircle holds no
// other site. Faces tile the hull with no gaps; the wireframe draws every edge once.
import { polygon, line, circle } from '../../../core/scene.js';
import { voronoiCells, delaunayFromCells } from '../../../core/geom/voronoi.js';
import { bboxHits, insetConvex } from '../../../core/geom/polygon.js';
import { num, choice, flag } from '../../style-kit.js';
import { kindOf, counter } from '../common.js';
import { MESH_PARAMS, meshSites } from './mesh-params.js';

export default {
  id: 'delaunay', label: 'Delaunay triangulation',
  defaults: { cols: 9, render: 'fill', cellJitter: 0.85, cellGap: 0.3, strokeWidth: 0.3 },
  uses: ['cols', 'seed', 'render', 'strokeWidth'],
  params: [
    ...MESH_PARAMS,
    choice('meshMode', 'Output', 'faces', [['faces', 'Triangles'], ['wireframe', 'Wireframe']], { group: 'Style' }),
    num('meshLine', 'Wire thickness', 0.35, 0.05, 4, 0.05, { unit: '%', group: 'Style', remix: { min: 0.15, max: 0.8 }, visibleWhen: { meshMode: 'wireframe' } }),
    flag('meshDots', 'Vertex dots', false, { group: 'Style', visibleWhen: { meshMode: 'wireframe' } }),
    num('meshDot', 'Dot size', 0.9, 0.1, 5, 0.05, { unit: '%', group: 'Style', remix: { min: 0.5, max: 1.8 }, visibleWhen: (v) => v.meshMode === 'wireframe' && v.meshDots }),
  ],
  estimate: (p, f) => Math.ceil(meshSites(p, f.w, f.h).count * (p.meshMode === 'wireframe' ? 3.4 : 2.2)),
  generate({ p, W, H, S }) {
    const m = meshSites(p, W, H);
    const cells = voronoiCells({ siteAt: m.siteAt, range: m.range, bbox: m.bbox, gap: 0 });
    const tris = delaunayFromCells(cells);
    const pos = (k) => { const [i, j] = k.split(',').map(Number); return m.siteAt(i, j); };
    const next = counter();
    const nodes = [];
    const hit = (pts) => bboxHits(pts, -1, -1, W + 1, H + 1);
    if (p.meshMode === 'wireframe') {
      const sw = (S * p.meshLine) / 100;
      const edges = new Set();
      const sites = new Set();
      for (const t of tris) {
        const pts = t.map(pos);
        if (!hit(pts)) continue;
        for (let k = 0; k < 3; k++) {
          const a = t[k], b = t[(k + 1) % 3];
          edges.add(a < b ? `${a}|${b}` : `${b}|${a}`);
        }
        t.forEach((s) => sites.add(s));
      }
      for (const e of [...edges].sort()) {
        const [a, b] = e.split('|');
        const A = pos(a), B = pos(b);
        nodes.push(line(A[0], A[1], B[0], B[1], { id: `e${a}-${b}`, key: `e${a}-${b}`, seq: next(), group: 'edges', strokeWidth: sw, cap: 'round' }));
      }
      if (p.meshDots) {
        const r = (S * p.meshDot) / 200 * 2;
        for (const s of [...sites].sort()) { const q = pos(s); nodes.push(circle(q[0], q[1], r, { id: `d${s}`, key: `d${s}`, seq: next(), group: 'vertices', role: 'accent' })); }
      }
      return nodes;
    }
    const kind = kindOf(p.render);
    const sw = (S * p.strokeWidth) / 100;
    const g = (S * p.cellGap) / 200;
    for (const t of tris.sort()) {
      let pts = t.map(pos);
      if (!hit(pts)) continue;
      if (g > 0) { pts = insetConvex(pts, g); if (pts.length < 3) continue; }
      const id = `t${t.join('_')}`;
      nodes.push(polygon(pts, { id, key: id, seq: next(), group: 'faces', kind, strokeWidth: kind === 'fill' ? 0 : sw, join: 'round' }));
    }
    return nodes;
  },
};
