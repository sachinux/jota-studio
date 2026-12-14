// SVG serializer. Turns a PAINTED scene into one deterministic SVG string. The workspace preview and
// every export use this same string, so what you see is what you export.
//
// Output rules: presentation attributes only (no <style>, classes, filters, masks, blend modes, <use>),
// no <image>, no <text>, sRGB hex only, numbers rounded once here with fmt() at 3 decimals.
// The only exceptions are optional and opt-in: the wordmark layer (opts.wordmark), the user's own file embedded
// verbatim in its own group, and the image layer (opts.imageLayer, see image-layer.js), a raster picture with a
// blend mode, placed between the background and the artwork or above it. Without them none of this appears.

import { multiply, translate, rotate, scale, identity } from '../core/matrix.js';
import { convert } from '../core/units.js';

export function fmt(v) {
  if (!Number.isFinite(v)) throw new Error('Non-finite number in geometry');
  const r = Math.round(v * 1000) / 1000;
  return Object.is(r, -0) ? '0' : String(r);
}

const fmt6 = (v) => {
  const r = Math.round(v * 1e6) / 1e6;
  return Object.is(r, -0) ? '0' : String(r);
};

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const DEFAULT_GLOBAL = { posX: 0, posY: 0, scale: 1, rotation: 0, opacity: 1, crop: true };

/** Global composition transform about the artboard centre. Position is a percentage of the artboard. */
export function globalMatrix(frame, g) {
  const cx = frame.w / 2, cy = frame.h / 2;
  let m = identity();
  m = multiply(translate((g.posX / 100) * frame.w, (g.posY / 100) * frame.h), m);
  m = multiply(m, multiply(translate(cx, cy), multiply(rotate(g.rotation), multiply(scale(g.scale), translate(-cx, -cy)))));
  return m;
}

function pathData(cmds) {
  return cmds.map((c) => {
    switch (c[0]) {
      case 'M': case 'L': return `${c[0]}${fmt(c[1])} ${fmt(c[2])}`;
      case 'C': return `C${fmt(c[1])} ${fmt(c[2])} ${fmt(c[3])} ${fmt(c[4])} ${fmt(c[5])} ${fmt(c[6])}`;
      case 'A': return `A${fmt(c[1])} ${fmt(c[2])} ${fmt(c[3])} ${c[4]} ${c[5]} ${fmt(c[6])} ${fmt(c[7])}`;
      case 'Z': return 'Z';
      default: throw new Error(`Unknown path command ${c[0]}`);
    }
  }).join('');
}

const pts = (points) => points.map((p) => `${fmt(p[0])},${fmt(p[1])}`).join(' ');

function paintAttrs(n) {
  const { fill, stroke } = n.paint;
  const a = [];
  a.push(`fill="${fill ? fill.hex : 'none'}"`);
  if (fill && fill.opacity < 1) a.push(`fill-opacity="${fmt6(fill.opacity)}"`);
  if (stroke) {
    a.push(`stroke="${stroke.hex}"`, `stroke-width="${fmt(n.style.strokeWidth)}"`);
    if (stroke.opacity < 1) a.push(`stroke-opacity="${fmt6(stroke.opacity)}"`);
    if (n.style.cap !== 'butt') a.push(`stroke-linecap="${n.style.cap}"`);
    if (n.style.join !== 'miter') a.push(`stroke-linejoin="${n.style.join}"`);
    else if (n.style.miterLimit !== 4) a.push(`stroke-miterlimit="${fmt(n.style.miterLimit)}"`);
  }
  if (n.style.fillRule === 'evenodd') a.push('fill-rule="evenodd"');
  return a.join(' ');
}

