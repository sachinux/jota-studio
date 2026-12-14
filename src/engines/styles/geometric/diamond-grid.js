// Diamond (harlequin) grid. Rhombi of width w and height h = w * ratio centred on two interleaved lattices
// tile the plane exactly. Modes: plain tiles, nested diamonds, and faceted diamonds (four triangles each).
import { polygon, path } from '../../../core/scene.js';
import { PathBuilder } from '../../../core/geom/path.js';
import { insetConvex } from '../../../core/geom/polygon.js';
import { hash01 } from '../../../core/rng.js';
import { num, int, choice } from '../../style-kit.js';
import { kindOf, counter } from '../common.js';

const dims = (p, W, H) => { const w = W / p.cols; return { w, h: w * p.diamondRatio }; };

export default {
  id: 'diamond-grid', label: 'Diamond grid',
  defaults: { cols: 6, render: 'fill', diamondRatio: 1.5, strokeWidth: 0.3 },
  uses: ['cols', 'seed', 'density', 'render', 'strokeWidth'],
  params: [
    num('diamondRatio', 'Height to width', 1.5, 0.4, 3, 0.01, { group: 'Style', remix: { min: 0.8, max: 2.2 } }),
    choice('diamondMode', 'Pattern', 'tiles', [['tiles', 'Tiles'], ['nested', 'Nested diamonds'], ['faceted', 'Faceted']], { group: 'Style' }),
    int('diamondNest', 'Nested rings', 4, 2, 10, { group: 'Style', remix: { min: 2, max: 6 }, visibleWhen: { diamondMode: 'nested' } }),
    num('diamondGap', 'Gap', 0.3, 0, 4, 0.05, { unit: '%', group: 'Style', remix: { min: 0, max: 1 }, visibleWhen: (v) => v.diamondMode !== 'nested' }),
  ],
  estimate(p, f) {
    const { w, h } = dims(p, f.w, f.h);
    const cells = 2 * (f.w / w + 3) * (f.h / h + 3);
    return Math.ceil(cells * (p.diamondMode === 'faceted' ? 4 : p.diamondMode === 'nested' ? p.diamondNest : 1));
  },
  generate({ p, W, H, S }) {
    const { w, h } = dims(p, W, H);
    const kind = kindOf(p.render), sw = (S * p.strokeWidth) / 100, g = (S * p.diamondGap) / 200;
    const next = counter();
    const nodes = [];
    const ni = Math.ceil(W / 2 / w) + 2, nj = Math.ceil(H / 2 / h) + 2;
    const style = (id, group) => ({ id, key: id, seq: next(), group, kind, strokeWidth: kind === 'fill' ? 0 : sw, join: 'miter' });
    for (let j = -nj; j <= nj; j++) {
      for (let i = -ni; i <= ni; i++) {
        for (const half of [0, 1]) {
          const cx = W / 2 + (i + half / 2) * w, cy = H / 2 + (j + half / 2) * h;
          if (cx < -w || cx > W + w || cy < -h || cy > H + h) continue;
          if (hash01(p.seed, 'diamond', 'present', i, j, half) * 100 >= p.density) continue;
          const id = `d${i}_${j}_${half}`;
          const T = [cx, cy - h / 2], R = [cx + w / 2, cy], B = [cx, cy + h / 2], L = [cx - w / 2, cy], C = [cx, cy];
          if (p.diamondMode === 'tiles') {
            const pts = g > 0 ? insetConvex([T, R, B, L], g) : [T, R, B, L];
            if (pts.length >= 3) nodes.push(polygon(pts, style(id, `row${j}`)));
          } else if (p.diamondMode === 'faceted') {
            const faces = [['n', [T, R, C]], ['e', [R, B, C]], ['s', [B, L, C]], ['w', [L, T, C]]];
            for (const [name, pts] of faces) {
              const q = g > 0 ? insetConvex(pts, g) : pts;
              if (q.length >= 3) nodes.push(polygon(q, style(`${id}:${name}`, name)));
            }
          } else {
            for (let k = p.diamondNest; k >= 1; k--) {
              const s = k / p.diamondNest, s0 = (k - 1) / p.diamondNest;
              const at = (sc) => [[cx, cy - (h / 2) * sc], [cx + (w / 2) * sc, cy], [cx, cy + (h / 2) * sc], [cx - (w / 2) * sc, cy]];
              if (kind === 'stroke' || k === 1) { nodes.push(polygon(at(s), style(`${id}:${k}`, `ring${k}`))); continue; }
              const pb = new PathBuilder();
              at(s).forEach(([x, y], q) => (q ? pb.lineTo(x, y) : pb.moveTo(x, y)));
              pb.close();
              at(s0).reverse().forEach(([x, y], q) => (q ? pb.lineTo(x, y) : pb.moveTo(x, y)));
              pb.close();
              nodes.push(path(pb, { ...style(`${id}:${k}`, `ring${k}`), fillRule: 'evenodd' }));
            }
          }
        }
      }
    }
    return nodes;
  },
};
