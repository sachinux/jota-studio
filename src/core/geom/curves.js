// Smooth curve construction shared by Engines 02, 05 and 07.
//
// fitCurve builds cubic Beziers by Hermite fitting: end points come from the function, end
// tangents from its analytic derivative (or a central difference if none is given). A span is
// subdivided until the Bezier matches the true curve at 3 interior points within `tol`.
// Joins share position AND tangent, so the result is G1 continuous by construction.

function centralDiff(fn, t, h) {
  const a = fn(t - h), b = fn(t + h);
  return [(b[0] - a[0]) / (2 * h), (b[1] - a[1]) / (2 * h)];
}

function hermiteSegment(P0, T0, P1, T1, dt) {
  return [P0, [P0[0] + (T0[0] * dt) / 3, P0[1] + (T0[1] * dt) / 3], [P1[0] - (T1[0] * dt) / 3, P1[1] - (T1[1] * dt) / 3], P1];
}

function bez(seg, u) {
  const v = 1 - u;
  const [p0, p1, p2, p3] = seg;
  return [
    v * v * v * p0[0] + 3 * v * v * u * p1[0] + 3 * v * u * u * p2[0] + u * u * u * p3[0],
    v * v * v * p0[1] + 3 * v * v * u * p1[1] + 3 * v * u * u * p2[1] + u * u * u * p3[1],
  ];
}

/**
 * @param fn   t -> [x, y]
 * @param opts { tol, dfn?, minSegments?, maxDepth? }
 * @returns    array of [P0, C1, C2, P3] segments, in order, contiguous
 */
export function fitCurve(fn, t0, t1, opts) {
  const { tol, dfn, minSegments = 8, maxDepth = 12, knots = null } = opts;
  const h = Math.abs(t1 - t0) * 1e-6 || 1e-9;
  const d = dfn || ((t) => centralDiff(fn, t, h));
  const out = [];

  function span(a, b, P0, T0, depth) {
    const P1 = fn(b), T1 = d(b), dt = b - a;
    const seg = hermiteSegment(P0, T0, P1, T1, dt);
    if (depth < maxDepth) {
      let worst = 0;
      for (const u of [0.25, 0.5, 0.75]) {
        const c = fn(a + dt * u), q = bez(seg, u);
        const e = Math.hypot(c[0] - q[0], c[1] - q[1]);
        if (e > worst) worst = e;
      }
      if (worst > tol) {
        const m = (a + b) / 2;
        const Pm = fn(m), Tm = d(m);
        span(a, m, P0, T0, depth + 1);
        span(m, b, Pm, Tm, depth + 1);
        return;
      }
    }
    out.push(seg);
  }

  const ks = knots && knots.length >= 2
    ? knots
    : Array.from({ length: Math.max(1, Math.floor(minSegments)) + 1 }, (_, i) => t0 + ((t1 - t0) * i) / Math.max(1, Math.floor(minSegments)));
  let P0 = fn(ks[0]), T0 = d(ks[0]);
  for (let i = 1; i < ks.length; i++) {
    span(ks[i - 1], ks[i], P0, T0, 0);
    P0 = fn(ks[i]);
    T0 = d(ks[i]);
  }
  return out;
}

/** Append fitted segments to a PathBuilder (starting with moveTo if the pen is not down). */
export function appendSegments(pb, segs, { joinFirst = false } = {}) {
  if (!segs.length) return pb;
  const s0 = segs[0][0];
  if (!pb.cur) pb.moveTo(s0[0], s0[1]);
  else if (joinFirst) pb.lineTo(s0[0], s0[1]);
  for (const [, c1, c2, p] of segs) pb.cubicTo(c1[0], c1[1], c2[0], c2[1], p[0], p[1]);
  return pb;
}

