// Engine 01: Geometric Grid.
//
// Rules that keep it exact:
//  - Every vertex is computed from lattice INDICES (index x pitch), never by accumulating, so
//    neighbouring cells share bit-identical coordinates and tessellations have no gaps.
//  - Lattices anchor at the artboard CENTRE with odd row counts, so keys survive resizing: a taller
//    artboard adds rows, it does not renumber them.
//  - Cell size comes from the column count along the width, so cells stay square at any aspect ratio.

import { assembleEngine } from './style-kit.js';
import STYLE_MODULES from './styles/geometric/index.js';
import { PathBuilder } from '../core/geom/path.js';
import { hash01 } from '../core/rng.js';
import { circle, polygon, rect, path, createScene, layer } from '../core/scene.js';
import { shortSide } from '../core/units.js';

const DEG = Math.PI / 180;
const SQ3 = Math.sqrt(3);

const STYLES = [
  { id: 'modular', label: 'Modular geometry', defaults: { shape: 'square', gapX: 10, gapY: 10 } },
  { id: 'checkerboard', label: 'Checkerboard', defaults: { shape: 'square', gapX: 0, gapY: 0, shapeScale: 100 } },
  { id: 'repetition', label: 'Geometric repetition', defaults: { shape: 'square', gapX: 6, gapY: 6, scaleStep: 0.8, rotationStep: 4 } },
  { id: 'tessellation', label: 'Tessellation (triangles)', defaults: { gapX: 0, cols: 8 } },
  { id: 'polygonal', label: 'Polygonal grid', defaults: { shape: 'polygon', sides: 5, gapX: 12, gapY: 12 } },
  { id: 'hexagonal', label: 'Hexagonal grid', defaults: { gapX: 6, cols: 9 } },
  { id: 'isometric', label: 'Isometric geometry', defaults: { gapX: 0, cols: 7 } },
  { id: 'bauhaus', label: 'Bauhaus composition', defaults: { cols: 8, gapX: 0, gapY: 0, symmetry: 'none', density: 100 } },
];

const only = (...ids) => (v) => ids.includes(v.style);
const not = (...ids) => (v) => !ids.includes(v.style);

