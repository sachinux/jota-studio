// Source remix. Takes a generated scene (from ANY engine) and a source (image field or sanitised SVG)
// and returns a new scene whose geometry has been shaped by the source. The engines are never touched:
// the scene IR is the common interface. Pure and deterministic: same scene, source and settings give the
// same result, with all randomness from hashes of element keys and the remix seed.
//
// Modes
//   mask / inverse   keep elements inside / outside the source shape. Strokes are cut exactly at the edge.
//   luminance        source brightness sets element size (fills scale; strokes become variable-width ribbons)
//   colour           source colour paints the elements (strokes are split where the colour changes)
//   displace         source detail pushes the geometry (warp every point, or move whole elements)
//   symbol           the source SVG repeats at each element, sized by brightness
//   overlay          the source itself, as editable vector shapes, above or below the artwork

import { allNodes, nodeBBox, nodeCentroid } from '../core/scene.js';
import { PathBuilder } from '../core/geom/path.js';
import { hash01 } from '../core/rng.js';
import { shapeCommands, subpathsOf } from '../core/vector.js';
import { densify, cutRuns, splitByKey, ribbonRings, polyLength, flattenCmds } from '../core/geom/polyline.js';
import { arcToCubics, subdivideCubic } from '../core/geom/arc.js';
import { createSampler, toHex } from './sampler.js';
import { mapCmds } from './svg-source.js';
import { translate, scale as mscale } from '../core/matrix.js';

export const REMIX_NODE_LIMIT = 150000;
const POINT_LIMIT = 1_500_000;

/* ---------- node construction ---------- */

function polyPath(rings, closed) {
  const pb = new PathBuilder();
  for (const pts of rings) {
    if (pts.length < 2) continue;
    pb.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) pb.lineTo(pts[i][0], pts[i][1]);
    if (closed) pb.close();
  }
  return pb;
}

const derive = (base, pb, suffix, hints = {}, style = {}) => ({
  type: 'path', cmds: pb.cmds, sub: pb.sub,
  hints: { ...base.hints, id: suffix ? `${base.hints.id}~${suffix}` : base.hints.id, key: suffix ? `${base.hints.key ?? base.hints.id}~${suffix}` : (base.hints.key ?? base.hints.id), ...hints },
  style: { ...base.style, ...style },
});

function fromCmds(cmds, hints, style) {
  return { type: 'path', cmds, sub: flattenCmds(cmds), hints, style };
}

const keyOf = (n) => n.hints.key ?? n.hints.id ?? '';
const isStroke = (n) => n.hints.kind === 'stroke';

/** Prepare shared state for a remix run. */
function context(scene, frame, values, src) {
  const S = Math.min(frame.w, frame.h);
  const sampler = createSampler(src.field, values, frame);
  const ds = Math.max(S / (2 * Math.max(8, values.sResolution)), S * 0.0008);
  const seed = values.sSeed ?? 1;
  const pass = (k, salt, p) => hash01(seed, 'remix', k, salt) < p;
  return { S, frame, sampler, ds, seed, v: values, pass, warnings: new Set(), points: 0 };
}

/* ---------- mask and inverse ---------- */

function maskMode(nodes, cx, invert) {
  const { sampler, ds, v } = cx;
  const intensity = v.sIntensity / 100, density = v.sDensity / 100;
  const test = (x, y) => (sampler.at(x, y).mask === 1) !== invert;
  const out = [];
  for (const n of nodes) {
    const key = keyOf(n);
    if (isStroke(n)) {
      const subs = subpathsOf(n);
      const cut = subs.map((s) => cutRuns(s.pts, !!s.closed, test, ds));
      if (cut.every((rs) => rs.length === 1 && rs[0].whole && rs[0].inside)) { if (cx.pass(key, 'd', density)) out.push(n); continue; }
      cut.forEach((runs, si) => runs.forEach((r, ri) => {
        const id = `m${si}.${ri}`;
        if (!r.inside && !cx.pass(key, `g${id}`, 1 - intensity)) return;
        if (!cx.pass(key, `d${id}`, density)) return;
        if (r.whole && subs.length === 1) { out.push(n); return; }
        out.push(derive(n, polyPath([r.pts], !!r.closed), id));
      }));
      continue;
    }
    const [mx, my] = nodeCentroid(n);
    let inside = test(mx, my);
    if (inside && v.sTest === 'whole') {
      const b = nodeBBox(n), ix = (b.x1 - b.x0) * 0.2, iy = (b.y1 - b.y0) * 0.2;
      inside = [[b.x0 + ix, b.y0 + iy], [b.x1 - ix, b.y0 + iy], [b.x1 - ix, b.y1 - iy], [b.x0 + ix, b.y1 - iy]].every(([x, y]) => test(x, y));
    }
    if (!inside && !cx.pass(key, 'g', 1 - intensity)) continue;
    if (!cx.pass(key, 'd', density)) continue;
    out.push(n);
  }
  return out;
}

