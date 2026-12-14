// Voronoi cells of a jittered lattice. Cells are exact (every bisector in a 7 x 7 neighbourhood), tile the
// plane with no gaps, and are anchored to lattice indices so resizing the artboard keeps every cell.
import { polygon } from '../../../core/scene.js';
import { voronoiCells } from '../../../core/geom/voronoi.js';
import { bboxHits } from '../../../core/geom/polygon.js';
import { hash01 } from '../../../core/rng.js';
import { kindOf, counter } from '../common.js';
import { MESH_PARAMS, meshSites } from './mesh-params.js';

export default {
  id: 'voronoi', label: 'Voronoi',
  defaults: { cols: 9, render: 'fill', cellJitter: 0.85, cellGap: 0.4, strokeWidth: 0.3 },
  uses: ['cols', 'seed', 'density', 'render', 'strokeWidth'],
  params: MESH_PARAMS,
  estimate: (p, f) => Math.ceil(meshSites(p, f.w, f.h).count * 0.9),
  generate({ p, W, H, S }) {
    const m = meshSites(p, W, H);
    const gap = (S * p.cellGap) / 100;
    const kind = kindOf(p.render);
    const sw = (S * p.strokeWidth) / 100;
    const cells = voronoiCells({ siteAt: m.siteAt, range: m.range, bbox: m.bbox, gap });
    const next = counter();
    const nodes = [];
    for (const c of cells) {
      if (!bboxHits(c.pts, -1, -1, W + 1, H + 1)) continue;
      if (hash01(p.seed, 'voronoi', 'present', c.i, c.j) * 100 >= p.density) continue;
      const id = `v${c.i}_${c.j}`;
      nodes.push(polygon(c.pts, { id, key: id, seq: next(), group: `row${c.j}`, kind, strokeWidth: kind === 'fill' ? 0 : sw, join: 'round' }));
    }
    return nodes;
  },
};
