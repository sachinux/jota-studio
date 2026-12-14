// SVG elliptical arc (endpoint form) to cubic Beziers. Used where an arc must be bent or measured as a
// curve (non-uniform transforms, displacement). Each cubic spans at most 90 degrees.

export function arcToCubics(x0, y0, rx, ry, rotDeg, large, sweep, x1, y1) {
  if ((x0 === x1 && y0 === y1) || rx === 0 || ry === 0) return [[x0, y0, x1, y1, x1, y1]];
  rx = Math.abs(rx); ry = Math.abs(ry);
  const phi = (rotDeg * Math.PI) / 180, c = Math.cos(phi), s = Math.sin(phi);
  const dx = (x0 - x1) / 2, dy = (y0 - y1) / 2;
  const xp = c * dx + s * dy, yp = -s * dx + c * dy;
  const lam = (xp * xp) / (rx * rx) + (yp * yp) / (ry * ry);
  if (lam > 1) { const k = Math.sqrt(lam); rx *= k; ry *= k; }
  const num = rx * rx * ry * ry - rx * rx * yp * yp - ry * ry * xp * xp;
  const den = rx * rx * yp * yp + ry * ry * xp * xp;
  const co = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, num / den));
  const cxp = (co * rx * yp) / ry, cyp = (-co * ry * xp) / rx;
  const cx = c * cxp - s * cyp + (x0 + x1) / 2, cy = s * cxp + c * cyp + (y0 + y1) / 2;
  const ang = (ux, uy, vx, vy) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const th1 = ang(1, 0, (xp - cxp) / rx, (yp - cyp) / ry);
  let dth = ang((xp - cxp) / rx, (yp - cyp) / ry, (-xp - cxp) / rx, (-yp - cyp) / ry);
  if (!sweep && dth > 0) dth -= 2 * Math.PI;
  else if (sweep && dth < 0) dth += 2 * Math.PI;
  const n = Math.max(1, Math.ceil(Math.abs(dth) / (Math.PI / 2) - 1e-9));
  const step = dth / n, k = (4 / 3) * Math.tan(step / 4);
  const out = [];
  const P = (a) => [cx + rx * Math.cos(a) * c - ry * Math.sin(a) * s, cy + rx * Math.cos(a) * s + ry * Math.sin(a) * c];
  const D = (a) => [-rx * Math.sin(a) * c - ry * Math.cos(a) * s, -rx * Math.sin(a) * s + ry * Math.cos(a) * c];
  for (let i = 0; i < n; i++) {
    const a0 = th1 + i * step, a1 = a0 + step;
    const p0 = P(a0), p1 = P(a1), d0 = D(a0), d1 = D(a1);
    out.push([p0[0] + k * d0[0], p0[1] + k * d0[1], p1[0] - k * d1[0], p1[1] - k * d1[1], i === n - 1 ? x1 : p1[0], i === n - 1 ? y1 : p1[1]]);
  }
  return out;
}

/** de Casteljau: the cubic from t = 0..1 split into n equal-parameter cubics. */
export function subdivideCubic(p0, p1, p2, p3, n) {
  const out = [];
  let a = p0, b = p1, c = p2, d = p3;
  for (let i = 0; i < n; i++) {
    const t = 1 / (n - i);
    const ab = lerp(a, b, t), bc = lerp(b, c, t), cd = lerp(c, d, t);
    const abc = lerp(ab, bc, t), bcd = lerp(bc, cd, t), m = lerp(abc, bcd, t);
    out.push([ab, abc, m]);          // first piece: a -> m with controls ab, abc
    a = m; b = bcd; c = cd;
  }
  return out;
}
const lerp = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
