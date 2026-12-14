// Image layer: the uploaded SOURCE image, shown as a picture and composited with the artwork by the viewer's own
// blend engine. It has no file of its own: the picture and its placement are the Source image and Source placement.
// This is the one deliberate exception to "no raster, no blend modes in the SVG": it exists only when the user
// adds an image layer, and the file then carries the ORIGINAL image bytes (as given by the host) plus the blend
// settings in two forms:
//   style="mix-blend-mode:…"                       what browsers, Inkscape and PNG export composite natively
//   data-blend-mode / data-figma-blend-mode / …    metadata so a plugin can rebuild the layer in Figma
// Everything else in the file stays editable vector geometry. Pure: no DOM, no storage.

import { fmt } from './serialize.js';
import { defaultsOf, validateParams } from '../core/schema.js';

/** The 16 standard blend modes. `id` is the CSS value; `figma` is Figma's BlendMode enum. */
export const BLEND_MODES = [
  ['normal', 'Normal', 'NORMAL'], ['multiply', 'Multiply', 'MULTIPLY'], ['screen', 'Screen', 'SCREEN'], ['overlay', 'Overlay', 'OVERLAY'],
  ['darken', 'Darken', 'DARKEN'], ['lighten', 'Lighten', 'LIGHTEN'], ['color-dodge', 'Color dodge', 'COLOR_DODGE'], ['color-burn', 'Color burn', 'COLOR_BURN'],
  ['hard-light', 'Hard light', 'HARD_LIGHT'], ['soft-light', 'Soft light', 'SOFT_LIGHT'], ['difference', 'Difference', 'DIFFERENCE'], ['exclusion', 'Exclusion', 'EXCLUSION'],
  ['hue', 'Hue', 'HUE'], ['saturation', 'Saturation', 'SATURATION'], ['color', 'Color', 'COLOR'], ['luminosity', 'Luminosity', 'LUMINOSITY'],
].map(([id, label, figma]) => ({ id, label, figma }));

export const IMAGE_LAYER_PARAMS = [
  { key: 'visible', label: 'Show image', type: 'bool', default: false, group: 'Blend' },
  { key: 'mode', label: 'Blend mode', type: 'enum', default: 'normal', options: BLEND_MODES.map((m) => ({ value: m.id, label: m.label })), group: 'Blend' },
  { key: 'opacity', label: 'Opacity', type: 'number', default: 100, min: 0, max: 100, step: 1, unit: '%', group: 'Blend' },
  { key: 'order', label: 'Stacking', type: 'enum', default: 'above', options: [{ value: 'above', label: 'Above artwork' }, { value: 'below', label: 'Below artwork' }], group: 'Blend' },
];
export const IMAGE_LAYER_DEFAULTS = defaultsOf(IMAGE_LAYER_PARAMS);

export const defaultImageLayer = () => ({ ...IMAGE_LAYER_DEFAULTS });

/** Validate untrusted settings (from JSON). Never throws. Unknown keys, including an old own asset, are dropped. */
export function sanitiseImageLayer(raw) {
  const warnings = [];
  if (!raw || typeof raw !== 'object') return { layer: defaultImageLayer(), warnings };
  const v = validateParams(IMAGE_LAYER_PARAMS, raw);
  warnings.push(...v.warnings.map((w) => `imageLayer.${w}`));
  return { layer: { ...v.values }, warnings };
}

export const blendMode = (id) => BLEND_MODES.find((m) => m.id === id) ?? BLEND_MODES[0];

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * @param layer  doc.imageLayer (blend settings)
 * @param ctx    { href, place, frame:{w,h}, bleed }  href is the image source the host supplies: a blob: URL while
 *               editing, a data: URL with the original bytes for export. place = makePlacement() of the Source image.
 * @returns { order, markup, isolate, blend }
 */
export function imageLayerMarkup(layer, { href, place, frame, bleed = 0 }) {
  const m = blendMode(layer.mode);
  const p = { x: place.cx - place.wb / 2, y: place.cy - place.hb / 2, w: place.wb, h: place.hb, cx: place.cx, cy: place.cy, rotation: (place.rot * 180) / Math.PI };
  const opacity = Math.min(1, Math.max(0, layer.opacity / 100));
  const attrs = [
    'id="image-layer"', 'data-role="image-layer"', `data-order="${layer.order}"`,
    `data-blend-mode="${m.id}"`, `data-figma-blend-mode="${m.figma}"`, `data-opacity="${fmt(opacity * 100)}"`,
  ];
  if (m.id !== 'normal') attrs.push(`style="mix-blend-mode:${m.id}"`);
  if (opacity < 1) attrs.push(`opacity="${Math.round(opacity * 1e6) / 1e6}"`);
  const rot = Math.abs(p.rotation) > 1e-9 ? ` transform="rotate(${fmt(p.rotation)} ${fmt(p.cx)} ${fmt(p.cy)})"` : '';
  const vb = { x: -bleed, y: -bleed, w: frame.w + 2 * bleed, h: frame.h + 2 * bleed };
  const markup = [
    `<g ${attrs.join(' ')}>`,
    `<defs><clipPath id="jota-image-clip"><rect x="${fmt(vb.x)}" y="${fmt(vb.y)}" width="${fmt(vb.w)}" height="${fmt(vb.h)}"/></clipPath></defs>`,
    `<g clip-path="url(#jota-image-clip)"><image x="${fmt(p.x)}" y="${fmt(p.y)}" width="${fmt(p.w)}" height="${fmt(p.h)}" preserveAspectRatio="none"${rot} href="${esc(href)}"/></g>`,
    '</g>',
  ].join('\n');
  return { order: layer.order, markup, isolate: m.id !== 'normal', blend: { mode: m.id, figma: m.figma, opacity } };
}