const PARAMS = [
  { key: 'cols', label: 'Columns', type: 'int', default: 10, min: 1, max: 120, step: 1, group: 'Layout', remix: { min: 5, max: 24 } },
  { key: 'rows', label: 'Rows (0 = fill)', type: 'int', default: 0, min: 0, max: 241, step: 1, group: 'Layout', visibleWhen: only('modular', 'checkerboard', 'repetition', 'polygonal', 'bauhaus') },
  { key: 'shape', label: 'Primitive', type: 'enum', default: 'square', group: 'Shape', options: [{ value: 'square', label: 'Square' }, { value: 'circle', label: 'Circle' }, { value: 'triangle', label: 'Triangle' }, { value: 'diamond', label: 'Diamond' }, { value: 'polygon', label: 'Polygon' }], remix: { options: ['square', 'circle', 'triangle', 'diamond', 'polygon'] }, visibleWhen: only('modular', 'repetition', 'polygonal') },
  { key: 'sides', label: 'Polygon sides', type: 'int', default: 6, min: 3, max: 16, step: 1, group: 'Shape', remix: { min: 3, max: 8 }, visibleWhen: (v) => ['modular', 'repetition', 'polygonal'].includes(v.style) && v.shape === 'polygon' },
  { key: 'shapeScale', label: 'Shape scale', type: 'number', default: 100, min: 5, max: 200, step: 1, unit: '%', group: 'Shape', remix: { min: 60, max: 130 }, visibleWhen: not('isometric', 'tessellation', 'bauhaus', 'hexagonal') },
  { key: 'cornerRadius', label: 'Corner radius', type: 'number', default: 0, min: 0, max: 50, step: 0.5, unit: '%', group: 'Shape', remix: { min: 0, max: 30 }, visibleWhen: (v) => ['modular', 'repetition', 'checkerboard'].includes(v.style) && v.shape === 'square' },
  { key: 'rotation', label: 'Shape rotation', type: 'angle', default: 0, min: -180, max: 180, step: 0.5, unit: '°', group: 'Transform', remix: { min: 0, max: 90 }, visibleWhen: only('modular', 'repetition', 'polygonal') },
  { key: 'gapX', label: 'Horizontal spacing', type: 'number', default: 10, min: 0, max: 80, step: 0.5, unit: '%', group: 'Spacing', remix: { min: 0, max: 30 }, visibleWhen: not('bauhaus', 'checkerboard') },
  { key: 'gapY', label: 'Vertical spacing', type: 'number', default: 10, min: 0, max: 80, step: 0.5, unit: '%', group: 'Spacing', remix: { min: 0, max: 30 }, visibleWhen: only('modular', 'repetition', 'polygonal') },
  { key: 'offsetX', label: 'Grid offset X', type: 'number', default: 0, min: -1, max: 1, step: 0.01, group: 'Spacing', remix: { min: -0.5, max: 0.5 }, visibleWhen: only('modular', 'checkerboard', 'repetition', 'polygonal') },
  { key: 'offsetY', label: 'Grid offset Y', type: 'number', default: 0, min: -1, max: 1, step: 0.01, group: 'Spacing', remix: { min: -0.5, max: 0.5 }, visibleWhen: only('modular', 'checkerboard', 'repetition', 'polygonal') },
  { key: 'rowShift', label: 'Alternate row shift', type: 'number', default: 0, min: 0, max: 1, step: 0.01, group: 'Spacing', remix: { min: 0, max: 0.5 }, visibleWhen: only('modular', 'repetition', 'polygonal') },
  { key: 'scaleStep', label: 'Scale progression', type: 'number', default: 0, min: -1, max: 1, step: 0.01, group: 'Progression', remix: { min: -0.6, max: 0.6 }, visibleWhen: only('repetition') },
  { key: 'rotationStep', label: 'Rotation progression', type: 'angle', default: 0, min: -45, max: 45, step: 0.25, unit: '°/ring', group: 'Progression', remix: { min: -12, max: 12 }, visibleWhen: only('repetition') },
  { key: 'symmetry', label: 'Symmetry', type: 'enum', default: 'none', group: 'Composition', options: [{ value: 'none', label: 'None' }, { value: 'horizontal', label: 'Horizontal' }, { value: 'vertical', label: 'Vertical' }, { value: 'both', label: 'Both' }], remix: { options: ['none', 'horizontal', 'vertical', 'both'] } },
  { key: 'density', label: 'Density', type: 'number', default: 100, min: 5, max: 100, step: 1, unit: '%', group: 'Composition', remix: { min: 55, max: 100 } },
  { key: 'variation', label: 'Scale variation', type: 'number', default: 0, min: 0, max: 1, step: 0.01, group: 'Composition', remix: { min: 0, max: 0.6 }, visibleWhen: not('bauhaus', 'checkerboard', 'isometric') },
  { key: 'align', label: 'Alignment', type: 'enum', default: 'centre', group: 'Composition', options: [{ value: 'centre', label: 'Centre' }, { value: 'start', label: 'Top left' }], visibleWhen: only('modular', 'checkerboard', 'repetition', 'polygonal', 'bauhaus') },
  { key: 'seed', label: 'Seed', type: 'seed', default: 1, group: 'Composition', lockable: true },
  { key: 'render', label: 'Fill and stroke', type: 'enum', default: 'fill', group: 'Style', options: [{ value: 'fill', label: 'Fill' }, { value: 'stroke', label: 'Stroke' }, { value: 'both', label: 'Both' }], visibleWhen: not('isometric') },
  { key: 'strokeWidth', label: 'Stroke thickness', type: 'number', default: 0.3, min: 0.02, max: 8, step: 0.02, unit: '%', group: 'Style', remix: { min: 0.15, max: 1 }, visibleWhen: (v) => v.render !== 'fill' && v.style !== 'isometric' },
];

const kindOf = (r) => (r === 'fill' ? 'fill' : r === 'stroke' ? 'stroke' : 'both');

function fold(i, j, sym) {
  const fi = sym === 'horizontal' || sym === 'both' ? Math.abs(i) : i;
  const fj = sym === 'vertical' || sym === 'both' ? Math.abs(j) : j;
  return `${fi},${fj}`;
}