/* ---------- luminance mapping ---------- */

function scaleNode(n, f, cxp, cyp) {
  const sw = n.style.strokeWidth * f;
  switch (n.type) {
    case 'circle': return { ...n, cx: cxp + (n.cx - cxp) * f, cy: cyp + (n.cy - cyp) * f, r: n.r * f, style: { ...n.style, strokeWidth: sw } };
    case 'rect': return { ...n, x: cxp + (n.x - cxp) * f, y: cyp + (n.y - cyp) * f, w: n.w * f, h: n.h * f, rx: (n.rx ?? 0) * f, style: { ...n.style, strokeWidth: sw } };
    default: {
      const cmds = mapCmds(shapeCommands(n), [f, 0, 0, f, cxp * (1 - f), cyp * (1 - f)]);
      return { ...fromCmds(cmds, { ...n.hints }, { ...n.style, strokeWidth: sw }) };
    }
  }
}

function luminanceMode(nodes, cx) {
  const { sampler, ds, v, S } = cx;
  const lo = v.sMin / 100, hi = v.sMax / 100, I = v.sIntensity / 100, density = v.sDensity / 100;
  const factor = (lum) => 1 + (lo + (hi - lo) * lum - 1) * I;
  const out = [];
  for (const n of nodes) {
    const key = keyOf(n);
    if (!cx.pass(key, 'd', density)) continue;
    if (isStroke(n)) {
      const w0 = n.style.strokeWidth > 0 ? n.style.strokeWidth : S * 0.004;
      const rings = [];
      let closedAny = false;
      for (const s of subpathsOf(n)) {
        const pts = densify(s.pts, !!s.closed, ds);
        cx.points += pts.length;
        const half = (i, x, y) => Math.max(0, 0.5 * w0 * factor(sampler.at(x, y).lum));
        const rs = ribbonRings(pts, !!s.closed, half);
        if (s.closed) closedAny = true;
        rings.push(...rs);
      }
      if (!rings.length) continue;
      out.push(derive(n, polyPath(rings, true), null, { kind: 'fill' }, { strokeWidth: 0, fillRule: closedAny ? 'evenodd' : 'nonzero' }));
      continue;
    }
    const [mx, my] = nodeCentroid(n);
    const f = factor(sampler.at(mx, my).lum);
    if (f < 0.01) continue;
    out.push(Math.abs(f - 1) < 1e-6 ? n : scaleNode(n, f, mx, my));
  }
  return out;
}

/* ---------- colour mapping ---------- */

const q5 = (v) => Math.round(v * 31) / 31;
// grouping key for strokes (coarse, so a smooth gradient does not shatter into hundreds of pieces)
const quantKey = (s) => (s.a < 0.5 ? '-' : toHex(q5(s.r), q5(s.g), q5(s.b)));
const exactHex = (s) => (s.a < 0.5 ? '-' : toHex(s.r, s.g, s.b));

