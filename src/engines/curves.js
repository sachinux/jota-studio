// Engine 02: Linear and Curve.
//
// All curves are exact families:
//  - sine: cubic Beziers Hermite-fitted from the analytic derivative (error <= tolerance, G1 joins)
//  - bezier: lines are linear blends of the control points of two rail curves, which is itself
//    an exact cubic Bezier, so the family stays smooth and consistent
//  - chevron: triangle wave, true straight segments
// Lines are indexed relative to the CENTRE line so keys survive resizing.

import { assembleEngine } from './style-kit.js';
import STYLE_MODULES from './styles/curves/index.js';
import { shortSide } from '../core/units.js';
import { PathBuilder } from '../core/geom/path.js';
import { fitCurve, appendSegments, curvatureAt, adaptiveKnots, mergeKnots } from '../core/geom/curves.js';
import { line, polyline, path, createScene, layer } from '../core/scene.js';

const DEG = Math.PI / 180;
const TAU = Math.PI * 2;

const STYLES = [
  { id: 'parallel', label: 'Parallel lines', defaults: { lineSpacing: 2.5, thickness: 0.7 } },
  { id: 'sine', label: 'Sine waves', defaults: { amplitude: 5, frequency: 3, phaseShift: 8, lineSpacing: 3.2 } },
  { id: 'bezier', label: 'Bézier curves', defaults: { curvature: 0.6, drift: 0.5, lineSpacing: 2.2 } },
  { id: 'chevron', label: 'Chevron', defaults: { amplitude: 4, frequency: 6, lineSpacing: 4, join: 'miter' } },
  { id: 'crosshatch', label: 'Crosshatching', defaults: { lineSpacing: 2.2, hatchAngle: 60, thickness: 0.35 } },
];

const only = (...ids) => (v) => ids.includes(v.style);

const PARAMS = [
  { key: 'lineSpacing', label: 'Line spacing', type: 'number', default: 3, min: 0.3, max: 50, step: 0.05, unit: '%', group: 'Lines', remix: { min: 1.5, max: 6 } },
  { key: 'lineCount', label: 'Line count (0 = fill)', type: 'int', default: 0, min: 0, max: 400, step: 1, group: 'Lines', remix: { min: 0, max: 0 } },
  { key: 'thickness', label: 'Line thickness', type: 'number', default: 0.6, min: 0.02, max: 10, step: 0.02, unit: '%', group: 'Lines', remix: { min: 0.3, max: 1.4 } },
  { key: 'direction', label: 'Direction', type: 'angle', default: 0, min: -180, max: 180, step: 0.5, unit: '°', group: 'Field', remix: { min: -90, max: 90 } },
  { key: 'amplitude', label: 'Amplitude', type: 'number', default: 5, min: 0, max: 60, step: 0.1, unit: '%', group: 'Wave', remix: { min: 2, max: 14 }, visibleWhen: only('sine', 'chevron') },
  { key: 'frequency', label: 'Frequency', type: 'number', default: 3, min: 0.1, max: 40, step: 0.05, unit: 'cycles', group: 'Wave', remix: { min: 1, max: 8 }, visibleWhen: only('sine', 'chevron') },
  { key: 'phase', label: 'Phase', type: 'angle', default: 0, min: -360, max: 360, step: 0.5, unit: '°', group: 'Wave', remix: { min: 0, max: 360 }, visibleWhen: only('sine', 'chevron') },
  { key: 'phaseShift', label: 'Phase shift per line', type: 'angle', default: 0, min: -180, max: 180, step: 0.25, unit: '°', group: 'Wave', remix: { min: -30, max: 30 }, visibleWhen: only('sine', 'chevron') },
  { key: 'curvature', label: 'Curvature', type: 'number', default: 0.6, min: -2, max: 2, step: 0.01, group: 'Curve', remix: { min: -1.2, max: 1.2 }, visibleWhen: only('bezier') },
  { key: 'drift', label: 'Curvature progression', type: 'number', default: 0.5, min: -1, max: 1, step: 0.01, group: 'Curve', remix: { min: -0.8, max: 0.8 }, visibleWhen: only('bezier') },
  { key: 'hatchAngle', label: 'Hatch angle', type: 'angle', default: 60, min: 5, max: 175, step: 0.5, unit: '°', group: 'Field', remix: { min: 30, max: 90 }, visibleWhen: only('crosshatch') },
  { key: 'taper', label: 'Tapering', type: 'number', default: 0, min: 0, max: 1, step: 0.01, group: 'Stroke', remix: { min: 0, max: 0.9 }, visibleWhen: only('sine', 'bezier', 'parallel') },
  { key: 'cap', label: 'Stroke caps', type: 'enum', default: 'round', group: 'Stroke', options: [{ value: 'butt', label: 'Butt' }, { value: 'round', label: 'Round' }, { value: 'square', label: 'Square' }], visibleWhen: (v) => v.taper === 0 },
  { key: 'join', label: 'Corner join', type: 'enum', default: 'miter', group: 'Stroke', options: [{ value: 'miter', label: 'Miter' }, { value: 'round', label: 'Round' }, { value: 'bevel', label: 'Bevel' }], visibleWhen: only('chevron') },
];

