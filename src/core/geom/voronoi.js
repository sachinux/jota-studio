// Exact local Voronoi cells and their Delaunay dual for lattice-anchored point sets.
//
// Sites come from a function siteAt(i, j) that is a pure function of the lattice index (jittered
// lattice points). Each cell is built by clipping a bounding box with the bisector of every site in a
// (2*reach+1)^2 neighbourhood. With jitter bounded by one lattice cell, `reach = 3` is provably enough
// for the cell of any site in the drawn range, so the cells tile the plane exactly: no gaps, no overlaps.
//
// Cell edges are labelled with the neighbour that produced them. Two consecutive edge labels (a, b) of
// the cell of s meet at a Voronoi vertex equidistant from s, a and b: that is exactly the Delaunay
// triangle (s, a, b). Sites carry a tiny index-hashed perturbation so four-way vertices cannot occur.

import { clipHalfPlane } from './polygon.js';

export function neighbourOffsets(reach) {
  const out = [];
  for (let dj = -reach; dj <= reach; dj++) for (let di = -reach; di <= reach; di++) if (di || dj) out.push([di, dj]);
  return out.sort((a, b) => a[0] * a[0] + a[1] * a[1] - (b[0] * b[0] + b[1] * b[1]) || a[1] - b[1] || a[0] - b[0]);
}

/**
 * @param siteAt  (i, j) -> [x, y]
 * @param range   { i0, i1, j0, j1 } inclusive lattice indices whose cells are returned
 * @param bbox    [x0, y0, x1, y1] clipping box, large enough that cells of the range are never cut by it
 * @param gap     uniform gap between neighbouring cells (each bisector moves gap/2 toward its own site)
 */
export function voronoiCells({ siteAt, range, reach = 3, bbox, gap = 0 }) {
  const offs = neighbourOffsets(reach);
  const out = [];
  const [bx0, by0, bx1, by1] = bbox;
  for (let j = range.j0; j <= range.j1; j++) {
    for (let i = range.i0; i <= range.i1; i++) {
      const s = siteAt(i, j);
      let pts = [[bx0, by0], [bx1, by0], [bx1, by1], [bx0, by1]];
      let lab = [null, null, null, null];
      let maxR = Infinity;
      for (const [di, dj] of offs) {
        const t = siteAt(i + di, j + dj);
        const dx = t[0] - s[0], dy = t[1] - s[1], d = Math.hypot(dx, dy);
        if (d / 2 - gap / 2 >= maxR) continue;
        const ux = dx / d, uy = dy / d;
        const c = ((s[0] + t[0]) / 2) * ux + ((s[1] + t[1]) / 2) * uy - gap / 2;
        const r = clipHalfPlane(pts, lab, ux, uy, c, `${i + di},${j + dj}`);
        pts = r.pts; lab = r.lab;
        if (pts.length < 3) break;
        maxR = 0;
        for (const p of pts) { const q = Math.hypot(p[0] - s[0], p[1] - s[1]); if (q > maxR) maxR = q; }
      }
      if (pts.length >= 3) out.push({ i, j, site: s, pts, lab });
    }
  }
  return out;
}

/**
 * Delaunay triangles as [siteKeyA, siteKeyB, siteKeyC] (sorted, de-duplicated) from gap-free cells.
 * A cell touching the clipping box (a null label) contributes no triangle at that vertex.
 */
export function delaunayFromCells(cells) {
  const seen = new Set();
  const tris = [];
  for (const c of cells) {
    const self = `${c.i},${c.j}`;
    const n = c.lab.length;
    for (let k = 0; k < n; k++) {
      const a = c.lab[k], b = c.lab[(k + 1) % n];
      if (a === null || b === null || a === b) continue;
      const key = [self, a, b].sort().join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      tris.push(key.split('|'));
    }
  }
  return tris;
}
