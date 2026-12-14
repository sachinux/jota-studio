// Modular arcs. Every square tile holds n concentric quarter-circle arcs centred on one of its corners.
// The corner is picked by a rule: rotating (i + j), mirrored (arcs of four tiles close into full circles),
// or hashed. Arcs are exact SVG arc commands.
import { path } from '../../../core/scene.js';
import { PathBuilder } from '../../../core/geom/path.js';
import { hash01 } from '../../../core/rng.js';
import { int, choice } from '../../style-kit.js';
import { centred, oddRows, counter, mod, RULE } from '../common.js';

const START = [0, Math.PI / 2, Math.PI, Math.PI * 1.5]; // TL, TR, BR, BL corner arcs

export default {
  id: 'modular-arcs', label: 'Modular arcs',
  defaults: { cols: 6, ruleWidth: 1.1 },
  uses: ['cols', 'rows', 'seed', 'density'],
  params: [
    int('arcRings', 'Arcs per tile', 4, 1, 12, { group: 'Style', remix: { min: 2, max: 7 } }),
    choice('arcRule', 'Corner rule', 'mirror', [['mirror', 'Mirrored'], ['rotate', 'Rotating'], ['random', 'Hashed']], { group: 'Style' }),
    choice('arcFill', 'Arcs as', 'lines', [['lines', 'Lines'], ['bands', 'Filled bands']], { group: 'Style' }),
    { ...RULE, visibleWhen: { arcFill: 'lines' } },
  ],
  estimate: (p, f) => p.cols * oddRows(p.rows, f.w / p.cols, f.h) * p.arcRings,
  generate({ p, W, H, S }) {
    const c = W / p.cols, rows = oddRows(p.rows, c, H);
    const sw = (S * p.ruleWidth) / 100;
    const next = counter();
    const nodes = [];
    const rowIdx = centred(rows, 0), colIdx = centred(p.cols, 0);
    rowIdx.forEach((jj, jr) => colIdx.forEach((ii, ic) => {
      if (hash01(p.seed, 'arcs', 'present', ii, jj) * 100 >= p.density) return;
      let o;
      if (p.arcRule === 'rotate') o = mod(ic + jr, 4);
      else if (p.arcRule === 'random') o = Math.floor(hash01(p.seed, 'arcs', 'o', ii, jj) * 4);
      else o = ic % 2 === 0 ? (jr % 2 === 0 ? 2 : 1) : (jr % 2 === 0 ? 3 : 0); // corner nearest the 2 x 2 block centre
      const x0 = W / 2 + ii * c - c / 2, y0 = H / 2 + jj * c - c / 2, x1 = x0 + c, y1 = y0 + c;
      const [px, py] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]][o];
      const a0 = START[o], a1 = a0 + Math.PI / 2;
      const id = `m${ii}_${jj}`;
      if (p.arcFill === 'lines') {
        for (let k = 1; k <= p.arcRings; k++) {
          const r = (c * k) / p.arcRings;
          const pb = new PathBuilder().moveTo(px + r * Math.cos(a0), py + r * Math.sin(a0)).arc(px, py, r, a0, a1);
          nodes.push(path(pb, { id: `${id}:${k}`, key: `${id}:${k}`, seq: next(), group: `ring${k}`, kind: 'stroke', strokeWidth: sw, cap: 'butt' }));
        }
      } else {
        const step = c / (2 * p.arcRings);
        for (let k = 0; k < p.arcRings; k++) {
          const ri = 2 * k * step, ro = ri + step;
          const pb = new PathBuilder().moveTo(px + ro * Math.cos(a0), py + ro * Math.sin(a0)).arc(px, py, ro, a0, a1);
          if (ri > 1e-9) pb.lineTo(px + ri * Math.cos(a1), py + ri * Math.sin(a1)).arc(px, py, ri, a1, a0);
          else pb.lineTo(px, py);
          pb.close();
          nodes.push(path(pb, { id: `${id}:${k}`, key: `${id}:${k}`, seq: next(), group: `ring${k}`, kind: 'fill' }));
        }
      }
    }));
    return nodes;
  },
};