function nodeSvg(n, ids) {
  const id = ids && n.hints.id ? ` id="${esc(String(n.hints.id).replace(/[^A-Za-z0-9_.:-]/g, '_'))}"` : '';
  const p = paintAttrs(n);
  switch (n.type) {
    case 'circle': return `<circle${id} cx="${fmt(n.cx)}" cy="${fmt(n.cy)}" r="${fmt(n.r)}" ${p}/>`;
    case 'rect': return `<rect${id} x="${fmt(n.x)}" y="${fmt(n.y)}" width="${fmt(n.w)}" height="${fmt(n.h)}"${n.rx ? ` rx="${fmt(n.rx)}"` : ''} ${p}/>`;
    case 'line': return `<line${id} x1="${fmt(n.x1)}" y1="${fmt(n.y1)}" x2="${fmt(n.x2)}" y2="${fmt(n.y2)}" ${p}/>`;
    case 'polyline': return `<polyline${id} points="${pts(n.points)}" ${p}/>`;
    case 'polygon': return `<polygon${id} points="${pts(n.points)}" ${p}/>`;
    case 'path': return `<path${id} d="${pathData(n.cmds)}" ${p}/>`;
    default: throw new Error(`Unknown node type ${n.type}`);
  }
}

/**
 * @param painted   { w, h, unit, layers:[{id,nodes}], background }
 * @param opts      { artboard:{w,h,unit}, global, bleed (in frame units), title, nodeIds, wordmark, imageLayer }
 *                  imageLayer = { order:'above'|'below', markup, isolate } from imageLayerMarkup()
 */
export function serialize(painted, opts = {}) {
  const frame = { w: painted.w, h: painted.h, unit: painted.unit };
  const g = { ...DEFAULT_GLOBAL, ...(opts.global ?? {}) };
  const bleed = opts.bleed ?? 0;
  const artboard = opts.artboard ?? { w: frame.w, h: frame.h, unit: frame.unit };
  const vbX = -bleed, vbY = -bleed, vbW = frame.w + 2 * bleed, vbH = frame.h + 2 * bleed;

  // physical size attributes use the artboard's own unit; px artboards stay unitless
  const k = artboard.unit === 'px' ? 1 : convert(1, frame.unit, artboard.unit);
  const sizeOf = (v) => (artboard.unit === 'px' ? fmt(v) : `${fmt(v * k)}${artboard.unit}`);

  const m = globalMatrix(frame, g);
  const identityM = m.every((v, i) => Math.abs(v - [1, 0, 0, 1, 0, 0][i]) < 1e-12);
  const transform = identityM ? '' : ` transform="matrix(${m.map(fmt6).join(' ')})"`;
  const opacity = g.opacity < 1 ? ` opacity="${fmt6(g.opacity)}"` : '';

  const il = opts.imageLayer ?? null;
  const out = [];
  // a blended layer needs its own isolated group, so it composites with this file's content and nothing outside it
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${sizeOf(vbW)}" height="${sizeOf(vbH)}" viewBox="${fmt(vbX)} ${fmt(vbY)} ${fmt(vbW)} ${fmt(vbH)}"${il?.isolate ? ' style="isolation:isolate"' : ''}>`);
  out.push(`<title>${esc(opts.title ?? 'JOTA Visual Studio')}</title>`);
  if (g.crop) out.push(`<defs><clipPath id="jota-crop"><rect x="${fmt(vbX)}" y="${fmt(vbY)}" width="${fmt(vbW)}" height="${fmt(vbH)}"/></clipPath></defs>`);
  if (painted.background) out.push(`<g id="background"><rect x="${fmt(vbX)}" y="${fmt(vbY)}" width="${fmt(vbW)}" height="${fmt(vbH)}" fill="${painted.background}"/></g>`);
  if (il && il.order === 'below') out.push(il.markup);
  out.push(g.crop ? '<g id="artwork-crop" clip-path="url(#jota-crop)">' : '<g id="artwork-crop">');
  out.push(`<g id="artwork"${transform}${opacity}>`);
  for (const l of painted.layers) {
    out.push(`<g id="layer-${esc(l.id)}">`);
    for (const n of l.nodes) out.push(nodeSvg(n, !!opts.nodeIds));
    out.push('</g>');
  }
  out.push('</g></g>');
  if (il && il.order !== 'below') out.push(il.markup);
  if (opts.wordmark) out.push(opts.wordmark);
  out.push('</svg>');
  return out.join('\n');
}
