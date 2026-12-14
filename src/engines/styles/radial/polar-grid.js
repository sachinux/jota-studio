// Polar grid. Graticule of rings and spokes, optionally over a sector. Ring spacing is one of four exact
// rules: linear in radius, equal area per annulus, logarithmic, or "square" - geometric radii whose ratio
// makes every cell as tall as it is wide at its mid-radius (cell height / width -> 1 as spokes get dense).
import { circle, line, path } from '../../../core/scene.js';
import { PathBuilder } from '../../../core/geom/path.js';
import { polar } from '../../../core/geom/radial.js';
import { num, int, angle, choice } from '../../style-kit.js';
import { TAU, DEG } from '../common.js';
import { radialFrame, CENTRE_USES } from './frame.js';

export function gridRadii(p, r0, r1, spanRad) {
  const n = p.rings;
  const r0e = Math.max(r0, r1 * 0.02);
  const geo = (m) => Array.from({ length: m }, (_, k) => (m === 1 ? r1 : r0e * Math.pow(r1 / r0e, k / (m - 1))));
  switch (p.polarSpacing) {
    case 'area': return Array.from({ length: n }, (_, k) => (n === 1 ? r1 : Math.sqrt(r0 * r0 + (r1 * r1 - r0 * r0) * (k / (n - 1)))));
    case 'log': return geo(n);
    case 'square': {
      const dTheta = spanRad / Math.max(1, p.count);
      const m = Math.min(120, Math.max(2, Math.ceil(Math.log(r1 / r0e) / Math.log(1 + dTheta)) + 1));
      return geo(m);
    }
    default: return Array.from({ length: n }, (_, k) => (n === 1 ? r1 : r0 + ((r1 - r0) * k) / (n - 1)));
  }
}

export default {
  id: 'polar-grid', label: 'Polar grid',
  defaults: { count: 24, rings: 8, innerR: 4, outerR: 46, strokeWidth: 0.25 },
  uses: [...CENTRE_USES, 'count', 'rings', 'strokeWidth', 'cap'],
  params: [
    choice('polarSpacing', 'Ring spacing', 'linear', [['linear', 'Linear'], ['area', 'Equal area'], ['log', 'Logarithmic'], ['square', 'Square cells']], { group: 'Grid' }),
    angle('polarSpan', 'Span', 360, 10, 360, 1, { group: 'Grid', remix: { min: 90, max: 360 } }),
    int('polarMinor', 'Minor spokes between spokes', 0, 0, 5, { group: 'Grid', remix: { min: 0, max: 3 } }),
    num('polarMinorWeight', 'Minor line weight', 0.5, 0.1, 1, 0.05, { group: 'Grid', visibleWhen: (v) => v.polarMinor > 0 }),
  ],
  estimate: (p) => Math.max(p.rings, 120) + p.count * (1 + p.polarMinor) + 1,
  generate({ p, S, W, H }) {
    const { cx, cy, r0, r1, rot } = radialFrame(p, S, W, H);
    const span = p.polarSpan * DEG, full = p.polarSpan >= 360 - 1e-9;
    const sw = (S * p.strokeWidth) / 100;
    const rs = gridRadii(p, r0, r1, span);
    const nodes = [];
    let seq = 0;
    rs.forEach((r, k) => {
      const o = { id: `ring:${k}`, seq: seq++, group: 'rings', kind: 'stroke', strokeWidth: sw, cap: p.cap };
      if (full) nodes.push(circle(cx, cy, r, o));
      else nodes.push(path(new PathBuilder().moveTo(...polar(cx, cy, r, rot)).arc(cx, cy, r, rot, rot + span), o));
    });
    const spokes = full ? p.count : p.count + 1;
    const pitch = full ? TAU / p.count : span / Math.max(1, p.count);
    for (let i = 0; i < spokes; i++) {
      const a = rot + i * pitch;
      const [x0, y0] = polar(cx, cy, r0, a), [x1, y1] = polar(cx, cy, r1, a);
      nodes.push(line(x0, y0, x1, y1, { id: `spoke:${i}`, seq: seq++, group: 'spokes', strokeWidth: sw, cap: p.cap }));
      if (i === spokes - 1 && !full) break;
      for (let m = 1; m <= p.polarMinor; m++) {
        const am = a + (pitch * m) / (p.polarMinor + 1);
        const [u0, v0] = polar(cx, cy, r0, am), [u1, v1] = polar(cx, cy, r1, am);
        nodes.push(line(u0, v0, u1, v1, { id: `minor:${i}:${m}`, seq: seq++, group: 'minor', strokeWidth: sw * p.polarMinorWeight, cap: p.cap }));
      }
    }
    return nodes;
  },
};
