// Variable-width waves. A sine centre line carries a filled ribbon whose width swells and thins along a
// second sine: width(x) = mean * (1 + depth * sin(...)). Flanks are G1 cubic fits; width is capped by the
// local radius of curvature so the ribbon never folds.
import { path } from '../../../core/scene.js';
import { variableRibbon } from '../../../core/geom/ribbon.js';
import { num } from '../../style-kit.js';
import { DEG, TAU } from '../common.js';
import { basis, lineOffsets, lineCountFor, LINE_USES } from './basis.js';

export default {
  id: 'variable-waves', label: 'Variable-width waves',
  defaults: { lineSpacing: 5.5, amplitude: 3, frequency: 2.5, thickness: 2.4, phaseShift: 14 },
  uses: [...LINE_USES, 'amplitude', 'frequency', 'phase', 'phaseShift'],
  params: [
    num('waveDepth', 'Width modulation', 0.7, 0, 0.95, 0.01, { group: 'Wave', remix: { min: 0.3, max: 0.9 } }),
    num('waveWidthFreq', 'Width frequency', 5, 0.2, 40, 0.05, { unit: 'cycles', group: 'Wave', remix: { min: 1, max: 10 } }),
    num('waveWidthShift', 'Width shift per line', 25, -180, 180, 0.5, { unit: '°', group: 'Wave', remix: { min: -60, max: 60 } }),
  ],
  estimate: (p, f) => lineCountFor(p, f, (Math.min(f.w, f.h) * p.lineSpacing) / 100, (Math.min(f.w, f.h) * p.amplitude) / 50),
  generate({ p, frame }) {
    const { S, to, diag } = basis(frame, p);
    const spacing = (S * p.lineSpacing) / 100, w = (S * p.thickness) / 100, amp = (S * p.amplitude) / 100;
    const k = (TAU * p.frequency) / S, kw = (TAU * p.waveWidthFreq) / S, tol = 5e-5 * S;
    const L = diag * 1.02 + 2 * amp + 2 * w;
    const notes = new Set();
    const nodes = [];
    let seq = 0;
    for (const { j, o } of lineOffsets(p, spacing, L / 2)) {
      const ph = (p.phase + j * p.phaseShift) * DEG, pw = j * p.waveWidthShift * DEG;
      const centre = (x) => to(x, o + amp * Math.sin(k * x + ph));
      const half = (x) => 0.5 * w * (1 + p.waveDepth * Math.sin(kw * x + pw));
      const id = `vw:${j}`;
      nodes.push(path(variableRibbon(centre, -L / 2, L / 2, half, { tol, step: S * 2e-4, maxLen: S * 0.2, onLimit: (m) => notes.add(m) }), { id, key: id, seq: seq++, group: `line${j}` }));
    }
    return { nodes, warnings: [...notes] };
  },
};
