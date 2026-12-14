// Common vector interface. Every engine output, whatever its node types, can be read as a list of
// VectorShapes with EXACT path commands, and written back as a scene. Post-treatments (offset, boolean,
// distort, simplify, ...) are written against this interface, never against engine internals.
//
// VectorShape = {
//   id, key, seq, group, role, kind,          paint hints, carried through untouched
//   source,                                   original node type ('rect', 'circle', 'path', ...)
//   cmds,                                     exact commands: ['M',x,y] ['L',x,y] ['C',..6] ['A',rx,ry,rot,large,sweep,x,y] ['Z']
//   subpaths,                                 flattened [{ pts, closed }] for measurement and boolean work
//   bbox, length, fillArea,                   analytic measures
//   style                                     { strokeWidth, cap, join, miterLimit, fillRule }
// }

import { PathBuilder } from './geom/path.js';
import { nodeBBox, nodeMeasures } from './scene.js';
import { apply, determinant, isUniform } from './matrix.js';

export const VECTOR_VERSION = 1;
const TAU = Math.PI * 2;

/** Exact path commands for any scene node. */
export function shapeCommands(n) {
  switch (n.type) {
    case 'path': return n.cmds.map((c) => c.slice());
    case 'circle': return new PathBuilder().moveTo(n.cx + n.r, n.cy).arc(n.cx, n.cy, n.r, 0, TAU).close().cmds;
    case 'rect': {
      const { x, y, w, h } = n, r = Math.min(n.rx || 0, w / 2, h / 2);
      if (r <= 0) return [['M', x, y], ['L', x + w, y], ['L', x + w, y + h], ['L', x, y + h], ['Z']];
      const pb = new PathBuilder().moveTo(x + r, y).lineTo(x + w - r, y).arc(x + w - r, y + r, r, -Math.PI / 2, 0)
        .lineTo(x + w, y + h - r).arc(x + w - r, y + h - r, r, 0, Math.PI / 2)
        .lineTo(x + r, y + h).arc(x + r, y + h - r, r, Math.PI / 2, Math.PI)
        .lineTo(x, y + r).arc(x + r, y + r, r, Math.PI, Math.PI * 1.5).close();
      return pb.cmds;
    }
    case 'line': return [['M', n.x1, n.y1], ['L', n.x2, n.y2]];
    case 'polyline': return n.points.map(([x, y], i) => [i ? 'L' : 'M', x, y]);
    case 'polygon': return [...n.points.map(([x, y], i) => [i ? 'L' : 'M', x, y]), ['Z']];
    default: throw new Error(`Unknown node type ${n.type}`);
  }
}

export function subpathsOf(n) {
  switch (n.type) {
    case 'path': return n.sub.map((s) => ({ pts: s.pts.map((p) => p.slice()), closed: !!s.closed }));
    case 'circle': return new PathBuilder().moveTo(n.cx + n.r, n.cy).arc(n.cx, n.cy, n.r, 0, TAU).close().sub;
    case 'rect': return arcFlatten(n);
    case 'line': return [{ pts: [[n.x1, n.y1], [n.x2, n.y2]], closed: false }];
    case 'polyline': return [{ pts: n.points.map((p) => p.slice()), closed: false }];
    case 'polygon': return [{ pts: n.points.map((p) => p.slice()), closed: true }];
    default: return [];
  }
}

function arcFlatten(n) {
  const { x, y, w, h } = n, r = Math.min(n.rx || 0, w / 2, h / 2);
  if (r <= 0) return [{ pts: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], closed: true }];
  const pb = new PathBuilder().moveTo(x + r, y).lineTo(x + w - r, y).arc(x + w - r, y + r, r, -Math.PI / 2, 0)
    .lineTo(x + w, y + h - r).arc(x + w - r, y + h - r, r, 0, Math.PI / 2)
    .lineTo(x + r, y + h).arc(x + r, y + h - r, r, Math.PI / 2, Math.PI)
    .lineTo(x, y + r).arc(x + r, y + r, r, Math.PI, Math.PI * 1.5).close();
  return pb.sub;
}