function colourMode(nodes, cx) {
  const { sampler, ds, v } = cx;
  const mix = v.sIntensity / 100;
  const tag = (n, hex) => (hex === '-' ? n : { ...n, hints: { ...n.hints, src: hex, srcMix: mix, srcMode: v.sColours } });
  const tmp = {};
  const out = [];
  for (const n of nodes) {
    if (isStroke(n)) {
      const subs = subpathsOf(n);
      const total = subs.reduce((a, s) => a + polyLength(s.pts, !!s.closed), 0);
      const step = Math.max(ds, total / 160);
      const per = subs.map((s) => splitByKey(s.pts, !!s.closed, (x, y) => quantKey(sampler.at(x, y, tmp)), step, step * 2.5));
      // a piece takes the exact colour at its middle, so flat artwork keeps its exact values
      const colourOf = (r) => { const m = r.pts[Math.floor(r.pts.length / 2)]; return r.key === '-' ? '-' : exactHex(sampler.at(m[0], m[1], tmp)); };
      if (per.every((runs) => runs.length === 1) && new Set(per.map((r) => r[0].key)).size === 1) { out.push(tag(n, colourOf(per[0][0]))); continue; }
      per.forEach((runs, si) => runs.forEach((r, ri) => out.push(tag(derive(n, polyPath([r.pts], false), `c${si}.${ri}`), colourOf(r)))));
      continue;
    }
    const [mx, my] = nodeCentroid(n);
    out.push(tag(n, exactHex(sampler.at(mx, my, tmp))));
  }
  return out;
}

/* ---------- geometry displacement ---------- */

function displacement(cx) {
  const { sampler, v, S } = cx;
  const amount = ((S * v.sAmount) / 100) * (v.sIntensity / 100);
  const a = (v.sAngle * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
  const tmp = {};
  return (x, y) => {
    if (v.sDirection === 'angle') {
      const s = sampler.at(x, y, tmp);
      const m = s.inside ? 2 * s.lum - 1 : 0;
      return [ca * amount * m, sa * amount * m];
    }
    const [gx, gy] = sampler.gradient(x, y), g = Math.hypot(gx, gy);
    if (g < 1e-12) return [0, 0];
    const strength = Math.tanh(g * sampler.cell * 3);
    return [(gx / g) * amount * strength, (gy / g) * amount * strength];
  };
}

function moveNode(n, dx, dy) {
  switch (n.type) {
    case 'circle': return { ...n, cx: n.cx + dx, cy: n.cy + dy };
    case 'rect': return { ...n, x: n.x + dx, y: n.y + dy };
    default: return fromCmds(mapCmds(shapeCommands(n), translate(dx, dy)), { ...n.hints }, { ...n.style });
  }
}

function warpCmds(cmds, d, ds, cx) {
  const out = [];
  const P = (x, y) => { const [dx, dy] = d(x, y); return [x + dx, y + dy]; };
  let x = 0, y = 0, sx = 0, sy = 0;
  const cubic = (c1, c2, e) => {
    const len = Math.hypot(c1[0] - x, c1[1] - y) + Math.hypot(c2[0] - c1[0], c2[1] - c1[1]) + Math.hypot(e[0] - c2[0], e[1] - c2[1]);
    const k = Math.max(1, Math.min(400, Math.ceil(len / ds)));
    for (const [a, b, m] of subdivideCubic([x, y], c1, c2, e, k)) { out.push(['C', ...P(a[0], a[1]), ...P(b[0], b[1]), ...P(m[0], m[1])]); cx.points += 3; }
    x = e[0]; y = e[1];
  };
  for (const c of cmds) {
    switch (c[0]) {
      case 'M': out.push(['M', ...P(c[1], c[2])]); x = sx = c[1]; y = sy = c[2]; break;
      case 'L': {
        const k = Math.max(1, Math.min(2000, Math.ceil(Math.hypot(c[1] - x, c[2] - y) / ds)));
        for (let i = 1; i <= k; i++) out.push(['L', ...P(x + ((c[1] - x) * i) / k, y + ((c[2] - y) * i) / k)]);
        cx.points += k; x = c[1]; y = c[2]; break;
      }
      case 'C': cubic([c[1], c[2]], [c[3], c[4]], [c[5], c[6]]); break;
      case 'A': for (const q of arcToCubics(x, y, c[1], c[2], c[3], c[4], c[5], c[6], c[7])) cubic([q[0], q[1]], [q[2], q[3]], [q[4], q[5]]); break;
      case 'Z': out.push(['Z']); x = sx; y = sy; break;
      default: break;
    }
  }
  return out;
}

function displaceMode(nodes, cx) {
  const d = displacement(cx);
  const move = cx.v.sWarp === 'move';
  const out = [];
  for (const n of nodes) {
    if (move) { const [mx, my] = nodeCentroid(n); const [dx, dy] = d(mx, my); out.push(Math.hypot(dx, dy) < 1e-9 ? n : moveNode(n, dx, dy)); continue; }
    if (cx.points > POINT_LIMIT) { out.push(n); cx.warnings.add('Displacement stopped early: too much geometry. Lower the sampling resolution.'); continue; }
    out.push(fromCmds(warpCmds(shapeCommands(n), d, cx.ds * 2, cx), { ...n.hints }, { ...n.style }));
  }
  return out;
}

/* ---------- symbol repetition and overlay (SVG shapes) ---------- */

function shapeNodes(shapes, matrix, base, srcMode) {
  const out = [];
  const k = Math.sqrt(Math.abs(matrix[0] * matrix[3] - matrix[1] * matrix[2]));
  shapes.forEach((s, i) => {
    const cmds = mapCmds(s.cmds, matrix);
    const kind = s.fill && s.stroke ? 'both' : s.stroke ? 'stroke' : 'fill';
    const hex = s.fill ?? s.stroke;
    out.push(fromCmds(cmds,
      { id: `${base.id}.${i}`, key: `${base.key}.${i}`, seq: base.seq, group: `${base.group}${i % 4}`, role: 'element', kind, src: hex, srcMix: 1, srcMode },
      { strokeWidth: s.stroke ? s.strokeWidth * k : 0, cap: 'butt', join: 'round', miterLimit: 4, fillRule: s.fillRule }));
  });
  return out;
}

function anchorsOf(n, spacing) {
  if (!isStroke(n)) return [nodeCentroid(n)];
  const pts = [];
  for (const s of subpathsOf(n)) {
    const P = densify(s.pts, !!s.closed, spacing / 2);
    let acc = spacing / 2;
    for (let i = 1; i < P.length; i++) {
      acc += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]);
      while (acc >= spacing) { acc -= spacing; pts.push(P[i]); }
    }
  }
  return pts;
}

