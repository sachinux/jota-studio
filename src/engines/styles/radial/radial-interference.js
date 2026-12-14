// Radial interference. Several point sources on a circle each emit concentric rings with the same spacing;
// where the families overlap they beat against each other and draw hyperbola-like moire fringes.
// Every ring is an exact circle. Rings run from the inner to the outer radius, counted from each source.
import { circle } from '../../../core/scene.js';
import { polar } from '../../../core/geom/radial.js';
import { num, int } from '../../style-kit.js';
import { TAU } from '../common.js';
import { radialFrame } from './frame.js';

export default {
  id: 'radial-interference', label: 'Radial interference',
  defaults: { innerR: 0, outerR: 40, strokeWidth: 0.2 },
  uses: ['cx', 'cy', 'innerR', 'outerR', 'rotation', 'strokeWidth'],
  params: [
    int('interSources', 'Sources', 3, 2, 8, { group: 'Sources', remix: { min: 2, max: 6 } }),
    num('interSpread', 'Source distance from centre', 14, 0, 60, 0.5, { unit: '%', group: 'Sources', remix: { min: 4, max: 30 } }),
    num('interPitch', 'Ring spacing', 2.2, 0.3, 20, 0.05, { unit: '%', group: 'Rings', remix: { min: 1, max: 4 } }),
    num('interPhase', 'Phase offset per source', 0, 0, 1, 0.01, { group: 'Rings', remix: { min: 0, max: 1 } }),
  ],
  estimate: (p, f) => p.interSources * (Math.ceil(((Math.min(f.w, f.h) * p.outerR) / 100) / ((Math.min(f.w, f.h) * p.interPitch) / 100)) + 1),
  generate({ p, S, W, H }) {
    const { cx, cy, r0, r1, rot } = radialFrame(p, S, W, H);
    const pitch = (S * p.interPitch) / 100, spread = (S * p.interSpread) / 100, sw = (S * p.strokeWidth) / 100;
    const nodes = [];
    let seq = 0;
    for (let j = 0; j < p.interSources; j++) {
      const [sx, sy] = polar(cx, cy, spread, rot + (TAU * j) / p.interSources);
      const shift = p.interPhase * pitch * j;
      const m0 = Math.max(1, Math.ceil((r0 - shift) / pitch)), m1 = Math.floor((r1 - shift) / pitch);
      for (let m = m0; m <= m1; m++) {
        const id = `src${j}:${m}`;
        nodes.push(circle(sx, sy, m * pitch + shift, { id, key: id, seq: seq++, group: `source${j}`, kind: 'stroke', strokeWidth: sw }));
      }
    }
    return nodes;
  },
};
