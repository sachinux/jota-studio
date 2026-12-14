import { arcToCubics } from './arc.js';

// Polyline tools for the source remix: densify, cut at a mask boundary, split by a per-sample key, and
// variable-width ribbons. Points are [x, y]. No DOM, deterministic.

export function polyLength(pts, closed = false) {
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  if (closed && pts.length > 1) L += Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]);
  return L;
}

/** Insert points so no segment exceeds maxStep. Original vertices are kept. Closed input stays unclosed in the list. */
export function densify(pts, closed, maxStep) {
  const out = [];
  const n = pts.length;
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    out.push(a);
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const k = Math.min(4000, Math.ceil(d / maxStep));
    for (let j = 1; j < k; j++) out.push([a[0] + ((b[0] - a[0]) * j) / k, a[1] + ((b[1] - a[1]) * j) / k]);
  }
  if (!closed && n) out.push(pts[n - 1]);
  return out;
}

/**
 * Cut a polyline into runs where inside(x, y) is constant. Boundaries are refined by bisection, so a run
 * ends exactly where the test flips. Returns [{ pts, inside, whole }]; whole = the run is the entire input.
 */
export function cutRuns(pts, closed, inside, maxStep, refine = 12) {
  const P = densify(pts, closed, maxStep);
  if (P.length < 2) return [];
  const flags = P.map((p) => !!inside(p[0], p[1]));
  const allSame = flags.every((f) => f === flags[0]);
  if (allSame) return [{ pts: pts.map((p) => p.slice()), inside: flags[0], whole: true, closed }];

  const cross = (a, b, fa) => {
    let lo = 0, hi = 1;
    for (let i = 0; i < refine; i++) {
      const m = (lo + hi) / 2;
      if (!!inside(a[0] + (b[0] - a[0]) * m, a[1] + (b[1] - a[1]) * m) === fa) lo = m; else hi = m;
    }
    const t = (lo + hi) / 2;
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  };

  let V = P, F = flags;
  if (closed) { // rotate so the list starts at a change, then close it by repeating the first point
    let k = 0;
    for (let i = 0; i < P.length; i++) if (flags[i] !== flags[(i + P.length - 1) % P.length]) { k = i; break; }
    V = [...P.slice(k), ...P.slice(0, k), P[k]];
    F = [...flags.slice(k), ...flags.slice(0, k), flags[k]];
  }
  const runs = [];
  let cur = [V[0]], curFlag = F[0];
  for (let i = 1; i < V.length; i++) {
    if (F[i] === curFlag) { cur.push(V[i]); continue; }
    const b = cross(V[i - 1], V[i], F[i - 1]);
    cur.push(b);
    runs.push({ pts: cur, inside: curFlag, whole: false, closed: false });
    cur = [b, V[i]];
    curFlag = F[i];
  }
  runs.push({ pts: cur, inside: curFlag, whole: false, closed: false });
  if (closed && runs.length > 1 && runs[runs.length - 1].inside === runs[0].inside) { // the seam splits one run in two
    const last = runs.pop();
    runs[0] = { ...runs[0], pts: [...last.pts, ...runs[0].pts.slice(1)] };
  }
  return runs.filter((r) => r.pts.length >= 2 && polyLength(r.pts) > 1e-9);
}

