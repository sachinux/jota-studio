// Scene IR: what engines produce. Geometry plus paint HINTS, never colours.
//
// Node = { type, ...geometry, hints, style }
//   hints = { id, key, seq, group, role, kind }
//     id     stable, deterministic identifier
//     key    stable logical key (hashed by the colour engine; lattices anchor at artboard centre)
//     seq    natural order index
//     group  optional cluster id
//     role   'element' | 'secondary' | 'accent' | 'outline' | 'shadow' | 'typography' | 'extra:n'
//     kind   'fill' | 'stroke' | 'both'
//   style = { strokeWidth, cap, join, miterLimit, fillRule }   (shape-level, not colour)

import { hashHex } from './rng.js';
import { polylineLength, shoelace } from './geom/path.js';

function base(o = {}) {
  return {
    hints: {
      id: o.id ?? null,
      key: o.key ?? o.id ?? null,
      seq: o.seq ?? 0,
      group: o.group ?? null,
      role: o.role ?? 'element',
      kind: o.kind ?? 'fill',
    },
    style: {
      strokeWidth: o.strokeWidth ?? 0,
      cap: o.cap ?? 'butt',
      join: o.join ?? 'miter',
      miterLimit: o.miterLimit ?? 4,
      fillRule: o.fillRule ?? 'nonzero',
    },
  };
}

export const circle = (cx, cy, r, o) => ({ type: 'circle', cx, cy, r, ...base(o) });
export const rect = (x, y, w, h, o = {}) => ({ type: 'rect', x, y, w, h, rx: o.rx ?? 0, ...base(o) });
export const polygon = (points, o) => ({ type: 'polygon', points, ...base(o) });
export const polyline = (points, o = {}) => ({ type: 'polyline', points, ...base({ kind: 'stroke', ...o }) });
export const line = (x1, y1, x2, y2, o = {}) => ({ type: 'line', x1, y1, x2, y2, ...base({ kind: 'stroke', ...o }) });
export const path = (pb, o) => ({ type: 'path', cmds: pb.cmds, sub: pb.sub, ...base(o) });

export function createScene(frame, layers = []) {
  return { w: frame.w, h: frame.h, unit: frame.unit, layers };
}

export const layer = (id, nodes) => ({ id, nodes });

export function allNodes(scene) {
  const out = [];
  for (const l of scene.layers) for (const n of l.nodes) out.push(n);
  return out;
}

export function nodeBBox(n) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (x, y) => { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; };
  switch (n.type) {
    case 'circle': add(n.cx - n.r, n.cy - n.r); add(n.cx + n.r, n.cy + n.r); break;
    case 'rect': add(n.x, n.y); add(n.x + n.w, n.y + n.h); break;
    case 'line': add(n.x1, n.y1); add(n.x2, n.y2); break;
    case 'polygon': case 'polyline': for (const [x, y] of n.points) add(x, y); break;
    case 'path': for (const s of n.sub) for (const [x, y] of s.pts) add(x, y); break;
    default: break;
  }
  return { x0, y0, x1, y1 };
}

export function nodeCentroid(n) {
  const b = nodeBBox(n);
  return [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2];
}

/** Analytic geometry measures of one node (no overlap, no clipping). */
export function nodeMeasures(n) {
  const sw = n.style.strokeWidth;
  let fillArea = 0, length = 0;
  switch (n.type) {
    case 'circle': fillArea = Math.PI * n.r * n.r; length = 2 * Math.PI * n.r; break;
    case 'rect': fillArea = n.w * n.h; length = 2 * (n.w + n.h); break;
    case 'line': length = Math.hypot(n.x2 - n.x1, n.y2 - n.y1); break;
    case 'polyline': length = polylineLength(n.points, false); break;
    case 'polygon': fillArea = Math.abs(shoelace(n.points)); length = polylineLength(n.points, true); break;
    case 'path': {
      let signed = 0;
      for (const s of n.sub) {
        if (s.closed || s.pts.length > 2) signed += shoelace(s.pts);
        length += polylineLength(s.pts, s.closed);
      }
      fillArea = Math.abs(signed);
      break;
    }
    default: break;
  }
  const kind = n.hints.kind;
  const strokeArea = sw > 0 ? length * sw : 0;
  const area = kind === 'stroke' ? strokeArea : kind === 'both' ? fillArea + strokeArea : fillArea;
  return { fillArea, length, strokeArea, area };
}

const r6 = (v) => (typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v);

/**
 * Geometry-only signature: independent of any colour. If a palette, mode, role or distribution
 * change alters this hash, colour has leaked into geometry (a bug the tests catch).
 */
export function geometrySignature(scene) {
  const parts = [scene.w, scene.h, scene.unit].map(r6);
  for (const l of scene.layers) {
    parts.push('L', l.id);
    for (const n of l.nodes) {
      parts.push(n.type, n.hints.id, n.hints.key, n.hints.seq, n.hints.group, n.hints.role, n.hints.kind);
      parts.push(n.style.strokeWidth, n.style.cap, n.style.join, n.style.fillRule);
      switch (n.type) {
        case 'circle': parts.push(n.cx, n.cy, n.r); break;
        case 'rect': parts.push(n.x, n.y, n.w, n.h, n.rx); break;
        case 'line': parts.push(n.x1, n.y1, n.x2, n.y2); break;
        case 'polygon': case 'polyline': for (const p of n.points) parts.push(p[0], p[1]); break;
        case 'path': for (const c of n.cmds) parts.push(...c); break;
        default: break;
      }
    }
  }
  return hashHex(parts.map(r6).join('|'));
}
