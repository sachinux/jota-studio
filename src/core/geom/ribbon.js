// Variable-width ribbons: a filled shape that follows a centre curve with a width that changes along it.
// Both flanks are fitted as G1 cubic Beziers. Half-width is capped at 0.85 x the tightest radius of
// curvature, so the flanks never loop or fold back through each other.

import { PathBuilder } from './path.js';
import { fitCurve, appendSegments, curvatureAt, adaptiveKnots, mergeKnots } from './curves.js';

/**
 * @param centre     t -> [x, y]
 * @param halfWidth  t -> half width (>= 0)
 * @param opts       { tol, step, maxLen, onLimit }
 */
export function variableRibbon(centre, t0, t1, halfWidth, { tol, step, maxLen, onLimit } = {}) {
  let len = 0;
  for (let i = 1, prev = centre(t0); i <= 100; i++) { const q = centre(t0 + ((t1 - t0) * i) / 100); len += Math.hypot(q[0] - prev[0], q[1] - prev[1]); prev = q; }
  const N = Math.min(6000, Math.max(400, Math.ceil(len / (step * 4))));
  let kmax = 0, wmax = 0;
  for (let i = 0; i <= N; i++) {
    const t = t0 + ((t1 - t0) * i) / N;
    kmax = Math.max(kmax, Math.abs(curvatureAt(centre, t, ((t1 - t0) / N) * 0.5)));
    wmax = Math.max(wmax, halfWidth(t));
  }
  const cap = kmax > 1e-9 ? 0.85 / kmax : Infinity;
  if (wmax > cap && onLimit) onLimit(`Ribbon width limited to ${(2 * cap).toFixed(2)} by the tightest curve radius`);
  const hw = (t) => Math.min(halfWidth(t), cap);
  const normal = (t) => {
    const e = (t1 - t0) * 1e-5;
    const a = centre(Math.max(t0, t - e)), b = centre(Math.min(t1, t + e));
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
    return [-dy / l, dx / l];
  };
  const side = (sign) => (t) => {
    const c = centre(t), n = normal(t), w = hw(t);
    return [c[0] + sign * n[0] * w, c[1] + sign * n[1] * w];
  };
  const L = side(1), R = side(-1);
  const kopts = { maxTurn: 0.25, maxLen, step };
  const knots = mergeKnots(adaptiveKnots(L, t0, t1, kopts), adaptiveKnots(R, t0, t1, kopts));
  const pb = new PathBuilder();
  appendSegments(pb, fitCurve(L, t0, t1, { tol, knots }));
  const back = (s) => R(t1 - s * (t1 - t0));
  const backKnots = knots.map((t) => (t1 - t) / (t1 - t0)).reverse();
  const segs = fitCurve(back, 0, 1, { tol, knots: backKnots });
  pb.lineTo(segs[0][0][0], segs[0][0][1]);
  for (const [, c1, c2, p3] of segs) pb.cubicTo(c1[0], c1[1], c2[0], c2[1], p3[0], p3[1]);
  return pb.close();
}

/** Open stroke path along a centre curve (G1 cubic fit). */
export function strokeCurve(centre, t0, t1, { tol, step, maxLen, dfn, maxTurn = 0.5 } = {}) {
  const knots = adaptiveKnots(centre, t0, t1, { maxTurn, maxLen, step });
  return appendSegments(new PathBuilder(), fitCurve(centre, t0, t1, { tol, dfn, knots }));
}
