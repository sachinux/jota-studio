// Brick pattern. Courses are indexed from the centre course; bricks within a course by index x pitch.
// Bonds: running (constant offset), English (stretcher and header courses), Flemish (alternating in-course).
import { rect } from '../../../core/scene.js';
import { hash01 } from '../../../core/rng.js';
import { num, choice } from '../../style-kit.js';
import { kindOf, counter, mod } from '../common.js';

export default {
  id: 'brick', label: 'Brick pattern',
  defaults: { cols: 6, render: 'fill', strokeWidth: 0.25 },
  uses: ['cols', 'seed', 'density', 'render', 'strokeWidth'],
  params: [
    num('brickRatio', 'Length to height', 3, 1.2, 8, 0.05, { group: 'Style', remix: { min: 2, max: 5 } }),
    choice('brickBond', 'Bond', 'running', [['running', 'Running'], ['english', 'English'], ['flemish', 'Flemish']], { group: 'Style' }),
    num('brickOffset', 'Course offset', 0.5, 0, 1, 0.01, { group: 'Style', remix: { min: 0.2, max: 0.8 }, visibleWhen: { brickBond: 'running' } }),
    num('brickGap', 'Mortar', 0.6, 0, 5, 0.05, { unit: '%', group: 'Style', remix: { min: 0.1, max: 1.5 } }),
    num('brickRound', 'Corner radius', 0, 0, 50, 0.5, { unit: '%', group: 'Style', remix: { min: 0, max: 30 } }),
  ],
  estimate(p, f) {
    const l = f.w / p.cols, h = l / p.brickRatio;
    return Math.ceil((f.h / h + 4) * (p.cols + 3) * (p.brickBond === 'running' ? 1 : 1.5));
  },
  generate({ p, W, H, S }) {
    const L = W / p.cols, h = L / p.brickRatio;
    const kind = kindOf(p.render), sw = (S * p.strokeWidth) / 100, g = (S * p.brickGap) / 100;
    const next = counter();
    const nodes = [];
    const nj = Math.ceil(H / 2 / h) + 1;
    const add = (j, tag, x, y, w) => {
      if (hash01(p.seed, 'brick', 'present', j, tag) * 100 >= p.density) return;
      const bw = w - g, bh = h - g;
      if (bw <= 0 || bh <= 0) return;
      const id = `b${j}:${tag}`;
      nodes.push(rect(x + g / 2, y + g / 2, bw, bh, { id, key: id, seq: next(), group: `course${j}`, kind, strokeWidth: kind === 'fill' ? 0 : sw, rx: (Math.min(bw, bh) * p.brickRound) / 100 }));
    };
    for (let j = -nj; j <= nj; j++) {
      const y = H / 2 + (j - 0.5) * h;
      const odd = mod(j, 2) === 1;
      if (p.brickBond === 'running') {
        const sh = odd ? p.brickOffset : 0;
        for (let i = -Math.ceil(p.cols / 2) - 2; i <= Math.ceil(p.cols / 2) + 2; i++) add(j, `${i}`, W / 2 + (i + sh - 0.5) * L, y, L);
      } else if (p.brickBond === 'english') {
        if (!odd) for (let i = -Math.ceil(p.cols / 2) - 2; i <= Math.ceil(p.cols / 2) + 2; i++) add(j, `s${i}`, W / 2 + (i - 0.5) * L, y, L);
        else for (let k = -p.cols - 4; k <= p.cols + 4; k++) add(j, `h${k}`, W / 2 + (k + 1) * (L / 2) - L / 4, y, L / 2);
      } else {
        const period = 1.5 * L, start = W / 2 - L / 2 + (odd ? 0.75 * L : 0);
        const m = Math.ceil((W / 2 + L) / period) + 2;
        for (let q = -m; q <= m; q++) {
          add(j, `s${q}`, start + q * period, y, L);
          add(j, `h${q}`, start + q * period + L, y, L / 2);
        }
      }
    }
    return nodes;
  },
};
