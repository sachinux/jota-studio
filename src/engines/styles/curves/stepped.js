// Stepped lines. Each line is a staircase: a tread of fixed run, then a riser of fixed rise. With a turn
// count the stairs climb for n steps then descend (a zigzag of steps). Right-angle corners can be filleted
// with exact circular arcs; the fillet radius is capped at half the shorter of run and rise.
import { path } from '../../../core/scene.js';
import { PathBuilder } from '../../../core/geom/path.js';
import { num, int } from '../../style-kit.js';
import { DEG } from '../common.js';
import { basis, lineOffsets, lineCountFor, LINE_USES } from './basis.js';

const tri = (m, T) => (T <= 0 ? m : T - Math.abs((((m % (2 * T)) + 2 * T) % (2 * T)) - T));

export default {
  id: 'stepped-lines', label: 'Stepped lines',
  defaults: { lineSpacing: 4, thickness: 0.6, stepRun: 8, stepRise: 4 },
  uses: [...LINE_USES, 'cap'],
  params: [
    num('stepRun', 'Tread length', 8, 1, 40, 0.1, { unit: '%', group: 'Steps', remix: { min: 4, max: 14 } }),
    num('stepRise', 'Riser height', 4, -30, 30, 0.1, { unit: '%', group: 'Steps', remix: { min: -8, max: 8 } }),
    int('stepTurn', 'Steps before reversing (0 = never)', 0, 0, 40, { group: 'Steps', remix: { min: 0, max: 6 } }),
    num('stepRound', 'Corner radius', 0, 0, 100, 1, { unit: '%', group: 'Steps', remix: { min: 0, max: 100 } }),
    num('stepShift', 'Slide per line', 0, 0, 1, 0.01, { group: 'Steps', remix: { min: 0, max: 0.5 } }),
  ],
  estimate: (p, f) => lineCountFor(p, f, (Math.min(f.w, f.h) * p.lineSpacing) / 100),
  generate({ p, frame }) {
    const { S, to, th, diag } = basis(frame, p);
    const spacing = (S * p.lineSpacing) / 100, sw = (S * p.thickness) / 100;
    const run = (S * p.stepRun) / 100, rise = (S * p.stepRise) / 100;
    const L = diag * 1.05 + 4 * run;
    const r = rise === 0 ? 0 : Math.min(run, Math.abs(rise)) / 2 * (p.stepRound / 100);
    const nodes = [];
    let seq = 0;
    // A climbing staircase is offset along its own normal: a plain vertical offset would lay every riser on
    // top of its neighbour. Up and down staircases (turning) keep the vertical offset and the optional slide.
    const hyp = Math.hypot(run, rise) || 1;
    const mono = p.stepTurn === 0;
    const nx = mono ? -rise / hyp : 0, ny = mono ? run / hyp : 1;
    const lines = lineOffsets(p, spacing, L / 2);
    for (const { j, o } of lines) {
      const shiftSteps = j * p.stepShift, ox = o * nx, oy = o * ny;
      const m0 = Math.floor((-L / 2 - ox) / run - shiftSteps) - 1, m1 = Math.ceil((L / 2 - ox) / run - shiftSteps) + 1;
      const X = (m) => (m + shiftSteps) * run + ox;
      const Y = (m) => oy + rise * tri(m, p.stepTurn);
      const pb = new PathBuilder();
      const P = (x, y) => to(x, y);
      pb.moveTo(...P(X(m0), Y(m0)));
      for (let m = m0; m < m1; m++) {
        const sgn = Math.sign(Y(m + 1) - Y(m)) || 1;
        const x1 = X(m + 1), y0 = Y(m), y1 = Y(m + 1);
        if (r > 1e-9) {
          pb.lineTo(...P(x1 - r, y0));
          const c1 = P(x1 - r, y0 + sgn * r);
          pb.arc(c1[0], c1[1], r, th - (sgn * Math.PI) / 2, th);
          pb.lineTo(...P(x1, y1 - sgn * r));
          const c2 = P(x1 + r, y1 - sgn * r);
          pb.arc(c2[0], c2[1], r, th + Math.PI, th + Math.PI - (sgn * Math.PI) / 2);
        } else {
          pb.lineTo(...P(x1, y0));
          pb.lineTo(...P(x1, y1));
        }
      }
      pb.lineTo(...P(X(m1), Y(m1)));
      const id = `st:${j}`;
      nodes.push(path(pb, { id, key: id, seq: seq++, group: `line${j}`, kind: 'stroke', strokeWidth: sw, cap: p.cap, join: r > 0 ? 'round' : 'miter' }));
    }
    return nodes;
  },
};
void DEG;