function shapeNode(kind, cx, cy, w, h, rotDeg, sides, cr, o) {
  const a = rotDeg * DEG;
  const rotPts = (pts) => pts.map(([x, y]) => [cx + x * Math.cos(a) - y * Math.sin(a), cy + x * Math.sin(a) + y * Math.cos(a)]);
  const hw = w / 2, hh = h / 2;
  switch (kind) {
    case 'circle': return circle(cx, cy, Math.min(hw, hh), o);
    case 'square':
      if (rotDeg === 0) return rect(cx - hw, cy - hh, w, h, { ...o, rx: (Math.min(w, h) * cr) / 100 });
      return polygon(rotPts([[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]]), o);
    case 'diamond': return polygon(rotPts([[0, -hh], [hw, 0], [0, hh], [-hw, 0]]), o);
    case 'triangle': return polygon(rotPts([[0, -hh], [hw, hh], [-hw, hh]]), o);
    default: {
      const r = Math.min(hw, hh);
      return polygon(Array.from({ length: sides }, (_, i) => {
        const t = -Math.PI / 2 + (2 * Math.PI * i) / sides;
        return rotPts([[r * Math.cos(t), r * Math.sin(t)]])[0];
      }), o);
    }
  }
}

function bauhausTile(type, orient, x, y, c, o) {
  // canonical shapes in cell [x,x+c]x[y,y+c], rotated by orient*90 degrees clockwise about the centre
  const cx = x + c / 2, cy = y + c / 2;
  const rot = (px, py) => {
    let dx = px - cx, dy = py - cy;
    for (let k = 0; k < orient; k++) [dx, dy] = [-dy, dx];
    return [cx + dx, cy + dy];
  };
  switch (type) {
    case 'square': return rect(x, y, c, c, o);
    case 'circle': return circle(cx, cy, c / 2, o);
    case 'triangle': return polygon([rot(x, y), rot(x + c, y), rot(x, y + c)], o);
    case 'quarter': {
      const pb = new PathBuilder();
      const [sx, sy] = rot(x, y);
      pb.moveTo(sx, sy);
      const [ax, ay] = rot(x + c, y);
      pb.lineTo(ax, ay);
      // arc about the pivot corner from the first leg to the second leg
      const a0 = Math.atan2(ay - sy, ax - sx);
      const [bx, by] = rot(x, y + c);
      const a1 = Math.atan2(by - sy, bx - sx);
      let d = a1 - a0;
      while (d > Math.PI) d -= 2 * Math.PI;
      while (d < -Math.PI) d += 2 * Math.PI;
      pb.arc(sx, sy, c, a0, a0 + d).close();
      return path(pb, o);
    }
    default: { // half circle, flat edge on the cell side, bulging inward
      const pb = new PathBuilder();
      const [ex, ey] = rot(cx - c / 2, y);
      const [fx, fy] = rot(cx + c / 2, y);
      const [mx, my] = rot(cx, y);
      pb.moveTo(ex, ey);
      const a0 = Math.atan2(ey - my, ex - mx);
      const [dx, dy] = rot(cx, y + c / 2);
      const mid = Math.atan2(dy - my, dx - mx);
      let d = mid - a0;
      while (d > Math.PI) d -= 2 * Math.PI;
      while (d < -Math.PI) d += 2 * Math.PI;
      pb.arc(mx, my, c / 2, a0, a0 + 2 * d);
      pb.lineTo(fx, fy).close();
      return path(pb, o);
    }
  }
}

const MIRROR = {
  corner: { x: [1, 0, 3, 2], y: [3, 2, 1, 0] },
  edge: { x: [0, 3, 2, 1], y: [2, 1, 0, 3] },
};
const BAU_TYPES = ['square', 'circle', 'quarter', 'half', 'triangle', 'quarter', 'half'];

