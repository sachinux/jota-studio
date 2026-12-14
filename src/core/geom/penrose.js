// Penrose P3 tiling by subdivision of Robinson triangles (exact: only affine combinations by 1/phi).
//
// Both kinds have apex A and base BC, with legs AB = AC = L.
// Colour 0 is the acute triangle (apex 36 degrees, base L/phi): two glued along BC form the thin rhomb (36/144).
// Colour 1 is the obtuse triangle (apex 108 degrees, base L*phi): two glued along BC form the thick rhomb (72/108).
// All rhomb edges have the same length: L / phi^depth after `depth` subdivisions of a wheel of radius R.

export const PHI = (1 + Math.sqrt(5)) / 2;

const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

function subdivide(tris) {
  const out = [];
  for (const [col, A, B, C] of tris) {
    if (col === 0) {
      const P = lerp(A, B, 1 / PHI);
      out.push([0, C, P, B], [1, P, C, A]);
    } else {
      const Q = lerp(B, A, 1 / PHI), R = lerp(B, C, 1 / PHI);
      out.push([1, R, C, A], [1, Q, R, B], [0, R, Q, A]);
    }
  }
  return out;
}

/**
 * Wheel of ten acute triangles around (cx, cy) with circumradius R, rotated by `rot`, subdivided `depth`
 * times. Triangles whose bounding box misses the rectangle (expanded by 3 legs) are dropped at every
 * level, which is safe because subdivision never leaves the parent triangle.
 */
export function penroseTriangles({ cx, cy, R, rot = 0, depth, rect }) {
  let tris = [];
  for (let i = 0; i < 10; i++) {
    let B = [cx + R * Math.cos(rot + ((2 * i - 1) * Math.PI) / 10), cy + R * Math.sin(rot + ((2 * i - 1) * Math.PI) / 10)];
    let C = [cx + R * Math.cos(rot + ((2 * i + 1) * Math.PI) / 10), cy + R * Math.sin(rot + ((2 * i + 1) * Math.PI) / 10)];
    if (i % 2 === 0) [B, C] = [C, B];
    tris.push([0, [cx, cy], B, C]);
  }
  const keep = (list, leg) => {
    const m = 3 * leg;
    return list.filter(([, A, B, C]) => {
      const x0 = Math.min(A[0], B[0], C[0]), x1 = Math.max(A[0], B[0], C[0]);
      const y0 = Math.min(A[1], B[1], C[1]), y1 = Math.max(A[1], B[1], C[1]);
      return x1 >= rect[0] - m && x0 <= rect[2] + m && y1 >= rect[1] - m && y0 <= rect[3] + m;
    });
  };
  let leg = R;
  tris = keep(tris, leg);
  for (let d = 0; d < depth; d++) { tris = subdivide(tris); leg /= PHI; tris = keep(tris, leg); }
  return { tris, leg };
}

const keyOf = (col, P, Q, scale) => `${col}:${Math.round(((P[0] + Q[0]) / 2) * scale)}:${Math.round(((P[1] + Q[1]) / 2) * scale)}`;

/**
 * Pair triangles into rhombs along their shared base. Returns { rhombs: [{ thick, pts }], singles: tris }.
 * Unpaired triangles occur only at the rim of the wheel and are returned untouched.
 */
export function pairRhombs(tris, leg) {
  const scale = 1e3 / leg;
  const pending = new Map();
  const rhombs = [];
  for (const t of tris) {
    const [col, A, B, C] = t;
    const k = keyOf(col, B, C, scale);
    const other = pending.get(k);
    if (!other) { pending.set(k, t); continue; }
    pending.delete(k);
    rhombs.push({ thick: col === 1, pts: [A, B, other[1], C] }); // base from this triangle, second apex from its partner
  }
  return { rhombs, singles: [...pending.values()] };
}
