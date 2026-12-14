// Radial fan. Overlapping straight-sided blades hinged at the centre, stacked like the leaves of a folding
// fan. Each blade has an angular width at the hub and a different one at the rim (taper), and its axis can
// lean (skew) so the fan reads as a pinwheel. Blades overlap by design; the stacking order is a parameter.
import { path } from '../../../core/scene.js';
import { PathBuilder } from '../../../core/geom/path.js';
import { polar } from '../../../core/geom/radial.js';
import { num, angle, choice } from '../../style-kit.js';
import { TAU, DEG } from '../common.js';
import { radialFrame, CENTRE_USES } from './frame.js';

export default {
  id: 'radial-fan', label: 'Radial fan',
  defaults: { count: 24, innerR: 6, outerR: 46 },
  uses: [...CENTRE_USES, 'count'],
  params: [
    angle('fanSpan', 'Span', 360, 20, 360, 1, { group: 'Fan', remix: { min: 120, max: 360 } }),
    num('fanOverlap', 'Blade width (x pitch)', 2.2, 0.3, 6, 0.05, { group: 'Fan', remix: { min: 1, max: 3.5 } }),
    num('fanTaper', 'Rim width / hub width', 0.6, 0.05, 2, 0.01, { group: 'Fan', remix: { min: 0.3, max: 1.2 } }),
    angle('fanSkew', 'Skew', 12, -90, 90, 0.5, { group: 'Fan', remix: { min: -30, max: 30 } }),
    choice('fanEnd', 'Blade end', 'arc', [['arc', 'Arc'], ['point', 'Point'], ['flat', 'Flat']], { group: 'Fan' }),
    choice('fanStack', 'Stacking', 'forward', [['forward', 'Clockwise on top'], ['reverse', 'Anticlockwise on top'], ['alternate', 'Alternate']], { group: 'Fan' }),
  ],
  estimate: (p) => p.count + 1,
  generate({ p, S, W, H }) {
    const { cx, cy, r0, r1, rot } = radialFrame(p, S, W, H);
    const span = p.fanSpan * DEG, full = p.fanSpan >= 360 - 1e-9;
    const pitch = full ? TAU / p.count : span / Math.max(1, p.count - 1);
    const w0 = Math.min(pitch * p.fanOverlap, 170 * DEG), w1 = Math.min(w0 * p.fanTaper, 170 * DEG), skew = p.fanSkew * DEG;
    const blade = (i) => {
      const a = rot + i * pitch, b = a + skew;
      const pb = new PathBuilder();
      const hub = r0 > 1e-6;
      pb.moveTo(...polar(cx, cy, r0, a - w0 / 2));
      pb.lineTo(...polar(cx, cy, r1, b - w1 / 2));
      if (p.fanEnd === 'arc') pb.arc(cx, cy, r1, b - w1 / 2, b + w1 / 2);
      else if (p.fanEnd === 'point') pb.lineTo(...polar(cx, cy, r1 * 1.0, b)).lineTo(...polar(cx, cy, r1, b + w1 / 2));
      else pb.lineTo(...polar(cx, cy, r1, b + w1 / 2));
      pb.lineTo(...polar(cx, cy, r0, a + w0 / 2));
      if (hub) pb.arc(cx, cy, r0, a + w0 / 2, a - w0 / 2);
      return pb.close();
    };
    const order = Array.from({ length: p.count }, (_, i) => i);
    if (p.fanStack === 'reverse') order.reverse();
    else if (p.fanStack === 'alternate') order.sort((x, y) => (x % 2) - (y % 2) || x - y);
    return order.map((i, seq) => path(blade(i), { id: `fan:${i}`, key: `fan:${i}`, seq, group: `blade${i % 2}` }));
  },
};