function frameBasis(frame, p) {
  const S = shortSide(frame);
  const th = p.direction * DEG;
  const c = Math.cos(th), s = Math.sin(th);
  const cx = frame.w / 2, cy = frame.h / 2;
  const diag = Math.hypot(frame.w, frame.h);
  const to = (x, y) => [cx + x * c - y * s, cy + x * s + y * c];
  return { S, to, diag, c, s };
}

function lineOffsets(p, spacing, extent) {
  const n = p.lineCount > 0 ? p.lineCount : 2 * Math.ceil(extent / spacing) + 1;
  const mid = (n - 1) / 2;
  return Array.from({ length: n }, (_, j) => ({ j: j - mid, o: (j - mid) * spacing, u: n > 1 ? (j - mid) / mid || 0 : 0 }));
}

/** Filled tapered ribbon along centre(t), t in [t0,t1]. Half-width clamped to the local radius of curvature. */
function taperedRibbon(centre, t0, t1, width, taper, tol, step, maxLen, onLimit) {
  const env = (t) => {
    const u = (t - t0) / (t1 - t0);
    return (1 - taper) + taper * Math.sin(Math.PI * u);
  };
  // Global width cap: half-width <= 0.85 x the tightest radius of curvature on the line. That keeps
  // both offset curves free of loops and keeps opposite flanks of a U-turn from overlapping.
  let kmax = 0;
  let len = 0;
  for (let i = 1, prev = centre(t0); i <= 100; i++) { const q = centre(t0 + ((t1 - t0) * i) / 100); len += Math.hypot(q[0] - prev[0], q[1] - prev[1]); prev = q; }
  const N = Math.min(6000, Math.max(400, Math.ceil(len / (step * 4))));
  for (let i = 0; i <= N; i++) kmax = Math.max(kmax, Math.abs(curvatureAt(centre, t0 + ((t1 - t0) * i) / N, ((t1 - t0) / N) * 0.5)));
  const wCap = kmax > 1e-9 ? 0.85 / kmax : Infinity;
  if (0.5 * width > wCap && onLimit) onLimit(`Ribbon width limited to ${(2 * wCap).toFixed(2)} by the tightest curve radius`);
  const halfW = (t) => Math.min(0.5 * width * env(t), wCap);
  const normal = (t) => {
    const h = (t1 - t0) * 1e-5;
    const a = centre(t - h), b = centre(t + h);
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
    return [-dy / l, dx / l];
  };
  const side = (sign) => (t) => {
    const c = centre(t), n = normal(t), w = halfW(t);
    return [c[0] + sign * n[0] * w, c[1] + sign * n[1] * w];
  };
  const L = side(1), R = side(-1);
  const kopts = { maxTurn: 0.25, maxLen, step };
  const knots = mergeKnots(adaptiveKnots(L, t0, t1, kopts), adaptiveKnots(R, t0, t1, kopts));
  const pb = new PathBuilder();
  appendSegments(pb, fitCurve(L, t0, t1, { tol, knots }));
  const back = (s) => R(t1 - s * (t1 - t0));
  const backKnots = knots.map((t) => (t1 - t) / (t1 - t0)).reverse();
  const segs = fitCurve(back, 0, 1, { tol, knots: backKnots });
  const first = segs[0][0];
  pb.lineTo(first[0], first[1]);
  for (const [, c1, c2, p3] of segs) pb.cubicTo(c1[0], c1[1], c2[0], c2[1], p3[0], p3[1]);
  return pb.close();
}

