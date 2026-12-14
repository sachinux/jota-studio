// Guilloche. Each line is a closed rosette x = s (cos t + e cos(k t + phi)), y = s (sin t - e sin(k t + phi)).
// A family of them, each smaller and rotated a little, makes the classic engraved-security rosette.
// Curves are fitted with the analytic derivative, so every one is a smooth closed cubic path.
// Lobes = k + 1. Loop depth is e * k: below 1 the lobes are rounded, above 1 each lobe carries a small loop.
import { path } from '../../../core/scene.js';
import { strokeCurve } from '../../../core/geom/ribbon.js';
import { num, int } from '../../style-kit.js';
import { DEG, TAU } from '../common.js';
import { centred, oddRows } from '../common.js';

export default {
  id: 'guilloche', label: 'Guilloché',
  defaults: { thickness: 0.12 },
  uses: ['thickness', 'cap'],
  params: [
    int('guilCols', 'Rosettes across', 1, 1, 8, { group: 'Rosette', remix: { min: 1, max: 3 } }),
    int('guilLobes', 'Lobes', 9, 2, 24, { group: 'Rosette', remix: { min: 3, max: 14 } }),
    num('guilLoop', 'Loop depth', 0.55, 0, 1.6, 0.01, { group: 'Rosette', remix: { min: 0.3, max: 1.3 } }),
    int('guilLines', 'Lines per rosette', 60, 1, 120, { group: 'Rosette', remix: { min: 12, max: 70 } }),
    num('guilSize', 'Rosette size', 0.92, 0.2, 1.6, 0.01, { group: 'Rosette', remix: { min: 0.6, max: 1.2 } }),
    num('guilSpread', 'Inner scale', 0.55, 0, 0.98, 0.01, { group: 'Family', remix: { min: 0.05, max: 0.5 } }),
    num('guilTwist', 'Twist per line', 1.5, -45, 45, 0.1, { unit: '°', group: 'Family', remix: { min: -15, max: 15 } }),
  ],
  estimate: (p, f) => p.guilCols * oddRows(0, f.w / p.guilCols, f.h) * p.guilLines,
  generate({ p, W, H, S }) {
    const c = W / p.guilCols, rows = oddRows(0, c, H);
    const R = (c / 2) * p.guilSize, sw = (S * p.thickness) / 100, tol = 5e-5 * S;
    const k = p.guilLobes - 1; // |e^(it) + e e^(-ikt)| has k + 1 maxima
    let rho = p.guilLoop;
    if (Math.abs(rho - 1) < 0.004) rho = 1.004; // exactly 1 would make a cusp with zero speed
    const e = rho / k;
    const nodes = [];
    let seq = 0;
    for (const jj of centred(rows, 0)) for (const ii of centred(p.guilCols, 0)) {
      const ox = W / 2 + ii * c, oy = H / 2 + jj * c;
      for (let n = 0; n < p.guilLines; n++) {
        const u = p.guilLines > 1 ? n / (p.guilLines - 1) : 0;
        const s = R * (1 - p.guilSpread * u) / (1 + e), phi = n * p.guilTwist * DEG;
        const f = (t) => [ox + s * (Math.cos(t) + e * Math.cos(k * t + phi)), oy + s * (Math.sin(t) - e * Math.sin(k * t + phi))];
        const df = (t) => [s * (-Math.sin(t) - e * k * Math.sin(k * t + phi)), s * (Math.cos(t) - e * k * Math.cos(k * t + phi))];
        const pb = strokeCurve(f, 0, TAU, { tol, step: S * 2e-4, maxLen: R * 0.5, dfn: df, maxTurn: 0.35 }).close();
        const id = `g${ii}_${jj}:${n}`;
        nodes.push(path(pb, { id, key: id, seq: seq++, group: `line${n % 3}`, kind: 'stroke', strokeWidth: sw, cap: p.cap, join: 'round' }));
      }
    }
    return nodes;
  },
};
