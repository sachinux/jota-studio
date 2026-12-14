// ESTIMATED coverage: analytic area per node. Accounts for shape sizes, strokes (length x width)
// and cropping to the artboard. Does NOT account for overlap, occlusion, transparency or cap and
// join area. Always labelled "Estimated" in the UI. Measured coverage lives in coverage-measure.js.

import { nodeBBox, nodeMeasures } from '../core/scene.js';

function clipPolygon(pts, W, H) {
  // Sutherland-Hodgman against [0,W]x[0,H]. Preserves orientation.
  const edges = [
    (p) => p[0] >= 0, (p) => p[0] <= W, (p) => p[1] >= 0, (p) => p[1] <= H,
  ];
  const inter = [
    (a, b) => { const t = (0 - a[0]) / (b[0] - a[0]); return [0, a[1] + t * (b[1] - a[1])]; },
    (a, b) => { const t = (W - a[0]) / (b[0] - a[0]); return [W, a[1] + t * (b[1] - a[1])]; },
    (a, b) => { const t = (0 - a[1]) / (b[1] - a[1]); return [a[0] + t * (b[0] - a[0]), 0]; },
    (a, b) => { const t = (H - a[1]) / (b[1] - a[1]); return [a[0] + t * (b[0] - a[0]), H]; },
  ];
  let out = pts;
  for (let e = 0; e < 4 && out.length; e++) {
    const input = out;
    out = [];
    for (let i = 0; i < input.length; i++) {
      const cur = input[i], prev = input[(i + input.length - 1) % input.length];
      const curIn = edges[e](cur), prevIn = edges[e](prev);
      if (curIn) {
        if (!prevIn) out.push(inter[e](prev, cur));
        out.push(cur);
      } else if (prevIn) out.push(inter[e](prev, cur));
    }
  }
  return out;
}

function signedArea(pts) {
  let a = 0;
  for (let i = 0, n = pts.length; i < n; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % n];
    a += x0 * y1 - x1 * y0;
  }
  return a / 2;
}

function circlePoly(n) {
  const N = 256;
  return Array.from({ length: N }, (_, i) => [n.cx + n.r * Math.cos((2 * Math.PI * i) / N), n.cy + n.r * Math.sin((2 * Math.PI * i) / N)]);
}

function fillPolys(n) {
  switch (n.type) {
    case 'circle': return [circlePoly(n)];
    case 'rect': return [[[n.x, n.y], [n.x + n.w, n.y], [n.x + n.w, n.y + n.h], [n.x, n.y + n.h]]];
    case 'polygon': return [n.points];
    case 'path': return n.sub.filter((s) => s.pts.length >= 3).map((s) => s.pts);
    default: return [];
  }
}

function strokePolylines(n) {
  switch (n.type) {
    case 'circle': return [{ pts: circlePoly(n), closed: true }];
    case 'rect': return [{ pts: fillPolys(n)[0], closed: true }];
    case 'line': return [{ pts: [[n.x1, n.y1], [n.x2, n.y2]], closed: false }];
    case 'polyline': return [{ pts: n.points, closed: false }];
    case 'polygon': return [{ pts: n.points, closed: true }];
    case 'path': return n.sub.map((s) => ({ pts: s.pts, closed: s.closed }));
    default: return [];
  }
}

// Liang-Barsky: length of segment inside [0,W]x[0,H]
function insideLength(a, b, W, H) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  let t0 = 0, t1 = 1;
  const p = [-dx, dx, -dy, dy], q = [a[0], W - a[0], a[1], H - a[1]];
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) { if (q[i] < 0) return 0; continue; }
    const r = q[i] / p[i];
    if (p[i] < 0) { if (r > t1) return 0; if (r > t0) t0 = r; }
    else { if (r < t0) return 0; if (r < t1) t1 = r; }
  }
  return Math.hypot(dx, dy) * Math.max(0, t1 - t0);
}

function insideFraction(n, W, H) {
  let total = 0, inside = 0;
  for (const { pts, closed } of strokePolylines(n)) {
    const m = closed ? pts.length : pts.length - 1;
    for (let i = 0; i < m; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      total += Math.hypot(b[0] - a[0], b[1] - a[1]);
      inside += insideLength(a, b, W, H);
    }
  }
  return total === 0 ? 0 : inside / total;
}

/** @returns {Float64Array} estimated visible-ish area per node, clipped to the frame */
export function estimateAreas(nodes, frame) {
  const W = frame.w, H = frame.h;
  const out = new Float64Array(nodes.length);
  nodes.forEach((n, i) => {
    const m = nodeMeasures(n);
    const bb = nodeBBox(n);
    const pad = n.style.strokeWidth / 2;
    if (bb.x1 + pad < 0 || bb.x0 - pad > W || bb.y1 + pad < 0 || bb.y0 - pad > H) { out[i] = 0; return; }
    const fullyInside = bb.x0 - pad >= 0 && bb.y0 - pad >= 0 && bb.x1 + pad <= W && bb.y1 + pad <= H;
    if (fullyInside) { out[i] = m.area; return; }
    const kind = n.hints.kind;
    let area = 0;
    if (kind === 'fill' || kind === 'both') {
      let s = 0;
      for (const poly of fillPolys(n)) s += signedArea(clipPolygon(poly, W, H));
      area += Math.abs(s);
    }
    if (kind === 'stroke' || kind === 'both') area += m.strokeArea * insideFraction(n, W, H);
    out[i] = area;
  });
  return out;
}

/** Background share = what the estimated element area leaves of the artboard (assumes no overlap). */
export function estimateBackgroundShare(areas, frame) {
  let s = 0;
  for (const a of areas) s += a;
  return Math.max(0, 1 - s / (frame.w * frame.h));
}
