// Contour lines. Marching squares over a deterministic analytic field (no noise): gaussian hills on a
// jittered lattice, three interfering plane waves, or a square cosine lattice. Levels sit at multiples of a
// fixed interval, so contours do not move when the artboard is resized. Each crossing is refined on the
// true field (secant steps), then joined with Catmull-Rom cubics, so lines are smooth and exact to the field.
import { path } from '../../../core/scene.js';
import { PathBuilder } from '../../../core/geom/path.js';
import { hash01 } from '../../../core/rng.js';
import { num, int, choice } from '../../style-kit.js';
import { DEG, TAU, mod } from '../common.js';

const MAX_CELLS = 360000;

function makeField(p, S) {
  const pitch = (S * p.contourScale) / 100, rot = p.direction * DEG, cr = Math.cos(rot), sr = Math.sin(rot);
  const rotate = (x, y) => [x * cr + y * sr, -x * sr + y * cr];
  if (p.contourField === 'hills') {
    const sig = 0.55 * pitch, inv = 1 / (2 * sig * sig);
    const cache = new Map();
    const hill = (i, j) => {
      const k = `${i},${j}`;
      let h = cache.get(k);
      if (!h) {
        const sign = hash01(p.contourSeed, 'hill', 's', i, j) < 0.5 ? -1 : 1;
        h = [(i + 0.5 + (hash01(p.contourSeed, 'hill', 'x', i, j) - 0.5) * 0.7) * pitch, (j + 0.5 + (hash01(p.contourSeed, 'hill', 'y', i, j) - 0.5) * 0.7) * pitch, sign * (0.55 + 0.45 * hash01(p.contourSeed, 'hill', 'h', i, j))];
        cache.set(k, h);
      }
      return h;
    };
    return (x, y) => {
      const [u, v] = rotate(x, y);
      const i0 = Math.floor(u / pitch), j0 = Math.floor(v / pitch);
      let f = 0;
      for (let j = j0 - 2; j <= j0 + 2; j++) for (let i = i0 - 2; i <= i0 + 2; i++) {
        const [hx, hy, a] = hill(i, j);
        f += a * Math.exp(-((u - hx) ** 2 + (v - hy) ** 2) * inv);
      }
      return f;
    };
  }
  const k = TAU / pitch;
  if (p.contourField === 'waves') {
    const ph = [0, 1, 2].map((n) => hash01(p.contourSeed, 'wave', n) * TAU);
    const dirs = [0, 1, 2].map((n) => [Math.cos((n * Math.PI) / 3), Math.sin((n * Math.PI) / 3)]);
    return (x, y) => {
      const [u, v] = rotate(x, y);
      let f = 0;
      for (let n = 0; n < 3; n++) f += Math.cos(k * (u * dirs[n][0] + v * dirs[n][1]) + ph[n]);
      return f / 1.5;
    };
  }
  // lattice: cos + cos, square cells of hills, valleys and saddles
  const px = hash01(p.contourSeed, 'lat', 0) * TAU, py = hash01(p.contourSeed, 'lat', 1) * TAU;
  return (x, y) => { const [u, v] = rotate(x, y); return (Math.cos(k * u + px) + Math.cos(k * v + py)) / 2; };
}

const FIELD_BOUND = { hills: 1.6, waves: 2, lattice: 1 };

function cellEstimate(p, f) {
  const S = Math.min(f.w, f.h), pitch = (S * p.contourScale) / 100;
  const cells = (f.w / pitch + 4) * (f.h / pitch + 4);
  return { cells, levels: Math.ceil((2 * FIELD_BOUND[p.contourField]) / p.contourStep) + 1 };
}

