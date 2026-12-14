// Radial helpers shared by the Radial Geometry styles.

/** n radii from r0 to r1; gamma > 1 bunches them towards r0, gamma < 1 towards r1. */
export function radii(n, r0, r1, gamma) {
  if (n === 1) return [(r0 + r1) / 2];
  return Array.from({ length: n }, (_, k) => r0 + (r1 - r0) * Math.pow(k / (n - 1), gamma));
}

/** Outline of a motif (centred, size = nominal width), or null for the circle. */
export function motifPoints(kind, size) {
  const s = size / 2;
  switch (kind) {
    case 'square': return [[-s, -s], [s, -s], [s, s], [-s, s]];
    case 'triangle': return [[0, -s * 1.15], [s, s * 0.85], [-s, s * 0.85]];
    case 'diamond': return [[0, -s * 1.3], [s, 0], [0, s * 1.3], [-s, 0]];
    case 'bar': return [[-s * 0.35, -s * 1.6], [s * 0.35, -s * 1.6], [s * 0.35, s * 1.6], [-s * 0.35, s * 1.6]];
    default: return null;
  }
}

/** Point on a circle. Angles in radians, y axis down. */
export const polar = (cx, cy, r, a) => [cx + r * Math.cos(a), cy + r * Math.sin(a)];
