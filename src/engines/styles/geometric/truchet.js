// Truchet tiles. Each square tile takes one of two (arcs, diagonals) or four (triangles) orientations,
// chosen from a hash of its lattice index. Arcs join at edge midpoints with a vertical or horizontal
// tangent, so neighbouring tiles continue each other smoothly and the pattern forms unbroken curves.

import { PathBuilder } from '../../../core/geom/path.js';
import { hash01 } from '../../../core/rng.js';
import { path, line, polygon } from '../../../core/scene.js';
import { num, choice } from '../../style-kit.js';
import { centred, oddRows, counter, RULE } from '../common.js';

export default {
  id: 'truchet', label: 'Truchet tiles',
  defaults: { cols: 8, ruleWidth: 1.8 },
  uses: ['cols', 'rows', 'seed', 'density'],
  params: [
    choice('truchetTile', 'Tile type', 'arcs', [['arcs', 'Quarter arcs'], ['diagonals', 'Diagonals'], ['triangles', 'Half squares']], { group: 'Style' }),
    num('tileMix', 'Orientation mix', 50, 0, 100, 1, { unit: '%', group: 'Style', remix: { min: 20, max: 80 } }),
    { ...RULE, visibleWhen: (v) => v.truchetTile !== 'triangles' },
  ],
  estimate: (p, f) => p.cols * oddRows(p.rows, f.w / p.cols, f.h),
  generate({ p, W, H, S }) {
    const c = W / p.cols, r = c / 2;
    const rows = oddRows(p.rows, c, H);
    const sw = (S * p.ruleWidth) / 100;
    const nodes = [];
    const next = counter();
    for (const jj of centred(rows, 0)) {
      for (const ii of centred(p.cols, 0)) {
        if (hash01(p.seed, 'truchet', 'present', ii, jj) * 100 >= p.density) continue;
        const x0 = W / 2 + ii * c - c / 2, y0 = H / 2 + jj * c - c / 2, x1 = x0 + c, y1 = y0 + c;
        const A = hash01(p.seed, 'truchet', 'o', ii, jj) * 100 < p.tileMix;
        const id = `t${ii}_${jj}`;
        const o = { id, key: id, seq: next(), group: A ? 'a' : 'b' };
        if (p.truchetTile === 'arcs') {
          const pb = new PathBuilder();
          if (A) {
            pb.moveTo(x0 + r, y0).arc(x0, y0, r, 0, Math.PI / 2);
            pb.moveTo(x1 - r, y1).arc(x1, y1, r, Math.PI, Math.PI * 1.5);
          } else {
            pb.moveTo(x1, y0 + r).arc(x1, y0, r, Math.PI / 2, Math.PI);
            pb.moveTo(x0, y1 - r).arc(x0, y1, r, -Math.PI / 2, 0);
          }
          nodes.push(path(pb, { ...o, kind: 'stroke', strokeWidth: sw, cap: 'round' }));
        } else if (p.truchetTile === 'diagonals') {
          nodes.push(A ? line(x0, y0, x1, y1, { ...o, strokeWidth: sw, cap: 'round' }) : line(x1, y0, x0, y1, { ...o, strokeWidth: sw, cap: 'round' }));
        } else {
          const half = hash01(p.seed, 'truchet', 'h', ii, jj) < 0.5;
          const TL = [x0, y0], TR = [x1, y0], BR = [x1, y1], BL = [x0, y1];
          const pts = A ? (half ? [TL, TR, BR] : [TL, BR, BL]) : (half ? [TL, TR, BL] : [TR, BR, BL]);
          nodes.push(polygon(pts, { ...o, kind: 'fill' }));
        }
      }
    }
    return nodes;
  },
};