export default {
  id: 'contour-lines', label: 'Contour lines',
  defaults: { thickness: 0.35, contourScale: 22, contourStep: 0.12 },
  uses: ['thickness', 'direction', 'cap', 'join'],
  params: [
    choice('contourField', 'Field', 'hills', [['hills', 'Hills'], ['waves', 'Three waves'], ['lattice', 'Cosine lattice']], { group: 'Field' }),
    num('contourScale', 'Feature size', 22, 5, 80, 0.5, { unit: '%', group: 'Field', remix: { min: 12, max: 40 } }),
    int('contourSeed', 'Field seed', 7, 0, 9999, { group: 'Field', remix: { min: 0, max: 9999 } }),
    num('contourStep', 'Level interval', 0.12, 0.02, 0.8, 0.01, { group: 'Contours', remix: { min: 0.06, max: 0.3 } }),
    num('contourOffset', 'Level offset', 0, 0, 1, 0.01, { group: 'Contours', remix: { min: 0, max: 1 } }),
    int('contourDetail', 'Accuracy', 12, 6, 32, { group: 'Contours' }),
  ],
  estimate(p, f) {
    const { cells, levels } = cellEstimate(p, f);
    return Math.ceil(cells * levels * 2 + (cells * p.contourDetail * p.contourDetail) / 64);
  },
  generate({ p, frame, S, W, H }) {
    const field = makeField(p, S);
    const pitch = (S * p.contourScale) / 100;
    let g = pitch / p.contourDetail;
    const warnings = [];
    const need = Math.sqrt(((W + 4 * g) * (H + 4 * g)) / MAX_CELLS);
    if (g < need) { g = need; warnings.push('Contour accuracy reduced to keep the preview responsive'); }
    const gx = Math.ceil(W / 2 / g) + 2, gy = Math.ceil(H / 2 / g) + 2;
    const nx = 2 * gx + 1, ny = 2 * gy + 1;
    const X = (i) => W / 2 + (i - gx) * g, Y = (j) => H / 2 + (j - gy) * g;
    const val = new Float64Array(nx * ny);
    let lo = Infinity, hi = -Infinity;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const v = field(X(i) - W / 2, Y(j) - H / 2);
      val[j * nx + i] = v;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    const sw = (S * p.thickness) / 100;
    const step = p.contourStep;
    const nodes = [];
    let seq = 0;
    const used = new Set();
    const k0 = Math.ceil((lo - p.contourOffset * step) / step), k1 = Math.floor((hi - p.contourOffset * step) / step);
    for (let k = k0; k <= k1; k++) {
      const lvl = k * step + p.contourOffset * step;
      const at = (i, j) => val[j * nx + i] - lvl;
      // crossing on an edge, refined on the true field
      const crossing = new Map();
      const cross = (i, j, horiz) => {
        const id = 2 * (j * nx + i) + (horiz ? 0 : 1);
        let c = crossing.get(id);
        if (c) return c;
        const i2 = horiz ? i + 1 : i, j2 = horiz ? j : j + 1;
        let fa = at(i, j), fb = at(i2, j2), ta = 0, tb = 1, side = 0;
        const ptAt = (s) => [X(i) + (X(i2) - X(i)) * s, Y(j) + (Y(j2) - Y(j)) * s];
        let t = fa / (fa - fb);
        for (let it = 0; it < 14; it++) { // Illinois regula falsi: bracketed and superlinear
          const [qx, qy] = ptAt(t);
          const fv = field(qx - W / 2, qy - H / 2) - lvl;
          if (Math.abs(fv) < 1e-11) break;
          if ((fv > 0) === (fa > 0)) { ta = t; fa = fv; if (side === -1) fb /= 2; side = -1; } else { tb = t; fb = fv; if (side === 1) fa /= 2; side = 1; }
          t = (ta * fb - tb * fa) / (fb - fa);
        }
        c = { id, p: ptAt(t), nb: [] };
        crossing.set(id, c);
        return c;
      };
      const link = (a, b) => { a.nb.push(b); b.nb.push(a); };
      for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
        const v00 = at(i, j), v10 = at(i + 1, j), v01 = at(i, j + 1), v11 = at(i + 1, j + 1);
        const m = (v00 > 0 ? 1 : 0) | (v10 > 0 ? 2 : 0) | (v11 > 0 ? 4 : 0) | (v01 > 0 ? 8 : 0);
        if (m === 0 || m === 15) continue;
        const T = () => cross(i, j, true), B = () => cross(i, j + 1, true), Lf = () => cross(i, j, false), R = () => cross(i + 1, j, false);
        switch (m) {
          case 1: case 14: link(T(), Lf()); break;
          case 2: case 13: link(T(), R()); break;
          case 3: case 12: link(Lf(), R()); break;
          case 4: case 11: link(R(), B()); break;
          case 6: case 9: link(T(), B()); break;
          case 7: case 8: link(Lf(), B()); break;
          default: { // saddle: decide by the cell centre value
            const centre = (v00 + v10 + v01 + v11) / 4 > 0;
            if ((m === 5) === centre) { link(T(), R()); link(Lf(), B()); } else { link(T(), Lf()); link(R(), B()); }
          }
        }
      }
      // chain the crossings into polylines
      const seen = new Set();
      const chains = [];
      const walk = (start, closedHint) => {
        const pts = [start];
        seen.add(start.id);
        let prev = null, cur = start;
        for (;;) {
          const nxt = cur.nb.find((q) => q !== prev && !seen.has(q.id));
          if (!nxt) break;
          seen.add(nxt.id); pts.push(nxt.p ? nxt : nxt);
          prev = cur; cur = nxt;
        }
        chains.push({ pts: pts.map((c) => c.p), closed: closedHint && cur.nb.includes(start) && pts.length > 2 });
      };
      const sorted = [...crossing.values()].sort((a, b) => a.id - b.id);
      for (const c of sorted) if (c.nb.length === 1 && !seen.has(c.id)) walk(c, false); // open chains from an end
      for (const c of sorted) if (!seen.has(c.id)) walk(c, true);
      for (const ch of chains) {
        if (ch.pts.length < 2) continue;
        let cx = 0, cy = 0;
        for (const q of ch.pts) { cx += q[0]; cy += q[1]; }
        cx /= ch.pts.length; cy /= ch.pts.length;
        let id = `ct${k}:${Math.round((cx - W / 2) / pitch * 4)}_${Math.round((cy - H / 2) / pitch * 4)}`;
        for (let n = 1; used.has(id); n++) id = `${id.replace(/~\d+$/, '')}~${n}`;
        used.add(id);
        const pb = smooth(ch.pts, ch.closed);
        nodes.push(path(pb, { id, key: id, seq: seq++, group: `level${mod(k, 8)}`, kind: 'stroke', strokeWidth: sw, cap: p.cap, join: p.join }));
      }
    }
    return { nodes, warnings };
  },
};

/** Catmull-Rom through the points, written as cubic Beziers. Closed chains join smoothly. */
function smooth(pts, closed) {
  const n = pts.length;
  const P = (i) => (closed ? pts[mod(i, n)] : pts[Math.min(n - 1, Math.max(0, i))]);
  const pb = new PathBuilder().moveTo(pts[0][0], pts[0][1]);
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
    pb.cubicTo(p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6, p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6, p2[0], p2[1]);
  }
  return closed ? pb.close() : pb;
}
export { makeField };
