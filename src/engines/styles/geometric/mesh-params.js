// Parameters and site generator shared by Voronoi and Delaunay.
import { hash01 } from '../../../core/rng.js';
import { num, choice } from '../../style-kit.js';
import { SQ3, mod } from '../common.js';

export const MESH_PARAMS = [
  num('cellJitter', 'Irregularity', 0.85, 0, 1, 0.01, { group: 'Style', remix: { min: 0.2, max: 1 } }),
  choice('cellLattice', 'Base lattice', 'square', [['square', 'Square'], ['triangular', 'Triangular']], { group: 'Style' }),
  num('cellGap', 'Gap', 0.4, 0, 6, 0.05, { unit: '%', group: 'Style', remix: { min: 0, max: 1.5 } }),
];

/** Jittered lattice sites, anchored at the artboard centre. Index (0,0) is the site nearest the centre. */
export function meshSites(p, W, H) {
  const c = W / p.cols;
  const dy = p.cellLattice === 'triangular' ? (c * SQ3) / 2 : c;
  const eps = 2e-3 * c; // breaks four-way vertices so the Delaunay dual is always a proper triangulation
  const siteAt = (i, j) => {
    const sh = p.cellLattice === 'triangular' ? 0.5 * mod(j, 2) : 0;
    const jx = (hash01(p.seed, 'mesh', 'x', i, j) - 0.5) * p.cellJitter * c * 0.98;
    const jy = (hash01(p.seed, 'mesh', 'y', i, j) - 0.5) * p.cellJitter * dy * 0.98;
    const ex = (hash01(p.seed, 'mesh', 'ex', i, j) - 0.5) * eps;
    const ey = (hash01(p.seed, 'mesh', 'ey', i, j) - 0.5) * eps;
    return [W / 2 + (i + sh) * c + jx + ex, H / 2 + j * dy + jy + ey];
  };
  const mi = Math.ceil(W / 2 / c) + 2, mj = Math.ceil(H / 2 / dy) + 2;
  return { c, dy, siteAt, range: { i0: -mi, i1: mi, j0: -mj, j1: mj }, bbox: [-6 * c, -6 * dy, W + 6 * c, H + 6 * dy], count: (2 * mi + 1) * (2 * mj + 1) };
}
