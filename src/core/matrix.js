// 2D affine matrices as [a, b, c, d, e, f] (SVG convention).
// x' = a*x + c*y + e ; y' = b*x + d*y + f

const RAD = Math.PI / 180;

export const identity = () => [1, 0, 0, 1, 0, 0];

export function multiply(m, n) {
  // result = m * n  (apply n first, then m)
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

export const translate = (tx, ty) => [1, 0, 0, 1, tx, ty];
export const scale = (sx, sy = sx) => [sx, 0, 0, sy, 0, 0];

export function rotate(deg) {
  const c = Math.cos(deg * RAD), s = Math.sin(deg * RAD);
  return [c, s, -s, c, 0, 0];
}

export function rotateAbout(deg, cx, cy) {
  return multiply(translate(cx, cy), multiply(rotate(deg), translate(-cx, -cy)));
}

export function scaleAbout(s, cx, cy) {
  return multiply(translate(cx, cy), multiply(scale(s), translate(-cx, -cy)));
}

export function skew(axDeg, ayDeg = 0) {
  return [1, Math.tan(ayDeg * RAD), Math.tan(axDeg * RAD), 1, 0, 0];
}

/** Reflection across a line through (cx, cy) at angle `deg` from the x axis. */
export function reflectAbout(deg, cx = 0, cy = 0) {
  const c = Math.cos(2 * deg * RAD), s = Math.sin(2 * deg * RAD);
  const r = [c, s, s, -c, 0, 0];
  return multiply(translate(cx, cy), multiply(r, translate(-cx, -cy)));
}

export function apply(m, x, y) {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

export function determinant(m) {
  return m[0] * m[3] - m[1] * m[2];
}

export function invert(m) {
  const det = determinant(m);
  if (Math.abs(det) < 1e-15) throw new Error('Matrix is singular');
  const a = m[3] / det, b = -m[1] / det, c = -m[2] / det, d = m[0] / det;
  return [a, b, c, d, -(a * m[4] + c * m[5]), -(b * m[4] + d * m[5])];
}

export const isUniform = (m) =>
  Math.abs(m[0] * m[0] + m[1] * m[1] - (m[2] * m[2] + m[3] * m[3])) < 1e-9 &&
  Math.abs(m[0] * m[2] + m[1] * m[3]) < 1e-9;
