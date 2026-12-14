// SVG source import. The uploaded file is never inserted into the page. This module reads it as text,
// tokenises it itself (no DOM), keeps only drawable geometry and plain colour, and returns shapes as exact
// path commands in the file's own viewBox space. Everything else (scripts, links, images, filters,
// masks, fonts, animation, external references) is dropped and reported. The original file is stored
// untouched elsewhere; this is the sanitised working copy.
//
// Colours: hex, rgb(), and the common named colours. Gradients and patterns become mid grey.
// Styles: presentation attributes, inline style, and simple `.class` rules from <style>.

import { parsePathData, cmdsToData } from './path-data.js';
import { arcToCubics } from '../core/geom/arc.js';
import { apply, determinant, isUniform, multiply, identity, translate, rotate, scale, skew } from '../core/matrix.js';

export const MAX_SVG_CHARS = 2_000_000;
const MAX_SHAPES = 20000, MAX_DEPTH = 64, MAX_ELEMENTS = 100000;

const DROP = new Set(['script', 'foreignobject', 'iframe', 'object', 'embed', 'image', 'audio', 'video', 'canvas', 'animate', 'animatemotion', 'animatetransform', 'set', 'a', 'filter', 'mask', 'clippath', 'font', 'text', 'tspan', 'textpath', 'marker', 'symbol', 'use', 'pattern', 'switch']);
const SKIP_QUIET = new Set(['title', 'desc', 'metadata', 'defs', 'lineargradient', 'radialgradient', 'stop', 'style', 'namedview', 'sodipodi:namedview']);
const SHAPES = new Set(['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon']);

const NAMED = { black: '#000000', white: '#FFFFFF', red: '#FF0000', green: '#008000', lime: '#00FF00', blue: '#0000FF', yellow: '#FFFF00', cyan: '#00FFFF', aqua: '#00FFFF', magenta: '#FF00FF', fuchsia: '#FF00FF', gray: '#808080', grey: '#808080', silver: '#C0C0C0', maroon: '#800000', olive: '#808000', navy: '#000080', teal: '#008080', purple: '#800080', orange: '#FFA500', pink: '#FFC0CB', brown: '#A52A2A', gold: '#FFD700', darkgray: '#A9A9A9', darkgrey: '#A9A9A9', lightgray: '#D3D3D3', lightgrey: '#D3D3D3', transparent: null };

/* ---------- XML subset tokenizer ---------- */

const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (m, e) => {
  const l = e.toLowerCase();
  if (l === 'amp') return '&'; if (l === 'lt') return '<'; if (l === 'gt') return '>'; if (l === 'quot') return '"'; if (l === 'apos') return "'";
  const n = l[1] === 'x' ? parseInt(l.slice(2), 16) : parseInt(l.slice(1), 10);
  return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : '';
});

