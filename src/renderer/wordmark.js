// Wordmark layer. The artwork is stored VERBATIM and never rewritten: no recolouring, no path edits,
// no stretching. The only things this module builds are a wrapper (position, uniform size) and a
// validator that rejects anything unsafe rather than "cleaning" it.
//
// Pure string work, no DOM. The browser import path adds a DOMParser well-formedness check on top.

import { fmt } from './serialize.js';

export const MAX_WORDMARK_BYTES = 200000;
export const RESERVED_IDS = ['jota-crop', 'artwork', 'artwork-crop', 'background', 'wordmark'];

const FORBIDDEN = [
  [/<script\b/i, 'script'], [/<foreignObject\b/i, 'foreignObject'], [/<image\b/i, 'image'], [/<style\b/i, 'style'],
  [/<iframe\b/i, 'iframe'], [/<object\b/i, 'object'], [/<embed\b/i, 'embed'], [/<a[\s>]/i, 'link'],
  [/<animate/i, 'animation'], [/<set\b/i, 'animation'], [/<!DOCTYPE/i, 'DOCTYPE'], [/<!ENTITY/i, 'entity'],
  [/<\?(?!xml\s)/i, 'processing instruction'], [/\son[a-z]+\s*=/i, 'event handler'],
  [/javascript:/i, 'javascript URL'], [/\bdata:/i, 'data URL'],
];

const ROOT_RE = /<svg\b((?:[^>"']|"[^"]*"|'[^']*')*)>/gi;
const ATTR_RE = /([A-Za-z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

const esc = (s) => String(s).replace(/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);)/gi, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

function attrsOf(text) {
  const out = [];
  for (const m of text.matchAll(ATTR_RE)) out.push([m[1], m[2] ?? m[3]]);
  return out;
}

/**
 * @returns {{ ok: true, viewBox: {x,y,w,h}, aspect: number, inner: string, carried: [string,string][], ids: string[] }
 *         | { ok: false, error: string }}
 */
export function parseWordmark(source) {
  if (typeof source !== 'string' || !source.trim()) return { ok: false, error: 'Empty file' };
  if (source.length > MAX_WORDMARK_BYTES) return { ok: false, error: 'Wordmark is larger than 200 KB' };
  for (const [re, what] of FORBIDDEN) if (re.test(source)) return { ok: false, error: `Not allowed in a wordmark: ${what}` };

  const roots = [...source.matchAll(ROOT_RE)];
  if (roots.length !== 1) return { ok: false, error: roots.length ? 'Nested svg elements are not supported' : 'No svg root element' };
  const root = roots[0];
  const close = source.lastIndexOf('</svg>');
  if (close < root.index + root[0].length) return { ok: false, error: 'Missing closing svg tag' };
  const inner = source.slice(root.index + root[0].length, close);
  const attrs = attrsOf(root[1]);
  const get = (n) => attrs.find(([k]) => k === n)?.[1];

  let vb = get('viewBox')?.trim().split(/[\s,]+/).map(Number);
  if (!vb || vb.length !== 4) {
    const w = parseFloat(get('width')), h = parseFloat(get('height'));
    vb = Number.isFinite(w) && Number.isFinite(h) ? [0, 0, w, h] : null;
  }
  if (!vb || vb.some((v) => !Number.isFinite(v)) || vb[2] <= 0 || vb[3] <= 0) return { ok: false, error: 'No usable viewBox' };

  // references may only point inside the file
  for (const m of inner.matchAll(/(?:xlink:)?href\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
    const v = m[1] ?? m[2];
    if (!v.startsWith('#')) return { ok: false, error: 'External reference found' };
  }
  for (const m of source.matchAll(/url\(\s*['"]?([^)'"]*)/gi)) {
    if (!m[1].startsWith('#')) return { ok: false, error: 'External reference found' };
  }
  const ids = [...inner.matchAll(/\sid\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map((m) => m[1] ?? m[2]);
  if (new Set(ids).size !== ids.length) return { ok: false, error: 'Duplicate ids in file' };
  const clash = ids.find((i) => RESERVED_IDS.includes(i));
  if (clash) return { ok: false, error: `Id "${clash}" is reserved` };
  for (const m of inner.matchAll(/(?:xlink:)?href\s*=\s*["']#([^"']*)/gi)) {
    if (!ids.includes(m[1])) return { ok: false, error: `Reference to missing id "${m[1]}"` };
  }

  // root attributes (fill, namespaces) carry over so inherited paint behaves exactly as in the source
  const drop = new Set(['width', 'height', 'viewBox', 'x', 'y', 'xmlns', 'preserveAspectRatio', 'id', 'style', 'class', 'transform']);
  const carried = attrs.filter(([k]) => !drop.has(k) && !/^on/i.test(k));
  return { ok: true, viewBox: { x: vb[0], y: vb[1], w: vb[2], h: vb[3] }, aspect: vb[3] / vb[2], inner, carried, ids };
}

export const clampPlacement = (p) => ({
  x: Math.min(100, Math.max(0, Number.isFinite(p.x) ? p.x : 50)),
  y: Math.min(100, Math.max(0, Number.isFinite(p.y) ? p.y : 50)),
  scale: Math.min(100, Math.max(2, Number.isFinite(p.scale) ? p.scale : 30)),
});

/**
 * Wrapper markup. Position is the logo CENTRE as % of the artboard; size is its WIDTH as % of the
 * artboard width. Height follows the file aspect ratio, so scaling is always uniform.
 */
export function wordmarkMarkup(parsed, placement, frame) {
  const p = clampPlacement(placement);
  const w = (p.scale / 100) * frame.w;
  const hgt = w * parsed.aspect;
  const x = (p.x / 100) * frame.w - w / 2;
  const y = (p.y / 100) * frame.h - hgt / 2;
  const vb = parsed.viewBox;
  const carried = parsed.carried.map(([k, v]) => ` ${k}="${esc(v)}"`).join('');
  return `<g id="wordmark"><svg x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(hgt)}" viewBox="${vb.x} ${vb.y} ${vb.w} ${vb.h}"${carried}>${parsed.inner}</svg></g>`;
}