/** Split into consecutive runs sharing the same key(x, y). Points on a change belong to both runs. */
export function splitByKey(pts, closed, keyAt, maxStep, minLen = 0) {
  const P = densify(pts, closed, maxStep);
  const V = closed && P.length ? [...P, P[0]] : P;
  const runs = [];
  let cur = [V[0]], curKey = keyAt(V[0][0], V[0][1]);
  for (let i = 1; i < V.length; i++) {
    const k = keyAt(V[i][0], V[i][1]);
    if (k === curKey) { cur.push(V[i]); continue; }
    const mid = [(V[i - 1][0] + V[i][0]) / 2, (V[i - 1][1] + V[i][1]) / 2];
    cur.push(mid);
    runs.push({ pts: cur, key: curKey });
    cur = [mid, V[i]];
    curKey = k;
  }
  runs.push({ pts: cur, key: curKey });
  const all = runs.filter((r) => r.pts.length >= 2);
  if (minLen <= 0 || all.length < 2) return all;
  // pieces shorter than minLen are slivers from a blended edge: fold them into a neighbour, then join equal keys
  const out = [];
  for (const r of all) {
    const last = out[out.length - 1];
    if (last && (last.key === r.key || polyLength(r.pts, false) < minLen)) last.pts.push(...r.pts.slice(1));
    else out.push({ pts: r.pts.slice(), key: r.key });
  }
  if (out.length > 1 && polyLength(out[0].pts, false) < minLen) {
    const first = out.shift();
    out[0] = { pts: [...first.pts, ...out[0].pts.slice(1)], key: out[0].key };
  }
  return out;
}

/**
 * Filled outline of a stroke whose width varies along it. Open input: one ring. Closed input: two rings
 * (outer and inner, fill with evenodd). halfAt(i, x, y) is the half width at vertex i. The offset is
 * mitered with a limit of 2. Very tight bends can still overlap themselves; keep widths below the local radius.
 */
export function ribbonRings(pts, closed, halfAt) {
  const n = pts.length;
  if (n < 2) return [];
  const nx = new Float64Array(n), ny = new Float64Array(n), off = new Float64Array(n);
  const seg = (i) => { const a = pts[i], b = pts[(i + 1) % n]; const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1; return [-dy / l, dx / l, l]; };
  for (let i = 0; i < n; i++) {
    const hasPrev = closed || i > 0, hasNext = closed || i < n - 1;
    const p = hasPrev ? seg((i + n - 1) % n) : null, q = hasNext ? seg(i) : null;
    let x, y, m = 1;
    if (p && q) {
      x = p[0] + q[0]; y = p[1] + q[1];
      const l = Math.hypot(x, y);
      if (l < 1e-9) { x = q[0]; y = q[1]; } else { x /= l; y /= l; m = 1 / Math.max(0.5, x * q[0] + y * q[1]); }
    } else { [x, y] = p ?? q; }
    nx[i] = x; ny[i] = y; off[i] = m;
  }
  const side = (sgn) => pts.map((p, i) => { const w = halfAt(i, p[0], p[1]) * off[i] * sgn; return [p[0] + nx[i] * w, p[1] + ny[i] * w]; });
  const L = side(1), R = side(-1);
  return closed ? [L, R.reverse()] : [[...L, ...R.reverse()]];
}

/** Flatten exact commands (M L C A Z) into polylines: [{ pts, closed }]. Cubics use `steps` samples. */
export function flattenCmds(cmds, steps = 16) {
  const out = [];
  let cur = null, x = 0, y = 0, sx = 0, sy = 0;
  const cubic = (c1x, c1y, c2x, c2y, ex, ey) => {
    for (let i = 1; i <= steps; i++) {
      const t = i / steps, u = 1 - t;
      cur.pts.push([u * u * u * x + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * ex, u * u * u * y + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t * t * t * ey]);
    }
    x = ex; y = ey;
  };
  for (const c of cmds) {
    switch (c[0]) {
      case 'M': cur = { pts: [[c[1], c[2]]], closed: false }; out.push(cur); x = sx = c[1]; y = sy = c[2]; break;
      case 'L': if (!cur) break; cur.pts.push([c[1], c[2]]); x = c[1]; y = c[2]; break;
      case 'C': if (!cur) break; cubic(c[1], c[2], c[3], c[4], c[5], c[6]); break;
      case 'A': if (!cur) break; for (const q of arcToCubics(x, y, c[1], c[2], c[3], c[4], c[5], c[6], c[7])) cubic(...q); break;
      case 'Z': if (cur) { cur.closed = true; x = sx; y = sy; } break;
      default: break;
    }
  }
  return out;
}
