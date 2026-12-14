// Segmented rings. Concentric rings broken into arcs. The number of segments on each ring follows the
// ring radius (segScale = 1 keeps every segment about the same length; 0 gives every ring the same count),
// each segment fills a share of its slot (duty), and successive rings can be shifted by a fraction of a slot.
// Stroke mode draws exact arcs with the chosen caps; fill mode draws annular sectors of a set thickness.
import { path } from '../../../core/scene.js';
import { PathBuilder } from '../../../core/geom/path.js';
import { radii, polar } from '../../../core/geom/radial.js';
import { num, int } from '../../style-kit.js';
import { TAU } from '../common.js';
import { radialFrame, CENTRE_USES } from './frame.js';

export default {
  id: 'segmented-rings', label: 'Segmented rings',
  defaults: { rings: 8, innerR: 8, outerR: 46, strokeWidth: 2.2, render: 'stroke', cap: 'butt' },
  uses: [...CENTRE_USES, 'rings', 'spacingCurve', 'strokeWidth', 'cap', 'render'],
  params: [
    int('segCount', 'Segments on outer ring', 48, 1, 180, { group: 'Segments', remix: { min: 16, max: 90 } }),
    num('segScale', 'Count follows radius', 1, 0, 1.5, 0.01, { group: 'Segments', remix: { min: 0, max: 1.2 } }),
    num('segDuty', 'Segment share of slot', 0.65, 0.05, 1, 0.01, { group: 'Segments', remix: { min: 0.3, max: 0.95 } }),
    num('segShift', 'Shift per ring (slots)', 0.5, -1, 1, 0.01, { group: 'Segments', remix: { min: -0.5, max: 0.5 } }),
    num('segBand', 'Band thickness (of ring pitch)', 0.7, 0.05, 1, 0.01, { group: 'Segments', remix: { min: 0.3, max: 1 }, visibleWhen: { render: 'fill' } }),
  ],
  estimate: (p) => p.rings * p.segCount + 1,
  generate({ p, S, W, H }) {
    const { cx, cy, r0, r1, rot } = radialFrame(p, S, W, H);
    const rs = radii(p.rings, r0 + (p.render === 'fill' ? 0 : 0), r1, p.spacingCurve);
    const rmax = rs[rs.length - 1] || 1;
    const sw = (S * p.strokeWidth) / 100;
    const nodes = [];
    let seq = 0;
    rs.forEach((r, k) => {
      const n = Math.max(1, Math.min(p.segCount, Math.round(p.segCount * Math.pow(Math.max(r, 1e-9) / rmax, p.segScale))));
      const slot = TAU / n, len = slot * p.segDuty;
      const base = rot + k * p.segShift * slot;
      const gapIn = k > 0 ? r - rs[k - 1] : Infinity, gapOut = k < rs.length - 1 ? rs[k + 1] - r : Infinity;
      const pitch = Math.min(gapIn, gapOut, r1 - r0 || Infinity);
      const T = Number.isFinite(pitch) ? pitch * p.segBand : Math.max(r, 1e-6) * 0.2;
      for (let i = 0; i < n; i++) {
        const a0 = base + i * slot + (slot - len) / 2, a1 = a0 + len;
        const id = `seg:${k}:${i}`;
        if (p.render === 'stroke') {
          nodes.push(path(new PathBuilder().moveTo(...polar(cx, cy, r, a0)).arc(cx, cy, r, a0, a1), { id, key: id, seq: seq++, group: `ring${k}`, kind: 'stroke', strokeWidth: sw, cap: p.cap }));
        } else {
          const ro = r + T / 2, ri = Math.max(r - T / 2, 0);
          const pb = new PathBuilder().moveTo(...polar(cx, cy, ro, a0)).arc(cx, cy, ro, a0, a1).lineTo(...polar(cx, cy, ri, a1));
          if (ri > 1e-9) pb.arc(cx, cy, ri, a1, a0);
          nodes.push(path(pb.close(), { id, key: id, seq: seq++, group: `ring${k}` }));
        }
      }
    });
    return nodes;
  },
};
