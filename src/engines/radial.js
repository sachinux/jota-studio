// Engine 03: Radial Geometry.
// Lengths are percentages of the artboard SHORT SIDE, so resizing never stretches the artwork.

import { assembleEngine } from './style-kit.js';
import STYLE_MODULES from './styles/radial/index.js';
import { shortSide } from '../core/units.js';
import { PathBuilder } from '../core/geom/path.js';
import { radii, motifPoints } from '../core/geom/radial.js';
import { circle, polygon, line, path, createScene, layer } from '../core/scene.js';

const DEG = Math.PI / 180;
const TAU = Math.PI * 2;

const STYLES = [
  { id: 'concentric-circles', label: 'Concentric circles', defaults: { count: 12, render: 'stroke' } },
  { id: 'concentric-polygons', label: 'Concentric polygons', defaults: { count: 10, sides: 6, twist: 6, render: 'stroke' } },
  { id: 'radial-burst', label: 'Radial burst', defaults: { count: 48, innerR: 6, outerR: 48, strokeWidth: 0.35 } },
  { id: 'ripples', label: 'Ripples', defaults: { count: 14, spacingCurve: 1.7, taper: 0.8, strokeWidth: 1.2 } },
  { id: 'radial-segments', label: 'Radial segments', defaults: { count: 16, rings: 4, angularSpacing: 3, radialGap: 1.2 } },
  { id: 'circular-repetition', label: 'Circular repetition', defaults: { count: 18, rings: 3, motif: 'circle', motifSize: 4 } },
  { id: 'rotational-symmetry', label: 'Rotational symmetry', defaults: { count: 8, segmentWidth: 14, twist: 18, mirror: true } },
];

const only = (...ids) => (v) => ids.includes(v.style);

const PARAMS = [
  { key: 'cx', label: 'Centre X', type: 'number', default: 50, min: -50, max: 150, step: 0.5, unit: '%', group: 'Layout', remix: { min: 30, max: 70 } },
  { key: 'cy', label: 'Centre Y', type: 'number', default: 50, min: -50, max: 150, step: 0.5, unit: '%', group: 'Layout', remix: { min: 30, max: 70 } },
  { key: 'innerR', label: 'Inner radius', type: 'number', default: 8, min: 0, max: 200, step: 0.25, unit: '%', group: 'Layout', remix: { min: 0, max: 20 } },
  { key: 'outerR', label: 'Outer radius', type: 'number', default: 48, min: 0.5, max: 300, step: 0.25, unit: '%', group: 'Layout', remix: { min: 35, max: 80 } },
  { key: 'count', label: 'Repetitions', type: 'int', default: 12, min: 1, max: 400, step: 1, group: 'Layout', remix: { min: 6, max: 48 } },
  { key: 'rings', label: 'Rings', type: 'int', default: 3, min: 1, max: 24, step: 1, group: 'Layout', remix: { min: 1, max: 6 }, visibleWhen: only('radial-segments', 'circular-repetition') },
  { key: 'sides', label: 'Sides', type: 'int', default: 6, min: 3, max: 24, step: 1, group: 'Layout', remix: { min: 3, max: 12 }, visibleWhen: only('concentric-polygons') },
  { key: 'spacingCurve', label: 'Radial spacing curve', type: 'number', default: 1, min: 0.2, max: 4, step: 0.05, group: 'Layout', remix: { min: 0.6, max: 2.2 }, visibleWhen: only('concentric-circles', 'concentric-polygons', 'ripples') },
  { key: 'angularSpacing', label: 'Angular spacing', type: 'angle', default: 4, min: 0, max: 90, step: 0.25, unit: '°', group: 'Layout', remix: { min: 0, max: 8 }, visibleWhen: only('radial-segments') },
  { key: 'radialGap', label: 'Radial gap', type: 'number', default: 1, min: 0, max: 30, step: 0.1, unit: '%', group: 'Layout', remix: { min: 0.4, max: 3 }, visibleWhen: only('radial-segments') },
  { key: 'segmentWidth', label: 'Segment width', type: 'angle', default: 14, min: 1, max: 180, step: 0.5, unit: '°', group: 'Layout', remix: { min: 6, max: 30 }, visibleWhen: only('rotational-symmetry') },
  { key: 'twist', label: 'Twist', type: 'angle', default: 0, min: -180, max: 180, step: 0.5, unit: '°', group: 'Layout', remix: { min: -30, max: 30 }, visibleWhen: only('concentric-polygons', 'rotational-symmetry') },
  { key: 'mirror', label: 'Mirror', type: 'bool', default: false, group: 'Layout', visibleWhen: only('rotational-symmetry') },
  { key: 'motif', label: 'Motif', type: 'enum', default: 'circle', group: 'Shape', options: [{ value: 'circle', label: 'Circle' }, { value: 'square', label: 'Square' }, { value: 'triangle', label: 'Triangle' }, { value: 'diamond', label: 'Diamond' }, { value: 'bar', label: 'Bar' }], remix: { options: ['circle', 'square', 'triangle', 'diamond', 'bar'] }, visibleWhen: only('circular-repetition') },
  { key: 'motifSize', label: 'Motif size', type: 'number', default: 4, min: 0.2, max: 40, step: 0.1, unit: '%', group: 'Shape', remix: { min: 2, max: 8 }, visibleWhen: only('circular-repetition') },
  { key: 'orient', label: 'Orientation', type: 'enum', default: 'radial', group: 'Shape', options: [{ value: 'radial', label: 'Radial' }, { value: 'upright', label: 'Upright' }], visibleWhen: only('circular-repetition') },
  { key: 'render', label: 'Render', type: 'enum', default: 'stroke', group: 'Shape', options: [{ value: 'stroke', label: 'Stroke' }, { value: 'fill', label: 'Fill' }], visibleWhen: only('concentric-circles', 'concentric-polygons') },
  { key: 'strokeWidth', label: 'Stroke thickness', type: 'number', default: 0.4, min: 0.02, max: 10, step: 0.02, unit: '%', group: 'Shape', remix: { min: 0.2, max: 1.2 } },
  { key: 'taper', label: 'Stroke taper', type: 'number', default: 0.8, min: 0, max: 1, step: 0.01, group: 'Shape', remix: { min: 0, max: 0.9 }, visibleWhen: only('ripples') },
  { key: 'cap', label: 'Stroke caps', type: 'enum', default: 'round', group: 'Shape', options: [{ value: 'butt', label: 'Butt' }, { value: 'round', label: 'Round' }, { value: 'square', label: 'Square' }], visibleWhen: only('radial-burst') },
  { key: 'rotation', label: 'Rotation', type: 'angle', default: 0, min: -360, max: 360, step: 0.25, unit: '°', group: 'Transform', remix: { min: 0, max: 180 } },
];