function generate({ params: p, style, frame }) {
  const { S, to, diag } = frameBasis(frame, p);
  const spacing = (S * p.lineSpacing) / 100;
  const sw = (S * p.thickness) / 100;
  const amp = (S * p.amplitude) / 100;
  const tol = 5e-5 * S;
  const nodes = [];
  const notes = new Set();
  const warn = (m) => notes.add(m);
  const done = () => { const sc = createScene(frame, [layer('artwork', nodes)]); sc.warnings = [...notes].slice(0, 1); return sc; };
  let seq = 0;
  const L = diag * 1.02 + 2 * amp + 2 * sw;
  const extent = L / 2;
  const base = (id, g) => ({ id, key: id, seq: seq++, group: g, strokeWidth: sw, cap: p.cap, join: p.join ?? 'miter' });

  if (style === 'parallel' || style === 'crosshatch') {
    const sets = style === 'crosshatch' ? [[-p.hatchAngle / 2, 'a'], [p.hatchAngle / 2, 'b']] : [[0, 'a']];
    for (const [off, tag] of sets) {
      const th = (p.direction + off) * DEG, c = Math.cos(th), s = Math.sin(th);
      const cx = frame.w / 2, cy = frame.h / 2;
      const w = (x, y) => [cx + x * c - y * s, cy + x * s + y * c];
      for (const { j, o } of lineOffsets(p, spacing, extent)) {
        const a = w(-L / 2, o), b = w(L / 2, o);
        if (p.taper > 0 && style === 'parallel') {
          const cen = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
          nodes.push(path(taperedRibbon(cen, 0, 1, sw, p.taper, tol, S * 2e-4, S, warn), { id: `${tag}:${j}`, key: `${tag}:${j}`, seq: seq++, group: tag }));
        } else {
          nodes.push(line(a[0], a[1], b[0], b[1], base(`${tag}:${j}`, tag)));
        }
      }
    }
    return done();
  }

  if (style === 'sine') {
    const k = (TAU * p.frequency) / S; // radians per unit length
    for (const { j, o } of lineOffsets(p, spacing, extent)) {
      const ph = (p.phase + j * p.phaseShift) * DEG;
      const fn = (x) => to(x, o + amp * Math.sin(k * x + ph));
      const dfn = (x) => { const d = amp * k * Math.cos(k * x + ph); const a = to(0, 0), b = to(1, d); return [b[0] - a[0], b[1] - a[1]]; };
      const id = `sine:${j}`;
      if (p.taper > 0) {
        nodes.push(path(taperedRibbon(fn, -L / 2, L / 2, sw, p.taper, tol, S * 2e-4, S * 0.25, warn), { id, key: id, seq: seq++, group: `line${j}` }));
      } else {
        const knots = adaptiveKnots(fn, -L / 2, L / 2, { maxTurn: 0.5, maxLen: S * 0.25, step: S * 2e-4 });
        const pb = appendSegments(new PathBuilder(), fitCurve(fn, -L / 2, L / 2, { tol, dfn, knots }));
        nodes.push(path(pb, { ...base(id, `line${j}`), kind: 'stroke' }));
      }
    }
    return done();
  }

  if (style === 'chevron') {
    const period = S / p.frequency;
    const phaseX = (p.phase / 360) * period;
    for (const { j, o } of lineOffsets(p, spacing, extent)) {
      const pj = phaseX + ((j * p.phaseShift) / 360) * period;
      const pts = [];
      // vertices at every half period; peaks at x = n*period - pj, troughs half a period later
      const n0 = Math.floor((-L / 2 + pj) / (period / 2)) - 1, n1 = Math.ceil((L / 2 + pj) / (period / 2)) + 1;
      for (let n = n0; n <= n1; n++) pts.push(to((n * period) / 2 - pj, o + (n % 2 === 0 ? -amp : amp)));
      nodes.push(polyline(pts, base(`chev:${j}`, `line${j}`)));
    }
    return done();
  }

  if (style === 'bezier') {
    const half = L / 2;
    const bend = S * 0.25 * p.curvature;
    for (const { j, o, u } of lineOffsets(p, spacing, extent)) {
      const a = bend * (1 + p.drift * u);
      const P = [to(-half, o), to(-half / 3, o + a), to(half / 3, o - a), to(half, o)];
      const id = `bez:${j}`;
      if (p.taper > 0) {
        const cen = (t) => {
          const v = 1 - t;
          return [0, 1].map((i) => v * v * v * P[0][i] + 3 * v * v * t * P[1][i] + 3 * v * t * t * P[2][i] + t * t * t * P[3][i]);
        };
        nodes.push(path(taperedRibbon(cen, 0, 1, sw, p.taper, tol, S * 2e-4, S * 0.25, warn), { id, key: id, seq: seq++, group: `line${j}` }));
      } else {
        const pb = new PathBuilder().moveTo(...P[0]).cubicTo(...P[1], ...P[2], ...P[3]);
        nodes.push(path(pb, { ...base(id, `line${j}`), kind: 'stroke' }));
      }
    }
    return done();
  }

  throw new Error(`Unknown curves style: ${style}`);
}

function estimate(p, style, frame) {
  const S = shortSide(frame);
  const per = style === 'crosshatch' ? 2 : 1;
  if (p.lineCount > 0) return p.lineCount * per;
  return per * (2 * Math.ceil((Math.hypot(frame.w, frame.h) * 0.52 + (S * p.amplitude) / 50) / ((S * p.lineSpacing) / 100)) + 3);
}

export default assembleEngine({ id: 'curves', label: 'Linear and Curve', version: 1, styles: STYLES, params: PARAMS, estimate, generate }, STYLE_MODULES);
