// Polygon helpers shared by tiling and cell styles. Pure, DOM-free.

/** Signed area (positive = counter-clockwise in a y-up frame, clockwise on screen). */
export function area(pts) {
  let a = 0;
  for (let i = 0, n = pts.length; i < n; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % n];
    a += x0 * y1 - x1 * y0;
  }
  return a / 2;
}

export function centroid(pts) {
  let cx = 0, cy = 0, a = 0;
  for (let i = 0, n = pts.length; i < n; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % n];
    const k = x0 * y1 - x1 * y0;
    a += k; cx += (x0 + x1) * k; cy += (y0 + y1) * k;
  }
  if (Math.abs(a) < 1e-12) {
    const n = pts.length;
    return [pts.reduce((s, p) => s + p[0], 0) / n, pts.reduce((s, p) => s + p[1], 0) / n];
  }
  return [cx / (3 * a), cy / (3 * a)];
}

/**
 * Clip a convex or concave polygon to the half-plane  a*x + b*y <= c  (Sutherland-Hodgman).
 * `lab[i]` labels the edge from pts[i] to pts[i+1]; edges created by the clip get `label`.
 * @returns {{ pts, lab }}  empty when nothing is left
 */
export function clipHalfPlane(pts, lab, a, b, c, label) {
  const n = pts.length;
  const outP = [], outL = [];
  const f = (p) => a * p[0] + b * p[1] - c;
  for (let i = 0; i < n; i++) {
    const P = pts[i], Q = pts[(i + 1) % n], L = lab[i];
    const fp = f(P), fq = f(Q);
    const inP = fp <= 0, inQ = fq <= 0;
    if (inP) { outP.push(P); outL.push(inQ ? L : L); }
    if (inP !== inQ) {
      const t = fp / (fp - fq);
      const X = [P[0] + (Q[0] - P[0]) * t, P[1] + (Q[1] - P[1]) * t];
      outP.push(X);
      outL.push(inP ? label : L); // leaving: the new edge runs along the clip line; entering: the rest of edge L
    }
  }
  return { pts: outP, lab: outL };
}

/** Uniform inward offset of a convex polygon by d (exact: every edge moves d along its inward normal). */
export function insetConvex(pts, d) {
  if (d <= 0) return pts;
  const sign = area(pts) >= 0 ? 1 : -1;
  let poly = pts, lab = pts.map(() => 0);
  for (let i = 0, n = pts.length; i < n; i++) {
    const P = pts[i], Q = pts[(i + 1) % n];
    const dx = Q[0] - P[0], dy = Q[1] - P[1], l = Math.hypot(dx, dy);
    if (l < 1e-12) continue;
    // outward normal for a polygon of orientation `sign`
    const nx = (sign * dy) / l, ny = (-sign * dx) / l;
    const r = clipHalfPlane(poly, lab, nx, ny, nx * P[0] + ny * P[1] - d, 0);
    poly = r.pts; lab = r.lab;
    if (poly.length < 3) return [];
  }
  return poly;
}

/** Scale a polygon about a point. */
export function scaleAbout(pts, cx, cy, k) {
  return pts.map(([x, y]) => [cx + (x - cx) * k, cy + (y - cy) * k]);
}

/** Does the polygon's bounding box intersect the rectangle? */
export function bboxHits(pts, x0, y0, x1, y1) {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const [x, y] of pts) { if (x < a) a = x; if (x > c) c = x; if (y < b) b = y; if (y > d) d = y; }
  return c >= x0 && a <= x1 && d >= y0 && b <= y1;
}

/** Ramer-Douglas-Peucker on an open polyline. */
export function simplify(pts, tol) {
  if (pts.length < 3) return pts.slice();
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [s, e] = stack.pop();
    const [ax, ay] = pts[s], [bx, by] = pts[e];
    const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
    let worst = 0, idx = -1;
    for (let i = s + 1; i < e; i++) {
      const [px, py] = pts[i];
      let d;
      if (L2 < 1e-18) d = Math.hypot(px - ax, py - ay);
      else { const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L2)); d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy)); }
      if (d > worst) { worst = d; idx = i; }
    }
    if (worst > tol && idx > 0) { keep[idx] = 1; stack.push([s, idx], [idx, e]); }
  }
  return pts.filter((_, i) => keep[i]);
}