function symbolMode(nodes, cx, src) {
  const { sampler, v, S } = cx;
  const base = (v.sSymbolSize / 100) * S, I = v.sIntensity / 100, density = v.sDensity / 100;
  const lo = v.sMin / 100, hi = v.sMax / 100;
  const vb = src.viewBox, big = Math.max(vb.w, vb.h);
  const sp = Math.max(base * 1.15, cx.ds);
  const out = [];
  let count = 0;
  for (const n of nodes) {
    const key = keyOf(n);
    if (!cx.pass(key, 'replace', I)) { out.push(n); continue; }
    const anchors = anchorsOf(n, sp);
    anchors.forEach(([x, y], ai) => {
      const id = `${key}.s${ai}`;
      const s = sampler.at(x, y);
      if (!s.inside || s.mask !== 1) return;
      if (!cx.pass(key, `d${ai}`, density)) return;
      const f = lo + (hi - lo) * s.lum;
      if (f < 0.02) return;
      const k = (base * f) / big;
      if ((count += src.shapes.length) > REMIX_NODE_LIMIT) { cx.warnings.add('Symbol repetition stopped early: too many elements'); return; }
      out.push(...shapeNodes(src.shapes, [k, 0, 0, k, x - (k * vb.w) / 2, y - (k * vb.h) / 2], { id, key: id, seq: n.hints.seq, group: `sym` }, v.sColours));
    });
  }
  return out;
}