/** Maximum distance between fitted segments and the true curve, probed at `probes` points per span. */
export function maxCurveError(fn, t0, t1, segs, probes = 16) {
  let worst = 0;
  const n = segs.length;
  // Fitted segments subdivide [t0,t1] non-uniformly, so match by nearest point instead of by t.
  const samples = [];
  for (let i = 0; i <= probes * n; i++) samples.push(fn(t0 + ((t1 - t0) * i) / (probes * n)));
  for (const s of segs) {
    for (let k = 0; k <= probes; k++) {
      const q = bez(s, k / probes);
      let best = Infinity;
      for (let j = 0; j < samples.length - 1; j++) {
        const a = samples[j], b = samples[j + 1];
        const dx = b[0] - a[0], dy = b[1] - a[1];
        const L2 = dx * dx + dy * dy || 1e-18;
        let u = ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / L2;
        u = Math.max(0, Math.min(1, u));
        const e = Math.hypot(q[0] - (a[0] + u * dx), q[1] - (a[1] + u * dy));
        if (e < best) best = e;
      }
      if (best > worst) worst = best;
    }
  }
  return worst;
}

/** Signed curvature of a plane curve at t (numeric). */
export function curvatureAt(fn, t, h = 1e-4) {
  const p0 = fn(t - h), p1 = fn(t), p2 = fn(t + h);
  const d1x = (p2[0] - p0[0]) / (2 * h), d1y = (p2[1] - p0[1]) / (2 * h);
  const d2x = (p2[0] - 2 * p1[0] + p0[0]) / (h * h), d2y = (p2[1] - 2 * p1[1] + p0[1]) / (h * h);
  const sp = Math.hypot(d1x, d1y);
  return sp < 1e-12 ? 0 : (d1x * d2y - d1y * d2x) / (sp * sp * sp);
}

/**
 * Knots that equidistribute TURNING ANGLE and arc length, so no span can hide a tight turn from the
 * fit's point probes. Each span turns at most `maxTurn` radians and is at most `maxLen` long.
 * `step` is the sampling resolution along the curve (in curve units).
 */
export function adaptiveKnots(fn, t0, t1, { maxTurn = 0.4, maxLen = Infinity, step = 0.25 } = {}) {
  // rough length first, to size the sampling
  let prev = fn(t0), len = 0;
  for (let i = 1; i <= 200; i++) { const q = fn(t0 + ((t1 - t0) * i) / 200); len += Math.hypot(q[0] - prev[0], q[1] - prev[1]); prev = q; }
  const N = Math.min(60000, Math.max(400, Math.ceil(len / step)));
  const ts = new Float64Array(N + 1), cost = new Float64Array(N + 1);
  let p0 = fn(t0), p1 = fn(t0 + (t1 - t0) / N);
  let ang = Math.atan2(p1[1] - p0[1], p1[0] - p0[0]);
  ts[0] = t0;
  for (let i = 1; i <= N; i++) {
    const t = t0 + ((t1 - t0) * i) / N;
    ts[i] = t;
    const q = i < N ? fn(t0 + ((t1 - t0) * (i + 1)) / N) : p1;
    const pc = i < N ? p1 : fn(t);
    const a = i < N ? Math.atan2(q[1] - pc[1], q[0] - pc[0]) : ang;
    let da = a - ang;
    while (da > Math.PI) da -= 2 * Math.PI;
    while (da < -Math.PI) da += 2 * Math.PI;
    const seg = Math.hypot(pc[0] - p0[0], pc[1] - p0[1]);
    cost[i] = cost[i - 1] + Math.abs(da) / maxTurn + seg / maxLen;
    ang = a; p0 = pc; p1 = q;
  }
  const total = cost[N];
  const n = Math.max(1, Math.ceil(total));
  const knots = [t0];
  let j = 0;
  for (let k = 1; k < n; k++) {
    const target = (total * k) / n;
    while (j < N && cost[j] < target) j++;
    const t = ts[j];
    if (t > knots[knots.length - 1] + 1e-12 && t < t1) knots.push(t);
  }
  knots.push(t1);
  return knots;
}

/** Union of two ascending knot lists. */
export function mergeKnots(a, b) {
  return [...new Set([...a, ...b])].sort((x, y) => x - y);
}
