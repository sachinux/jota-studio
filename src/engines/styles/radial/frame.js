// Radial frame shared by the Radial Geometry styles: centre, inner and outer radius, start angle.
import { DEG } from '../common.js';

export function radialFrame(p, S, W, H) {
  const r0 = (S * p.innerR) / 100;
  return { cx: (W * p.cx) / 100, cy: (H * p.cy) / 100, r0, r1: Math.max(r0 + 1e-6, (S * p.outerR) / 100), rot: p.rotation * DEG };
}
export const CENTRE_USES = ['cx', 'cy', 'innerR', 'outerR', 'rotation'];