function overlayNodes(cx, src) {
  const { v, sampler } = cx;
  const place = sampler.place;
  if (src.kind === 'svg') {
    const m = place.matrixFor(src.viewBox.w, src.viewBox.h);
    return shapeNodes(src.shapes, m, { id: 'ov', key: 'ov', seq: 0, group: 'src' }, v.sColours);
  }
  // image: a mosaic at the sampling resolution, runs of equal colour merged
  const f = sampler.field;
  const out = [];
  const tmp = {};
  const cols = f.w, rows = f.h;
  for (let r = 0; r < rows; r++) {
    let run = null;
    const flush = () => {
      if (!run) return;
      const u0 = run.c0 / cols, u1 = (run.c1 + 1) / cols, v0 = r / rows, v1 = (r + 1) / rows;
      const quad = [place.toArtboard(u0, v0), place.toArtboard(u1, v0), place.toArtboard(u1, v1), place.toArtboard(u0, v1)];
      const id = `ov${r}.${run.c0}`;
      out.push({ type: 'polygon', points: quad, hints: { id, key: id, seq: out.length, group: 'src', role: 'element', kind: 'fill', src: run.hex, srcMix: 1, srcMode: v.sColours }, style: { strokeWidth: 0, cap: 'butt', join: 'miter', miterLimit: 4, fillRule: 'nonzero' } });
      run = null;
    };
    for (let c = 0; c < cols; c++) {
      const [x, y] = place.toArtboard((c + 0.5) / cols, (r + 0.5) / rows);
      const s = sampler.at(x, y, tmp);
      const key = s.inside && s.a >= 0.5 ? quantKey(s) : null;
      if (run && key === run.key) { run.c1 = c; continue; }
      flush();
      if (key) run = { c0: c, c1: c, key, hex: exactHex(s) };
    }
    flush();
    if (out.length > REMIX_NODE_LIMIT) { cx.warnings.add('Overlay stopped early: too many cells. Lower the sampling resolution.'); break; }
  }
  return out;
}

/* ---------- entry points ---------- */

/** Which modes can run for this source and scene, with a short reason when one cannot. */
export function modeAvailability(kind, scene) {
  const nodes = scene ? allNodes(scene).length : 0;
  const no = (reason) => ({ enabled: false, reason });
  const ok = { enabled: true, reason: null };
  const out = {};
  for (const m of ['mask', 'inverse', 'luminance', 'colour', 'displace', 'symbol', 'overlay']) out[m] = ok;
  if (kind !== 'svg') out.symbol = no('SVG source only');
  else if (nodes > 25000) out.symbol = no('too many elements');
  if (!nodes) for (const m of ['mask', 'inverse', 'luminance', 'colour', 'displace', 'symbol']) out[m] = no('no elements');
  return out;
}

/**
 * @param src { kind: 'image'|'svg', field, shapes?, viewBox?, aspect }
 * @returns { scene, warnings }
 */
export function remixScene(scene, frame, values, mode, src) {
  const cx = context(scene, frame, values, src);
  const avail = modeAvailability(src.kind, scene)[mode];
  if (!avail?.enabled) return { scene, warnings: [`${mode}: ${avail?.reason ?? 'not available'}`], applied: false };

  const layers = scene.layers.map((l) => {
    let nodes = l.nodes;
    switch (mode) {
      case 'mask': nodes = maskMode(nodes, cx, false); break;
      case 'inverse': nodes = maskMode(nodes, cx, true); break;
      case 'luminance': nodes = luminanceMode(nodes, cx); break;
      case 'colour': nodes = colourMode(nodes, cx); break;
      case 'displace': nodes = displaceMode(nodes, cx); break;
      case 'symbol': nodes = symbolMode(nodes, cx, src); break;
      default: break;
    }
    return { id: l.id, nodes };
  });
  if (mode === 'overlay') {
    const layer = { id: 'source', nodes: overlayNodes(cx, src) };
    if (values.sOrder === 'above') layers.push(layer); else layers.unshift(layer);
  }
  const total = layers.reduce((a, l) => a + l.nodes.length, 0);
  if (total > REMIX_NODE_LIMIT) return { scene, warnings: [`Remix would create ${total.toLocaleString()} elements. Reduce density or sampling resolution.`], applied: false };
  return { scene: { ...scene, layers }, warnings: [...cx.warnings], applied: true };
}
