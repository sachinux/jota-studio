// Wave interference. Every line is displaced by the sum of two plane waves: one runs along the line, the
// second travels at its own angle with its own frequency, and its phase depends on the line position.
// The beat between them draws moire bands across the field. Lines stay graphs of x, so they never cross.
import { path } from '../../../core/scene.js';
import { strokeCurve } from '../../../core/geom/ribbon.js';
import { num, angle } from '../../style-kit.js';
import { DEG, TAU } from '../common.js';
import { basis, lineOffsets, lineCountFor, LINE_USES } from './basis.js';

export default {
  id: 'wave-interference', label: 'Wave interference',
  defaults: { lineSpacing: 2.2, amplitude: 2.4, frequency: 4, thickness: 0.35, waveFreq2: 4.6, waveAngle2: 35, waveAmp2: 1 },
  uses: [...LINE_USES, 'amplitude', 'frequency', 'phase', 'cap'],
  params: [
    num('waveFreq2', 'Second wave frequency', 4.6, 0.1, 40, 0.05, { unit: 'cycles', group: 'Wave', remix: { min: 1, max: 9 } }),
    angle('waveAngle2', 'Second wave direction', 35, -85, 85, 0.5, { group: 'Wave', remix: { min: -60, max: 60 } }),
    num('waveAmp2', 'Second wave strength', 1, 0, 2, 0.01, { group: 'Wave', remix: { min: 0.4, max: 1.4 } }),
    angle('wavePhase2', 'Second wave phase', 0, -360, 360, 0.5, { group: 'Wave', remix: { min: 0, max: 360 } }),
  ],
  estimate: (p, f) => lineCountFor(p, f, (Math.min(f.w, f.h) * p.lineSpacing) / 100, (Math.min(f.w, f.h) * p.amplitude) / 25),
  generate({ p, frame }) {
    const { S, to, diag } = basis(frame, p);
    const spacing = (S * p.lineSpacing) / 100, sw = (S * p.thickness) / 100, a1 = (S * p.amplitude) / 100, a2 = a1 * p.waveAmp2;
    const k1 = (TAU * p.frequency) / S, k2 = (TAU * p.waveFreq2) / S, b = p.waveAngle2 * DEG, cb = Math.cos(b), sb = Math.sin(b);
    const ph1 = p.phase * DEG, ph2 = p.wavePhase2 * DEG;
    const L = diag * 1.02 + 2 * (a1 + a2) + 2 * sw, tol = 5e-5 * S;
    const nodes = [];
    let seq = 0;
    for (const { j, o } of lineOffsets(p, spacing, L / 2)) {
      const f = (x) => to(x, o + a1 * Math.sin(k1 * x + ph1) + a2 * Math.sin(k2 * (x * cb + o * sb) + ph2));
      const dfn = (x) => { const a = to(0, 0), q = to(1, a1 * k1 * Math.cos(k1 * x + ph1) + a2 * k2 * cb * Math.cos(k2 * (x * cb + o * sb) + ph2)); return [q[0] - a[0], q[1] - a[1]]; };
      const id = `wi:${j}`;
      nodes.push(path(strokeCurve(f, -L / 2, L / 2, { tol, step: S * 2e-4, maxLen: S * 0.12, dfn, maxTurn: 0.4 }), { id, key: id, seq: seq++, group: `line${j}`, kind: 'stroke', strokeWidth: sw, cap: p.cap }));
    }
    return nodes;
  },
};
