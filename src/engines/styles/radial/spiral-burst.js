// Spiral burst. Arms that spiral outward from the hub. Three exact spirals, each parametrised by u in 0..1:
//   Archimedean  r = r0 + (r1 - r0) u,           theta = T u        (constant spacing between turns)
//   Logarithmic  r = r0 (r1 / r0)^u,              theta = T u        (equiangular, constant pitch angle)
//   Fermat       r = r0 + (r1 - r0) u,           theta = T u^2      (turns crowd towards the rim)
// With zero turns the arms are straight rays. Strokes use the analytic derivative for an exact G1 fit;
// a taper turns each arm into a filled ribbon that thins towards the rim.
import { path } from '../../../core/scene.js';
import { strokeCurve, variableRibbon } from '../../../core/geom/ribbon.js';
import { num, choice } from '../../style-kit.js';
import { TAU } from '../common.js';
import { radialFrame, CENTRE_USES } from './frame.js';

export default {
  id: 'spiral-burst', label: 'Spiral burst',
  defaults: { count: 14, innerR: 3, outerR: 48, strokeWidth: 0.7, taper: 0.7 },
  uses: [...CENTRE_USES, 'count', 'strokeWidth', 'taper', 'cap'],
  params: [
    choice('spiralType', 'Spiral', 'log', [['archimedean', 'Archimedean'], ['log', 'Logarithmic'], ['fermat', 'Fermat']], { group: 'Spiral' }),
    num('spiralTurns', 'Turns', 1.25, -6, 6, 0.05, { group: 'Spiral', remix: { min: -3, max: 3 } }),
  ],
  estimate: (p) => p.count * (1 + Math.ceil(Math.abs(p.spiralTurns))) + 1,
  generate({ p, S, W, H }) {
    const { cx, cy, r0, r1, rot } = radialFrame(p, S, W, H);
    const Th = p.spiralTurns * TAU, tol = 5e-5 * S;
    const r0e = p.spiralType === 'log' ? Math.max(r0, r1 * 0.02) : r0;
    const sw = (S * p.strokeWidth) / 100;
    const R = (u) => (p.spiralType === 'log' ? r0e * Math.pow(r1 / r0e, u) : r0e + (r1 - r0e) * u);
    const dR = (u) => (p.spiralType === 'log' ? R(u) * Math.log(r1 / r0e) : r1 - r0e);
    const T = (u) => (p.spiralType === 'fermat' ? Th * u * u : Th * u);
    const dT = (u) => (p.spiralType === 'fermat' ? 2 * Th * u : Th);
    const notes = new Set();
    const nodes = [];
    for (let i = 0; i < p.count; i++) {
      const phi = rot + (TAU * i) / p.count;
      const f = (u) => { const a = T(u) + phi, r = R(u); return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; };
      const df = (u) => { const a = T(u) + phi, r = R(u), rp = dR(u), ap = dT(u); return [rp * Math.cos(a) - r * ap * Math.sin(a), rp * Math.sin(a) + r * ap * Math.cos(a)]; };
      const id = `arm:${i}`;
      if (p.taper > 0) {
        const half = (u) => Math.max((sw / 2) * (1 - p.taper * u), sw * 0.01);
        nodes.push(path(variableRibbon(f, 0, 1, half, { tol, step: S * 2e-4, maxLen: S * 0.15, onLimit: (m) => notes.add(m) }), { id, key: id, seq: i, group: `arm${i % 2}` }));
      } else {
        nodes.push(path(strokeCurve(f, 0, 1, { tol, step: S * 2e-4, maxLen: S * 0.15, dfn: df, maxTurn: 0.4 }), { id, key: id, seq: i, group: `arm${i % 2}`, kind: 'stroke', strokeWidth: sw, cap: p.cap }));
      }
    }
    return { nodes, warnings: [...notes].slice(0, 1) };
  },
};
