// Basket weave. Square blocks of n parallel strips alternate between horizontal and vertical runs.
// Each course of blocks can be shifted by whole strips, which turns the weave into a staggered basket.
import { rect } from '../../../core/scene.js';
import { hash01 } from '../../../core/rng.js';
import { num, int } from '../../style-kit.js';
import { kindOf, counter, mod } from '../common.js';

export default {
  id: 'basket-weave', label: 'Basket weave',
  defaults: { cols: 4, render: 'fill', strokeWidth: 0.25 },
  uses: ['cols', 'seed', 'density', 'render', 'strokeWidth'],
  params: [
    int('weaveStrips', 'Strips per block', 3, 1, 8, { group: 'Style', remix: { min: 2, max: 5 } }),
    int('weaveShift', 'Course shift (strips)', 0, 0, 7, { group: 'Style', remix: { min: 0, max: 2 } }),
    num('weaveGap', 'Gap', 0.4, 0, 4, 0.05, { unit: '%', group: 'Style', remix: { min: 0.1, max: 1 } }),
    num('weaveRound', 'Strip rounding', 0, 0, 50, 0.5, { unit: '%', group: 'Style', remix: { min: 0, max: 50 } }),
  ],
  estimate(p, f) {
    const b = f.w / p.cols;
    return Math.ceil((p.cols + 4) * (f.h / b + 4) * p.weaveStrips);
  },
  generate({ p, W, H, S }) {
    const b = W / p.cols, n = p.weaveStrips, s = b / n;
    const shift = Math.min(p.weaveShift, n - 1);
    const kind = kindOf(p.render), sw = (S * p.strokeWidth) / 100, g = (S * p.weaveGap) / 100;
    const next = counter();
    const nodes = [];
    const nj = Math.ceil(H / 2 / b) + 1, ni = Math.ceil(W / 2 / b) + 3;
    for (let j = -nj; j <= nj; j++) {
      for (let i = -ni - 2; i <= ni; i++) {
        if (hash01(p.seed, 'weave', 'present', i, j) * 100 >= p.density) continue;
        const horizontal = mod(i + j, 2) === 0;
        const x0 = W / 2 + (i - 0.5) * b + mod(j * shift * s, 2 * b), y0 = H / 2 + (j - 0.5) * b;
        for (let k = 0; k < n; k++) {
          const [x, y, w, h] = horizontal ? [x0, y0 + k * s, b, s] : [x0 + k * s, y0, s, b];
          const bw = w - (horizontal ? 0 : g), bh = h - (horizontal ? g : 0);
          const id = `w${i}_${j}:${k}`;
          const rx = (Math.min(bw, bh) * p.weaveRound) / 100;
          nodes.push(rect(x + (horizontal ? 0 : g / 2), y + (horizontal ? g / 2 : 0), bw, bh, { id, key: id, seq: next(), group: horizontal ? 'horizontal' : 'vertical', kind, strokeWidth: kind === 'fill' ? 0 : sw, rx }));
        }
      }
    }
    return nodes;
  },
};
