// Flowing ribbons. A ribbon follows a sine centre line and twists about it: its apparent width follows
// |cos| of a second phase, so it narrows to a point and widens again. Each half twist is one closed lens.
// Alternate half twists are the front and back face (separate colour groups).
import { path } from '../../../core/scene.js';
import { variableRibbon } from '../../../core/geom/ribbon.js';
import { num } from '../../style-kit.js';
import { DEG, TAU, mod } from '../common.js';
import { basis, lineOffsets, lineCountFor, LINE_USES } from './basis.js';

export default {
  id: 'flowing-ribbons', label: 'Flowing ribbons',
  defaults: { lineSpacing: 7, thickness: 4.2, amplitude: 4, frequency: 1.6, phaseShift: 20 },
  uses: [...LINE_USES, 'amplitude', 'frequency', 'phase', 'phaseShift'],
  params: [
    num('ribbonTwist', 'Half twists across', 5, 1, 24, 0.1, { group: 'Ribbon', remix: { min: 3, max: 12 } }),
    num('ribbonTwistShift', 'Twist shift per ribbon', 30, -180, 180, 0.5, { unit: '°', group: 'Ribbon', remix: { min: -60, max: 60 } }),
  ],
  estimate: (p, f) => lineCountFor(p, f, (Math.min(f.w, f.h) * p.lineSpacing) / 100) * (Math.ceil(p.ribbonTwist * (Math.hypot(f.w, f.h) / Math.min(f.w, f.h)) * 1.1) + 3),
  generate({ p, frame, S }) {
    const { to, diag } = basis(frame, p);
    const spacing = (S * p.lineSpacing) / 100, half = (S * p.thickness) / 200, amp = (S * p.amplitude) / 100;
    const k = (TAU * p.frequency) / S, kt = (Math.PI * p.ribbonTwist) / S; // one lens = half a period of |cos|, so lens length = S / ribbonTwist
    const L = diag * 1.02 + 2 * amp + 2 * half, tol = 5e-5 * S;
    const notes = new Set();
    const nodes = [];
    let seq = 0;
    for (const { j, o } of lineOffsets(p, spacing, L / 2)) {
      const ph = (p.phase + j * p.phaseShift) * DEG, pt = j * p.ribbonTwistShift * DEG;
      const centre = (x) => to(x, o + amp * Math.sin(k * x + ph));
      // zeros of cos(kt x + pt): kt x + pt = pi/2 + n pi
      const n0 = Math.floor((-L / 2 * kt + pt - Math.PI / 2) / Math.PI) - 1, n1 = Math.ceil((L / 2 * kt + pt - Math.PI / 2) / Math.PI) + 1;
      for (let n = n0; n < n1; n++) {
        const a = (Math.PI / 2 + n * Math.PI - pt) / kt, b = a + Math.PI / kt;
        if (b < -L / 2 || a > L / 2) continue;
        const hw = (x) => half * Math.abs(Math.cos(kt * x + pt));
        const id = `rb${j}:${n}`;
        nodes.push(path(variableRibbon(centre, a, b, hw, { tol, step: S * 2e-4, maxLen: S * 0.2, onLimit: (m) => notes.add(m) }), { id, key: id, seq: seq++, group: `face${mod(n, 2)}` }));
      }
    }
    return { nodes, warnings: [...notes].slice(0, 1) };
  },
};