function ngon(cx, cy, r, sides, rot) {
  return Array.from({ length: sides }, (_, i) => [cx + r * Math.cos(rot + (TAU * i) / sides), cy + r * Math.sin(rot + (TAU * i) / sides)]);
}

function annulus(cx, cy, ro, ri) {
  const pb = new PathBuilder().arc(cx, cy, ro, 0, TAU).close();
  if (ri > 1e-9) pb.moveTo(cx + ri, cy).arc(cx, cy, ri, 0, -TAU).close();
  return pb;
}

function polyRing(cx, cy, ro, ri, sides, rot, twist) {
  const pb = new PathBuilder();
  const outer = ngon(cx, cy, ro, sides, rot);
  pb.moveTo(...outer[0]);
  outer.slice(1).forEach((p) => pb.lineTo(...p));
  pb.close();
  if (ri > 1e-9) {
    const inner = ngon(cx, cy, ri, sides, rot + twist).reverse();
    pb.moveTo(...inner[0]);
    inner.slice(1).forEach((p) => pb.lineTo(...p));
    pb.close();
  }
  return pb;
}

function generate({ params: p, style, frame }) {
  const S = shortSide(frame);
  const cx = (frame.w * p.cx) / 100, cy = (frame.h * p.cy) / 100;
  const r0 = (S * p.innerR) / 100, r1 = Math.max(r0 + 1e-6, (S * p.outerR) / 100);
  const rot = p.rotation * DEG;
  const sw = (S * p.strokeWidth) / 100;
  const nodes = [];
  let seq = 0;
  const add = (n) => nodes.push(n);

  switch (style) {
    case 'concentric-circles': {
      const rs = radii(p.count, r0, r1, p.spacingCurve);
      if (p.render === 'stroke') {
        rs.forEach((r, k) => add(circle(cx, cy, r, { id: `ring:${k}`, seq: seq++, group: `ring${k}`, kind: 'stroke', strokeWidth: sw })));
      } else {
        for (let k = 0; k < rs.length; k++) {
          const ro = rs[k], ri = k === 0 ? 0 : rs[k - 1];
          if (ro - ri < 1e-9) continue;
          add(path(annulus(cx, cy, ro, ri), { id: `band:${k}`, seq: seq++, group: `ring${k}`, fillRule: 'evenodd' }));
        }
      }
      break;
    }
    case 'concentric-polygons': {
      const rs = radii(p.count, r0, r1, p.spacingCurve);
      rs.forEach((r, k) => {
        const a = rot - Math.PI / 2 + k * p.twist * DEG;
        if (p.render === 'stroke') add(polygon(ngon(cx, cy, r, p.sides, a), { id: `ring:${k}`, seq: seq++, group: `ring${k}`, kind: 'stroke', strokeWidth: sw, join: 'miter' }));
        else if (k > 0) add(path(polyRing(cx, cy, r, rs[k - 1], p.sides, a, -p.twist * DEG), { id: `band:${k}`, seq: seq++, group: `ring${k}`, fillRule: 'evenodd' }));
      });
      break;
    }
    case 'radial-burst': {
      for (let i = 0; i < p.count; i++) {
        const a = rot + (TAU * i) / p.count;
        add(line(cx + r0 * Math.cos(a), cy + r0 * Math.sin(a), cx + r1 * Math.cos(a), cy + r1 * Math.sin(a), { id: `ray:${i}`, seq: seq++, kind: 'stroke', strokeWidth: sw, cap: p.cap }));
      }
      break;
    }
    case 'ripples': {
      const rs = radii(p.count, r0, r1, p.spacingCurve);
      rs.forEach((r, k) => {
        const t = rs.length === 1 ? 0 : k / (rs.length - 1);
        add(circle(cx, cy, r, { id: `ripple:${k}`, seq: seq++, group: `ring${k}`, kind: 'stroke', strokeWidth: Math.max(sw * (1 - p.taper * t), sw * 0.02) }));
      });
      break;
    }
    case 'radial-segments': {
      const gapA = p.angularSpacing * DEG;
      const gapR = (S * p.radialGap) / 100;
      const span = r1 - r0;
      const bandH = (span - gapR * (p.rings - 1)) / p.rings;
      if (bandH <= 0) break;
      const step = TAU / p.count;
      for (let j = 0; j < p.rings; j++) {
        const a = r0 + j * (bandH + gapR), b = a + bandH;
        for (let i = 0; i < p.count; i++) {
          const t0 = rot + i * step + gapA / 2, t1 = rot + (i + 1) * step - gapA / 2;
          if (t1 <= t0) continue;
          const pb = new PathBuilder();
          pb.moveTo(cx + b * Math.cos(t0), cy + b * Math.sin(t0)).arc(cx, cy, b, t0, t1);
          pb.lineTo(cx + a * Math.cos(t1), cy + a * Math.sin(t1));
          if (a > 1e-9) pb.arc(cx, cy, a, t1, t0);
          pb.close();
          add(path(pb, { id: `seg:${j}:${i}`, seq: seq++, group: `ring${j}` }));
        }
      }
      break;
    }
    case 'circular-repetition': {
      const size = (S * p.motifSize) / 100;
      const rs = p.rings === 1 ? [(r0 + r1) / 2] : radii(p.rings, r0, r1, 1);
      rs.forEach((r, j) => {
        for (let i = 0; i < p.count; i++) {
          const a = rot + (TAU * i) / p.count + (j % 2 ? Math.PI / p.count : 0);
          const x = cx + r * Math.cos(a), y = cy + r * Math.sin(a);
          const o = { id: `m:${j}:${i}`, seq: seq++, group: `ring${j}` };
          const base = motifPoints(p.motif, size);
          if (!base) { add(circle(x, y, size / 2, o)); continue; }
          const ang = p.orient === 'radial' ? a + Math.PI / 2 : 0;
          const c = Math.cos(ang), s = Math.sin(ang);
          add(polygon(base.map(([u, v]) => [x + u * c - v * s, y + u * s + v * c]), o));
        }
      });
      break;
    }
    case 'rotational-symmetry': {
      const w = p.segmentWidth * DEG, tw = p.twist * DEG;
      const blade = (a0, flip) => {
        const f = flip ? -1 : 1;
        const A = (r, ang) => [cx + r * Math.cos(rot + f * ang), cy + r * Math.sin(rot + f * ang)];
        return [A(r0, 0), A(r1, tw), A(r1, tw + w), A(r0, w)];
      };
      for (let i = 0; i < p.count; i++) {
        const a = (TAU * i) / p.count;
        const rotate = (pts) => pts.map(([x, y]) => {
          const dx = x - cx, dy = y - cy, c = Math.cos(a), s = Math.sin(a);
          return [cx + dx * c - dy * s, cy + dx * s + dy * c];
        });
        add(polygon(rotate(blade(0, false)), { id: `blade:${i}`, seq: seq++, group: 'blades' }));
        if (p.mirror) add(polygon(rotate(blade(0, true)).reverse(), { id: `mirror:${i}`, seq: seq++, group: 'mirrors' }));
      }
      break;
    }
    default: throw new Error(`Unknown radial style: ${style}`);
  }

  // strokes use round caps/joins where set; rings default to butt
  return createScene(frame, [layer('artwork', nodes)]);
}

function estimate(p, style) {
  switch (style) {
    case 'radial-segments': return p.count * p.rings;
    case 'circular-repetition': return p.count * p.rings;
    case 'rotational-symmetry': return p.count * (p.mirror ? 2 : 1);
    default: return p.count;
  }
}

export default assembleEngine({ id: 'radial', label: 'Radial Geometry', version: 1, styles: STYLES, params: PARAMS, estimate, generate }, STYLE_MODULES);
