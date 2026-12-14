// Eccentric rings. Circles whose centres do not coincide. "Tangent" puts every centre on one line so that
// all circles touch the outermost circle at one point (a parabolic pencil, exact). "Drift" slides the centres
// along a direction by a chosen total with an easing exponent. Filled bands need strict nesting, so the
// drift is scaled down when two neighbouring circles would otherwise cross.
import { circle, path } from '../../../core/scene.js';
import { PathBuilder } from '../../../core/geom/path.js';
import { radii } from '../../../core/geom/radial.js';
import { num, angle, choice } from '../../style-kit.js';
import { DEG, TAU } from '../common.js';
import { radialFrame } from './frame.js';

const disc = (pb, cx, cy, r, dir = 1) => pb.moveTo(cx + r, cy).arc(cx, cy, r, 0, dir * TAU).close();

export default {
  id: 'eccentric-rings', label: 'Eccentric rings',
  defaults: { count: 18, innerR: 3, outerR: 46, strokeWidth: 0.35, render: 'stroke' },
  uses: ['cx', 'cy', 'innerR', 'outerR', 'count', 'spacingCurve', 'render', 'strokeWidth'],
  params: [
    choice('eccMode', 'Offset rule', 'tangent', [['tangent', 'Tangent at one point'], ['drift', 'Linear drift']], { group: 'Offset' }),
    angle('eccAngle', 'Direction', -45, -180, 180, 0.5, { group: 'Offset', remix: { min: -180, max: 180 } }),
    num('eccShift', 'Total drift', 20, -100, 100, 0.5, { unit: '%', group: 'Offset', remix: { min: -30, max: 30 }, visibleWhen: { eccMode: 'drift' } }),
    num('eccEase', 'Drift progression', 1, 0.2, 4, 0.05, { group: 'Offset', remix: { min: 0.6, max: 2 }, visibleWhen: { eccMode: 'drift' } }),
  ],
  estimate: (p) => p.count + 1,
  generate({ p, S, W, H }) {
    const { cx, cy, r0, r1 } = radialFrame(p, S, W, H);
    const n = p.count, rs = radii(n, Math.max(r0, 1e-6), r1, p.spacingCurve);
    const d = p.eccAngle * DEG, ux = Math.cos(d), uy = Math.sin(d);
    let off;
    const warnings = [];
    if (p.eccMode === 'tangent') off = rs.map((r) => r1 - r);
    else {
      const total = (S * p.eccShift) / 100;
      const raw = rs.map((_, k) => (n === 1 ? 0 : Math.pow(k / (n - 1), p.eccEase)));
      let scale = 1;
      if (p.render === 'fill') for (let k = 1; k < n; k++) {
        const dd = Math.abs(raw[k] - raw[k - 1]) * Math.abs(total), room = rs[k] - rs[k - 1];
        if (dd > room && dd > 0) scale = Math.min(scale, room / dd);
      }
      if (scale < 1) warnings.push('Drift reduced so filled bands stay nested');
      off = raw.map((t) => t * total * scale);
    }
    const nodes = [];
    rs.forEach((r, k) => {
      const x = cx + off[k] * ux, y = cy + off[k] * uy;
      const id = `ecc:${k}`;
      if (p.render === 'stroke') nodes.push(circle(x, y, r, { id, seq: k, group: `ring${k}`, kind: 'stroke', strokeWidth: (S * p.strokeWidth) / 100 }));
      else {
        const pb = disc(new PathBuilder(), x, y, r);
        if (k > 0) disc(pb, cx + off[k - 1] * ux, cy + off[k - 1] * uy, rs[k - 1], -1);
        nodes.push(path(pb, { id, seq: k, group: `ring${k}`, fillRule: 'evenodd' }));
      }
    });
    return { nodes, warnings };
  },
};