export function toShape(n) {
  const b = nodeBBox(n), m = nodeMeasures(n);
  return {
    ...n.hints, source: n.type,
    cmds: shapeCommands(n), subpaths: subpathsOf(n),
    bbox: { x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1 }, length: m.length, fillArea: m.fillArea,
    style: { ...n.style },
  };
}

/** Read a scene as a vector document. */
export function toVector(scene) {
  const layers = scene.layers.map((l) => ({ id: l.id, shapes: l.nodes.map(toShape) }));
  return { version: VECTOR_VERSION, w: scene.w, h: scene.h, unit: scene.unit, layers, shapeCount: layers.reduce((a, l) => a + l.shapes.length, 0) };
}

/** Write a vector document back as a scene of path nodes (exact commands preserved). */
export function fromVector(doc) {
  return {
    w: doc.w, h: doc.h, unit: doc.unit,
    layers: doc.layers.map((l) => ({
      id: l.id,
      nodes: l.shapes.map((s) => ({
        type: 'path', cmds: s.cmds, sub: s.subpaths,
        hints: { id: s.id, key: s.key, seq: s.seq, group: s.group, role: s.role, kind: s.kind },
        style: { ...s.style },
      })),
    })),
  };
}

/** Transform one command list. Similarity transforms keep arcs exact; anything else flattens arcs to lines. */
export function transformCommands(cmds, m, subpaths) {
  const uni = isUniform(m);
  const det = determinant(m);
  const k = Math.sqrt(Math.abs(det));
  const rot = Math.atan2(m[1], m[0]) * (180 / Math.PI);
  const out = [];
  const P = (x, y) => apply(m, x, y);
  let flattenFrom = null;
  cmds.forEach((c) => {
    switch (c[0]) {
      case 'M': case 'L': out.push([c[0], ...P(c[1], c[2])]); break;
      case 'C': out.push(['C', ...P(c[1], c[2]), ...P(c[3], c[4]), ...P(c[5], c[6])]); break;
      case 'A':
        if (uni) out.push(['A', c[1] * k, c[2] * k, (c[3] + rot) % 360, c[4], det < 0 ? 1 - c[5] : c[5], ...P(c[6], c[7])]);
        else { out.push(['L', ...P(c[6], c[7])]); flattenFrom = true; }
        break;
      default: out.push(c.slice());
    }
  });
  const sub = subpaths.map((s) => ({ pts: s.pts.map(([x, y]) => P(x, y)), closed: s.closed }));
  return { cmds: out, sub, flattened: !!flattenFrom };
}

/** Apply an affine matrix to every shape. Returns a new scene; the input is never mutated. */
export function transformScene(scene, m) {
  const vec = toVector(scene);
  for (const l of vec.layers) {
    for (const s of l.shapes) {
      const t = transformCommands(s.cmds, m, s.subpaths);
      s.cmds = t.cmds; s.subpaths = t.sub;
      const xs = t.sub.flatMap((q) => q.pts.map((p) => p[0])), ys = t.sub.flatMap((q) => q.pts.map((p) => p[1]));
      s.bbox = { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
      if (isUniform(m)) { const k = Math.sqrt(Math.abs(determinant(m))); s.length *= k; s.fillArea *= k * k; s.style.strokeWidth *= k; }
    }
  }
  return fromVector(vec);
}

/**
 * A treatment is { id, apply(vectorDoc, params) -> vectorDoc }. Treatments run in order on the vector
 * document between the engine and the colour step, so colour and export see the treated geometry.
 */
export function applyTreatments(scene, treatments = []) {
  if (!treatments.length) return scene;
  let doc = toVector(scene);
  for (const t of treatments) {
    const next = t.apply(doc, t.params ?? {});
    if (!next || !Array.isArray(next.layers)) throw new Error(`Treatment ${t.id} did not return a vector model`);
    doc = next;
  }
  return fromVector(doc);
}
