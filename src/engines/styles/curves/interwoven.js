// Interwoven lines. Each braid is two sine strands in antiphase. They cross where sin = 0; at each crossing
// one strand passes over and the other is cut open with clear space, alternating along the braid.
// The cut length is derived from the crossing angle so the visible clearance equals the parameter.
import { path } from '../../../core/scene.js';
import { strokeCurve } from '../../../core/geom/ribbon.js';
import { num } from '../../style-kit.js';
import { DEG, TAU } from '../common.js';
import { basis, lineOffsets, lineCountFor, LINE_USES } from './basis.js';

export default {
  id: 'interwoven', label: 'Interwoven lines',
  defaults: { lineSpacing: 8, amplitude: 2.6, frequency: 6, thickness: 0.9, direction: 0 },
  uses: [...LINE_USES, 'amplitude', 'frequency', 'phase', 'cap'],
  params: [num('braidGap', 'Crossing clearance', 0.5, 0.05, 4, 0.05, { unit: '%', group: 'Wave', remix: { min: 0.2, max: 1.2 } })],
  estimate: (p, f) => lineCountFor(p, f, (Math.min(f.w, f.h) * p.lineSpacing) / 100, (Math.min(f.w, f.h) * p.amplitude) / 50) * 2 * (Math.ceil((Math.hypot(f.w, f.h) * 1.1 * p.frequency) / Math.min(f.w, f.h)) + 3),
  generate({ p, frame }) {
    const { S, to, diag } = basis(frame, p);
    const spacing = (S * p.lineSpacing) / 100, sw = (S * p.thickness) / 100, amp = (S * p.amplitude) / 100, gap = (S * p.braidGap) / 100;
    const k = (TAU * p.frequency) / S, ph = p.phase * DEG;
    const L = diag * 1.02 + 2 * amp + 2 * sw, tol = 5e-5 * S;
    const m = amp * k, alpha = Math.atan(m);
    const sin2a = Math.max(Math.sin(2 * alpha), 0.05);
    const dx = Math.min((sw / 2 + gap) / sin2a * Math.cos(alpha), 0.45 * (Math.PI / k)); // half cut in x
    const nodes = [];
    let seq = 0;
    for (const { j, o } of lineOffsets(p, spacing, L / 2)) {
      for (const s of [1, -1]) {
        const fn = (x) => to(x, o + s * amp * Math.sin(k * x + ph));
        const dfn = (x) => { const a = to(0, 0), b = to(1, s * amp * k * Math.cos(k * x + ph)); return [b[0] - a[0], b[1] - a[1]]; };
        // crossings at x_n = (n*pi - ph) / k; strand s is under when (n + (s > 0 ? 1 : 0)) is odd
        const nA = Math.floor((-L / 2 * k + ph) / Math.PI) - 1, nB = Math.ceil((L / 2 * k + ph) / Math.PI) + 1;
        const under = [];
        for (let n = nA; n <= nB; n++) if (((n + (s > 0 ? 1 : 0)) % 2 + 2) % 2 === 1) under.push((n * Math.PI - ph) / k);
        // keep everything outside the cut windows (windows are clipped to the strand, never dropped half-way)
        const keep = [];
        let pos = -L / 2;
        for (const u of under) {
          const lo = u - dx, hi = u + dx;
          if (hi <= -L / 2) continue;
          if (lo >= L / 2) break;
          if (lo > pos) keep.push([pos, lo]);
          pos = Math.max(pos, hi);
        }
        if (pos < L / 2) keep.push([pos, L / 2]);
        for (const [a, b] of keep) {
          if (b - a < 1e-6) continue;
          const id = `w${j}:${s > 0 ? 'a' : 'b'}:${Math.round(a)}`;
          nodes.push(path(strokeCurve(fn, a, b, { tol, step: S * 2e-4, maxLen: S * 0.25, dfn }), { id, key: id, seq: seq++, group: `braid${j}`, kind: 'stroke', strokeWidth: sw, cap: p.cap }));
        }
      }
    }
    return nodes;
  },
};