function generate({ params: p, style, frame }) {
  const S = shortSide(frame);
  const W = frame.w, H = frame.h;
  const sw = (S * p.strokeWidth) / 100;
  const kind = style === 'isometric' ? 'fill' : kindOf(p.render);
  const nodes = [];
  let seq = 0;
  const present = (fk) => hash01(p.seed, 'grid', style, 'present', fk) * 100 < p.density;
  const common = (id, group) => ({ id, key: id, seq: seq++, group, kind, strokeWidth: kind === 'fill' ? 0 : sw, join: 'miter' });

  if (style === 'hexagonal' || style === 'isometric') {
    const R = W / (p.cols * SQ3); // circumradius so `cols` hexagons span the width
    const rowsAuto = Math.ceil(H / (1.5 * R)) + 2;
    const rows = rowsAuto % 2 === 0 ? rowsAuto + 1 : rowsAuto;
    const half = (rows - 1) / 2;
    for (let jj = -half; jj <= half; jj++) {
      const shift = Math.abs(jj) % 2 === 1 ? 0.5 : 0;
      for (let ii = -Math.floor(p.cols / 2) - 1; ii <= Math.floor(p.cols / 2) + 1; ii++) {
        const cx = W / 2 + (ii + shift + (p.cols % 2 === 0 ? 0.5 : 0)) * SQ3 * R;
        const cy = H / 2 + jj * 1.5 * R;
        const fk = fold(ii, jj, p.symmetry);
        if (!present(fk)) continue;
        const id = `c${ii}r${jj}`;
        const v = p.variation > 0 && style === 'hexagonal' ? 1 - p.variation * hash01(p.seed, 'grid', 'var', fk) : 1;
        const V = (k) => [cx + R * Math.cos((-90 + 60 * k) * DEG), cy + R * Math.sin((-90 + 60 * k) * DEG)];
        if (style === 'hexagonal') {
          const rr = R * (1 - p.gapX / 100) * v;
          const pts = Array.from({ length: 6 }, (_, k) => [cx + rr * Math.cos((-90 + 60 * k) * DEG), cy + rr * Math.sin((-90 + 60 * k) * DEG)]);
          const o = common(id, `row${jj}`);
          nodes.push(polygon(pts, o));
        } else {
          const faces = [['top', [V(5), V(0), V(1), [cx, cy]]], ['right', [[cx, cy], V(1), V(2), V(3)]], ['left', [[cx, cy], V(3), V(4), V(5)]]];
          for (const [name, pts] of faces) {
            nodes.push(polygon(pts, { id: `${id}:${name}`, key: `${id}:${name}`, seq: seq++, group: name, kind: 'fill' }));
          }
        }
      }
    }
    return createScene(frame, [layer('artwork', nodes)]);
  }

  if (style === 'tessellation') {
    const s = (2 * W) / p.cols; // triangle side
    const h = (s * SQ3) / 2;
    const B = Math.ceil(H / 2 / h) + 1;
    const P = (a, b) => [W / 2 + (a + b / 2) * s, H / 2 + b * h];
    const gap = 1 - p.gapX / 100;
    for (let b = -B; b <= B; b++) {
      const aMin = Math.floor((-W / 2) / s - b / 2) - 1, aMax = Math.ceil((W / 2) / s - b / 2) + 1;
      for (let a = aMin; a <= aMax; a++) {
        for (const up of [true, false]) {
          const tri = up ? [P(a, b), P(a + 1, b), P(a, b + 1)] : [P(a + 1, b), P(a + 1, b + 1), P(a, b + 1)];
          const fk = fold(a, b, p.symmetry);
          if (!present(fk + (up ? 'u' : 'd'))) continue;
          const cx = (tri[0][0] + tri[1][0] + tri[2][0]) / 3, cy = (tri[0][1] + tri[1][1] + tri[2][1]) / 3;
          const pts = gap === 1 ? tri : tri.map(([x, y]) => [cx + (x - cx) * gap, cy + (y - cy) * gap]);
          const id = `a${a}b${b}${up ? 'u' : 'd'}`;
          const o = common(id, up ? 'up' : 'down');
          nodes.push(polygon(pts, o));
        }
      }
    }
    return createScene(frame, [layer('artwork', nodes)]);
  }

  // square lattices
  const cell = W / p.cols;
  let R = p.rows > 0 ? p.rows : Math.ceil(H / cell);
  if (p.rows === 0 && R % 2 === 0) R += 1; // odd count keeps a row on the centre line
  const centred = p.align === 'centre';
  const ox = p.offsetX * cell, oy = p.offsetY * cell;
  const rowsHalf = (R - 1) / 2, colsHalf = (p.cols - 1) / 2;
  const dMax = Math.max(colsHalf, rowsHalf) || 1;

  for (let j = 0; j < R; j++) {
    const jj = centred ? j - rowsHalf : j;
    for (let i = 0; i < p.cols; i++) {
      const ii = centred ? i - colsHalf : i;
      const shift = (style === 'checkerboard' || style === 'bauhaus') ? 0 : (Math.abs(j - Math.floor(R / 2)) % 2 === 1 ? p.rowShift : 0);
      const cx = (centred ? W / 2 + ii * cell : (i + 0.5) * cell) + ox + shift * cell;
      const cy = (centred ? H / 2 + jj * cell : (j + 0.5) * cell) + oy;
      const fk = fold(ii, jj, p.symmetry);
      if (!present(fk)) continue;
      const id = `c${ii}r${jj}`;

      if (style === 'checkerboard') {
        const par = (((Math.round(ii + colsHalf * 2) + Math.round(jj + rowsHalf * 2)) % 2) + 2) % 2;
        if (par !== 0) continue; // only one parity is drawn; the other shows the background
        const o = common(id, 'parity');
        const sz = cell * (p.shapeScale / 100);
        nodes.push(shapeNode('square', cx, cy, sz, sz, 0, 4, p.cornerRadius, o));
        continue;
      }

      if (style === 'bauhaus') {
        const type = BAU_TYPES[Math.floor(hash01(p.seed, 'bau', 'type', fk) * BAU_TYPES.length)];
        let orient = Math.floor(hash01(p.seed, 'bau', 'orient', fk) * 4);
        const kindMap = type === 'quarter' || type === 'triangle' ? 'corner' : type === 'half' ? 'edge' : null;
        if (kindMap) {
          const mx = (p.symmetry === 'horizontal' || p.symmetry === 'both') && ii < 0;
          const my = (p.symmetry === 'vertical' || p.symmetry === 'both') && jj < 0;
          if (mx) orient = MIRROR[kindMap].x[orient];
          if (my) orient = MIRROR[kindMap].y[orient];
        }
        const o = common(id, type);
        nodes.push(bauhausTile(type, orient, cx - cell / 2, cy - cell / 2, cell, o));
        continue;
      }

      const d = Math.max(Math.abs(ii), Math.abs(jj)) / dMax;
      const prog = style === 'repetition' ? 1 - p.scaleStep * d : 1;
      const vary = 1 - p.variation * hash01(p.seed, 'grid', 'var', fk);
      const k = Math.max(0.02, prog * vary) * (p.shapeScale / 100);
      const bw = cell * (1 - p.gapX / 100) * k, bh = cell * (1 - p.gapY / 100) * k;
      const rot = p.rotation + (style === 'repetition' ? p.rotationStep * Math.round(d * dMax) : 0);
      const o = common(id, `row${jj}`);
      const shape = style === 'polygonal' ? 'polygon' : p.shape;
      nodes.push(shapeNode(shape, cx, cy, bw, bh, rot, p.sides, p.cornerRadius, o));
    }
  }
  return createScene(frame, [layer('artwork', nodes)]);
}

function estimate(p, style, frame) {
  const cell = frame.w / p.cols;
  const rows = p.rows > 0 ? p.rows : Math.ceil(frame.h / cell) + 1;
  if (style === 'tessellation') return Math.ceil((2 * p.cols * (frame.h / ((2 * frame.w) / p.cols * SQ3 / 2) + 3)) * 1.2);
  if (style === 'hexagonal') return Math.ceil((p.cols + 3) * (frame.h / (1.5 * (frame.w / (p.cols * SQ3))) + 3));
  if (style === 'isometric') return 3 * Math.ceil((p.cols + 3) * (frame.h / (1.5 * (frame.w / (p.cols * SQ3))) + 3));
  return p.cols * rows;
}

export default assembleEngine({ id: 'geometric', label: 'Geometric Grid', version: 1, styles: STYLES, params: PARAMS, estimate, generate }, STYLE_MODULES);
