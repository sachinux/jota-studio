// Progressive radial scaling. Rings of motifs at geometric (or linear) radii. Motif size follows the ring
// radius as size = base * (r / r_outer)^gain: gain 1 is exact self-similarity (every ring a scaled copy),
// 0 keeps motifs equal, above 1 shrinks them faster toward the hub. Motifs per ring can follow the radius
// so spacing along each ring stays even, and each ring can be twisted relative to the last.
import { circle, polygon } from '../../../core/scene.js';
import { radii, motifPoints, polar } from '../../../core/geom/radial.js';
import { num, choice } from '../../style-kit.js';
import { TAU, DEG } from '../common.js';
import { radialFrame, CENTRE_USES } from './frame.js';

export default {
  id: 'progressive-scaling', label: 'Progressive radial scaling',
  defaults: { count: 32, rings: 9, innerR: 5, outerR: 46, motifSize: 7, motif: 'diamond', orient: 'radial' },
  uses: [...CENTRE_USES, 'count', 'rings', 'motif', 'motifSize', 'orient'],
  params: [
    choice('scaleRadii', 'Ring spacing', 'geometric', [['geometric', 'Geometric'], ['linear', 'Linear']], { group: 'Scaling' }),
    num('scaleGain', 'Size growth with radius', 1, -1, 3, 0.05, { group: 'Scaling', remix: { min: 0, max: 2 } }),
    choice('scaleCount', 'Motifs per ring', 'proportional', [['proportional', 'Follow radius'], ['constant', 'Constant']], { group: 'Scaling' }),
    num('scaleTwist', 'Twist per ring', 8, -90, 90, 0.5, { unit: '°', group: 'Scaling', remix: { min: -30, max: 30 } }),
  ],
  estimate: (p) => p.count * p.rings + 1,
  generate({ p, S, W, H }) {
    const { cx, cy, r0, r1, rot } = radialFrame(p, S, W, H);
    const r0e = Math.max(r0, r1 * 0.04);
    const rs = p.scaleRadii === 'geometric'
      ? Array.from({ length: p.rings }, (_, k) => (p.rings === 1 ? r1 : r0e * Math.pow(r1 / r0e, k / (p.rings - 1))))
      : radii(p.rings, r0, r1, 1);
    const rmax = rs[rs.length - 1] || 1;
    const base = (S * p.motifSize) / 100;
    const nodes = [];
    let seq = 0;
    rs.forEach((r, k) => {
      const ratio = Math.max(r / rmax, 0.02);
      const size = Math.min(base * Math.pow(ratio, p.scaleGain), 2 * S);
      const n = p.scaleCount === 'constant' ? p.count : Math.max(Math.min(3, p.count), Math.min(p.count, Math.round(p.count * ratio)));
      const twist = k * p.scaleTwist * DEG;
      for (let i = 0; i < n; i++) {
        const a = rot + twist + (TAU * i) / n;
        const [x, y] = polar(cx, cy, r, a);
        const o = { id: `m:${k}:${i}`, key: `m:${k}:${i}`, seq: seq++, group: `ring${k}` };
        const shape = motifPoints(p.motif, size);
        if (!shape) { nodes.push(circle(x, y, size / 2, o)); continue; }
        const ang = p.orient === 'radial' ? a + Math.PI / 2 : 0, c = Math.cos(ang), s = Math.sin(ang);
        nodes.push(polygon(shape.map(([u, v]) => [x + u * c - v * s, y + u * s + v * c]), o));
      }
    });
    return nodes;
  },
};