const ATTR = /([A-Za-z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

/** @returns {{ root, error }} tree of { tag, attrs, kids, text } */
export function parseXml(src) {
  if (/<!DOCTYPE|<!ENTITY/i.test(src)) return { root: null, error: 'Files with a DOCTYPE or entity definitions are not accepted' };
  const re = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<\/\s*([\w:.-]+)\s*>|<([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  const stack = [{ tag: '#doc', attrs: {}, kids: [], text: '' }];
  let count = 0, m;
  while ((m = re.exec(src))) {
    const top = stack[stack.length - 1];
    if (m[1] !== undefined) top.text += m[1];
    else if (m[2] !== undefined) {
      if (stack.length < 2 || top.tag !== m[2].toLowerCase()) return { root: null, error: 'Not well-formed: mismatched closing tag' };
      stack.pop();
    } else if (m[3] !== undefined) {
      if (++count > MAX_ELEMENTS) return { root: null, error: 'File has too many elements' };
      const attrs = {};
      for (const a of m[4].matchAll(ATTR)) attrs[a[1]] = decode(a[2] ?? a[3]);
      const el = { tag: m[3].toLowerCase(), attrs, kids: [], text: '' };
      top.kids.push(el);
      if (!m[5]) { stack.push(el); if (stack.length > MAX_DEPTH + 2) return { root: null, error: 'File is nested too deeply' }; }
    } else if (m[6] !== undefined) top.text += decode(m[6]);
  }
  if (stack.length !== 1) return { root: null, error: 'Not well-formed: unclosed element' };
  const root = stack[0].kids.find((k) => k.tag === 'svg');
  if (!root) return { root: null, error: 'No svg root element' };
  return { root, error: null };
}

/* ---------- styles ---------- */

function parseDecls(text) {
  const out = {};
  for (const part of String(text).split(';')) {
    const i = part.indexOf(':');
    if (i > 0) out[part.slice(0, i).trim().toLowerCase()] = part.slice(i + 1).trim();
  }
  return out;
}

function classRules(root) {
  const rules = {};
  const walk = (el) => {
    if (el.tag === 'style') {
      const css = el.text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@[^{;]*[;{][^}]*}?/g, '');
      for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        for (const sel of m[1].split(',')) {
          const c = sel.trim().match(/^\.([\w-]+)$/);
          if (c) rules[c[1]] = { ...(rules[c[1]] ?? {}), ...parseDecls(m[2]) };
        }
      }
    }
    el.kids.forEach(walk);
  };
  walk(root);
  return rules;
}

function colour(v, warn) {
  if (v === undefined) return undefined;
  const s = String(v).trim().toLowerCase();
  if (s === '' || s === 'none') return null;
  if (s === 'currentcolor') return '#000000';
  let m = s.match(/^#([0-9a-f]{3})$/);
  if (m) return `#${[...m[1]].map((c) => c + c).join('')}`.toUpperCase();
  m = s.match(/^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/);
  if (m) return `#${m[1]}`.toUpperCase();
  m = s.match(/^rgba?\(\s*([\d.]+)(%?)\s*[,\s]\s*([\d.]+)(%?)\s*[,\s]\s*([\d.]+)(%?)/);
  if (m) {
    const ch = (a, p) => Math.max(0, Math.min(255, Math.round(p ? (Number(a) * 255) / 100 : Number(a)))).toString(16).padStart(2, '0');
    return `#${ch(m[1], m[2])}${ch(m[3], m[4])}${ch(m[5], m[6])}`.toUpperCase();
  }
  if (s.startsWith('url(')) { warn('Gradients and patterns were flattened to grey'); return '#808080'; }
  if (s in NAMED) return NAMED[s];
  warn(`Unknown colour "${s.slice(0, 20)}" was ignored`);
  return undefined;
}

/* ---------- transforms ---------- */

export function parseTransform(t) {
  let m = identity();
  if (!t) return m;
  for (const x of String(t).matchAll(/(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/g)) {
    const a = x[2].split(/[\s,]+/).filter(Boolean).map(Number);
    if (a.some((v) => !Number.isFinite(v))) continue;
    let n;
    switch (x[1]) {
      case 'matrix': n = a.length === 6 ? a : identity(); break;
      case 'translate': n = translate(a[0] ?? 0, a[1] ?? 0); break;
      case 'scale': n = scale(a[0] ?? 1, a[1] ?? a[0] ?? 1); break;
      case 'rotate': n = a.length === 3 ? multiply(translate(a[1], a[2]), multiply(rotate(a[0]), translate(-a[1], -a[2]))) : rotate(a[0] ?? 0); break;
      case 'skewX': n = skew(a[0] ?? 0, 0); break;
      default: n = skew(0, a[0] ?? 0);
    }
    m = multiply(m, n);
  }
  return m;
}

/** Apply a matrix to path commands. Similarity transforms keep arcs; others turn arcs into cubics. */
export function mapCmds(cmds, m) {
  const uni = isUniform(m), det = determinant(m), k = Math.sqrt(Math.abs(det));
  const rot = (Math.atan2(m[1], m[0]) * 180) / Math.PI;
  const out = [];
  let cx = 0, cy = 0, sx = 0, sy = 0; // current point in SOURCE space
  const P = (x, y) => apply(m, x, y);
  for (const c of cmds) {
    switch (c[0]) {
      case 'M': out.push(['M', ...P(c[1], c[2])]); cx = sx = c[1]; cy = sy = c[2]; break;
      case 'L': out.push(['L', ...P(c[1], c[2])]); cx = c[1]; cy = c[2]; break;
      case 'C': out.push(['C', ...P(c[1], c[2]), ...P(c[3], c[4]), ...P(c[5], c[6])]); cx = c[5]; cy = c[6]; break;
      case 'A':
        if (uni) out.push(['A', c[1] * k, c[2] * k, (c[3] + rot) % 360, c[4], det < 0 ? 1 - c[5] : c[5], ...P(c[6], c[7])]);
        else for (const q of arcToCubics(cx, cy, c[1], c[2], c[3], c[4], c[5], c[6], c[7])) out.push(['C', ...P(q[0], q[1]), ...P(q[2], q[3]), ...P(q[4], q[5])]);
        cx = c[6]; cy = c[7]; break;
      case 'Z': out.push(['Z']); cx = sx; cy = sy; break;
      default: break;
    }
  }
  return out;
}

/* ---------- shapes ---------- */

const n = (v, d = 0) => { const x = parseFloat(v); return Number.isFinite(x) ? x : d; };

function shapeCmds(el) {
  const a = el.attrs;
  switch (el.tag) {
    case 'path': { const p = parsePathData(a.d); return p.error ? { error: p.error } : { cmds: p.cmds }; }
    case 'rect': {
      const x = n(a.x), y = n(a.y), w = n(a.width), h = n(a.height);
      if (!(w > 0 && h > 0)) return { cmds: [] };
      let rx = a.rx !== undefined ? n(a.rx) : n(a.ry), ry = a.ry !== undefined ? n(a.ry) : rx;
      rx = Math.min(Math.max(rx, 0), w / 2); ry = Math.min(Math.max(ry, 0), h / 2);
      if (rx <= 0 || ry <= 0) return { cmds: [['M', x, y], ['L', x + w, y], ['L', x + w, y + h], ['L', x, y + h], ['Z']] };
      return { cmds: [['M', x + rx, y], ['L', x + w - rx, y], ['A', rx, ry, 0, 0, 1, x + w, y + ry], ['L', x + w, y + h - ry], ['A', rx, ry, 0, 0, 1, x + w - rx, y + h], ['L', x + rx, y + h], ['A', rx, ry, 0, 0, 1, x, y + h - ry], ['L', x, y + ry], ['A', rx, ry, 0, 0, 1, x + rx, y], ['Z']] };
    }
    case 'circle': case 'ellipse': {
      const cx = n(a.cx), cy = n(a.cy), rx = el.tag === 'circle' ? n(a.r) : n(a.rx), ry = el.tag === 'circle' ? n(a.r) : n(a.ry);
      if (!(rx > 0 && ry > 0)) return { cmds: [] };
      return { cmds: [['M', cx + rx, cy], ['A', rx, ry, 0, 1, 1, cx - rx, cy], ['A', rx, ry, 0, 1, 1, cx + rx, cy], ['Z']] };
    }
    case 'line': return { cmds: [['M', n(a.x1), n(a.y1)], ['L', n(a.x2), n(a.y2)]], lineOnly: true };
    default: { // polyline, polygon
      const v = String(a.points ?? '').split(/[\s,]+/).filter(Boolean).map(Number);
      if (v.length < 4 || v.some((x) => !Number.isFinite(x))) return { cmds: [] };
      const cmds = [];
      for (let i = 0; i + 1 < v.length; i += 2) cmds.push([i ? 'L' : 'M', v[i], v[i + 1]]);
      if (el.tag === 'polygon') cmds.push(['Z']);
      return { cmds };
    }
  }
}

function bboxOf(cmds) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (x, y) => { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; };
  let cx = 0, cy = 0;
  for (const c of cmds) {
    if (c[0] === 'A') { for (const q of arcToCubics(cx, cy, c[1], c[2], c[3], c[4], c[5], c[6], c[7])) { add(q[0], q[1]); add(q[2], q[3]); add(q[4], q[5]); } cx = c[6]; cy = c[7]; }
    else if (c[0] === 'C') { add(c[1], c[2]); add(c[3], c[4]); add(c[5], c[6]); cx = c[5]; cy = c[6]; }
    else if (c[0] === 'M' || c[0] === 'L') { add(c[1], c[2]); cx = c[1]; cy = c[2]; }
  }
  return { x0, y0, x1, y1 };
}

/**
 * @returns {{ ok: true, viewBox: {w, h}, aspect, shapes: [{ cmds, fill, stroke, strokeWidth, fillRule }], warnings, dropped }
 *          | { ok: false, error }}
 */
export function parseSvgSource(text) {
  if (typeof text !== 'string' || !text.trim()) return { ok: false, error: 'Empty file' };
  if (text.length > MAX_SVG_CHARS) return { ok: false, error: 'SVG is larger than 2 MB' };
  const { root, error } = parseXml(text);
  if (error) return { ok: false, error };

  const warnings = new Set(), dropped = {};
  const warn = (w) => warnings.add(w);
  const rules = classRules(root);
  const shapes = [];
  let tooMany = false;

  const walk = (el, inherit, m, depth) => {
    if (depth > MAX_DEPTH || tooMany) return;
    const tag = el.tag.replace(/^svg:/, '');
    if (DROP.has(tag)) { dropped[tag] = (dropped[tag] ?? 0) + 1; return; }
    if (SKIP_QUIET.has(tag)) return;
    // style resolution: attributes < class rules < inline style
    const own = { ...el.attrs };
    for (const c of String(el.attrs.class ?? '').split(/\s+/)) if (rules[c]) Object.assign(own, rules[c]);
    if (el.attrs.style) Object.assign(own, parseDecls(el.attrs.style));
    const st = { ...inherit };
    const f = colour(own.fill, warn); if (f !== undefined || own.fill === 'none') st.fill = f ?? null;
    const sk = colour(own.stroke, warn); if (sk !== undefined || own.stroke === 'none') st.stroke = sk ?? null;
    if (own['stroke-width'] !== undefined) st.strokeWidth = Math.max(0, n(own['stroke-width'], st.strokeWidth));
    if (own['fill-rule'] !== undefined) st.fillRule = own['fill-rule'] === 'evenodd' ? 'evenodd' : 'nonzero';
    if (own.display === 'none' || own.visibility === 'hidden' || own.visibility === 'collapse') return;
    if (own.opacity !== undefined || own['fill-opacity'] !== undefined || own['stroke-opacity'] !== undefined) warn('Opacity in the file was ignored');
    const mm = el.attrs.transform ? multiply(m, parseTransform(own.transform ?? el.attrs.transform)) : m;

    if (tag === 'svg' && depth > 0) { warn('Nested svg elements were treated as groups'); }
    if (SHAPES.has(tag)) {
      if (shapes.length >= MAX_SHAPES) { tooMany = true; warn(`Only the first ${MAX_SHAPES} shapes were read`); return; }
      const s = shapeCmds({ ...el, attrs: own.d !== undefined ? { ...own, d: el.attrs.d ?? own.d } : { ...el.attrs, ...own } });
      if (s.error) { warn(`A path was skipped: ${s.error}`); return; }
      if (!s.cmds.length) return;
      let fill = st.fill, stroke = st.stroke;
      if (s.lineOnly) fill = null;
      if (fill === null && stroke === null) return;
      const sc = Math.sqrt(Math.abs(determinant(mm)));
      shapes.push({ cmds: mapCmds(s.cmds, mm), fill, stroke, strokeWidth: stroke ? (st.strokeWidth ?? 1) * sc : 0, fillRule: st.fillRule ?? 'nonzero' });
      return;
    }
    if (tag === 'svg' || tag === 'g' || tag === 'defs') for (const k of el.kids) walk(k, st, mm, depth + 1);
    else if (!SKIP_QUIET.has(tag)) { dropped[tag] = (dropped[tag] ?? 0) + 1; }
  };

  const base = { fill: '#000000', stroke: null, strokeWidth: 1, fillRule: 'nonzero' };
  let vb = String(root.attrs.viewBox ?? '').trim().split(/[\s,]+/).map(Number);
  const hasVb = vb.length === 4 && vb.every(Number.isFinite) && vb[2] > 0 && vb[3] > 0;
  walk({ ...root, tag: 'svg' }, base, identity(), 0);
  if (!shapes.length) return { ok: false, error: 'No drawable shapes found (text, images, masks and external content are not supported)' };

  if (!hasVb) {
    const w = n(root.attrs.width), h = n(root.attrs.height);
    if (w > 0 && h > 0) vb = [0, 0, w, h];
    else {
      const bb = shapes.map((s) => bboxOf(s.cmds));
      vb = [Math.min(...bb.map((b) => b.x0)), Math.min(...bb.map((b) => b.y0)), 0, 0];
      vb[2] = Math.max(...bb.map((b) => b.x1)) - vb[0]; vb[3] = Math.max(...bb.map((b) => b.y1)) - vb[1];
      if (!(vb[2] > 0 && vb[3] > 0)) return { ok: false, error: 'Could not determine the artwork size' };
      warn('No viewBox: the artwork bounds were used');
    }
  }
  // move into viewBox space so the artwork occupies [0, w] x [0, h]
  const toBox = translate(-vb[0], -vb[1]);
  for (const s of shapes) s.cmds = mapCmds(s.cmds, toBox);
  for (const [k, v] of Object.entries(dropped)) warn(`${v} <${k}> element${v > 1 ? 's' : ''} removed`);
  return { ok: true, viewBox: { w: vb[2], h: vb[3] }, aspect: vb[2] / vb[3], shapes, warnings: [...warnings], dropped };
}

/** Clean markup of the sanitised shapes. Used to rasterise the source and to preview it. */
export function sanitisedMarkup(model, width = model.viewBox.w, height = model.viewBox.h) {
  const body = model.shapes.map((s) => `<path d="${cmdsToData(s.cmds)}" fill="${s.fill ?? 'none'}"${s.fill ? ` fill-rule="${s.fillRule}"` : ''}${s.stroke ? ` stroke="${s.stroke}" stroke-width="${Math.round(s.strokeWidth * 1e4) / 1e4}" stroke-linejoin="round"` : ''}/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(width)}" height="${Math.round(height)}" viewBox="0 0 ${model.viewBox.w} ${model.viewBox.h}">${body}</svg>`;
}
