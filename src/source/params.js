// Source remix parameters. One flat descriptor list (the UI is generated from it, like every other
// parameter list), plus the mode table. `srcMode` and `srcKind` are injected into the values when
// visibility is evaluated, so a parameter is shown only for the modes that use it.

import { defaultsOf, validateParams } from '../core/schema.js';

export const SOURCE_KINDS = ['procedural', 'image', 'svg'];

export const MODES = [
  { id: 'mask', label: 'Shape mask' },
  { id: 'inverse', label: 'Inverse mask' },
  { id: 'luminance', label: 'Luminance mapping' },
  { id: 'colour', label: 'Colour mapping' },
  { id: 'displace', label: 'Geometry displacement' },
  { id: 'symbol', label: 'Symbol repetition' },
  { id: 'overlay', label: 'Overlay' },
];

const is = (...ids) => (v) => ids.includes(v.srcMode);
const num = (key, label, def, min, max, step, extra = {}) => ({ key, label, type: 'number', default: def, min, max, step, ...extra });
const enm = (key, label, def, options, extra = {}) => ({ key, label, type: 'enum', default: def, options: options.map(([value, l]) => ({ value, label: l })), ...extra });

export const SOURCE_PARAMS = [
  // placement
  num('sScale', 'Source scale', 100, 10, 500, 1, { unit: '%', group: 'Placement' }),
  num('sX', 'Source X', 0, -100, 100, 0.5, { unit: '%', group: 'Placement' }),
  num('sY', 'Source Y', 0, -100, 100, 0.5, { unit: '%', group: 'Placement' }),
  { key: 'sRotation', label: 'Source rotation', type: 'angle', default: 0, min: -180, max: 180, step: 0.5, unit: '°', group: 'Placement' },
  { key: 'sAspect', label: 'Preserve aspect ratio', type: 'bool', default: true, group: 'Placement' },
  // tone and sampling
  num('sBrightness', 'Brightness', 0, -100, 100, 1, { group: 'Tone' }),
  num('sContrast', 'Contrast', 0, -100, 100, 1, { group: 'Tone' }),
  { key: 'sInvert', label: 'Invert', type: 'bool', default: false, group: 'Tone' },
  num('sThreshold', 'Threshold', 50, 0, 100, 1, { unit: '%', group: 'Tone', visibleWhen: is('mask', 'inverse', 'symbol') }),
  { key: 'sResolution', label: 'Sampling resolution', type: 'int', default: 96, min: 8, max: 512, step: 1, group: 'Tone' },
  // remix
  num('sIntensity', 'Remix intensity', 100, 0, 100, 1, { unit: '%', group: 'Remix', visibleWhen: is('mask', 'inverse', 'luminance', 'colour', 'displace', 'symbol') }),
  num('sDensity', 'Geometry density', 100, 0, 100, 1, { unit: '%', group: 'Remix', visibleWhen: is('mask', 'inverse', 'luminance', 'symbol') }),
  num('sMin', 'Minimum element size', 10, 0, 300, 1, { unit: '%', group: 'Remix', visibleWhen: is('luminance', 'symbol') }),
  num('sMax', 'Maximum element size', 100, 0, 500, 1, { unit: '%', group: 'Remix', visibleWhen: is('luminance', 'symbol') }),
  enm('sMaskBy', 'Mask from', 'auto', [['auto', 'Auto'], ['alpha', 'Transparency'], ['luminance', 'Brightness']], { group: 'Remix', visibleWhen: is('mask', 'inverse', 'symbol') }),
  enm('sTest', 'Element test', 'centre', [['centre', 'Centre point'], ['whole', 'Whole element']], { group: 'Remix', visibleWhen: is('mask', 'inverse') }),
  enm('sColours', 'Colours', 'original', [['original', 'Original'], ['palette', 'Palette']], { group: 'Remix', visibleWhen: is('colour', 'symbol', 'overlay') }),
  num('sAmount', 'Displacement', 4, 0, 25, 0.1, { unit: '%', group: 'Remix', visibleWhen: is('displace') }),
  enm('sDirection', 'Direction', 'gradient', [['gradient', 'Follow edges'], ['angle', 'Fixed angle']], { group: 'Remix', visibleWhen: is('displace') }),
  { key: 'sAngle', label: 'Angle', type: 'angle', default: 0, min: -180, max: 180, step: 0.5, unit: '°', group: 'Remix', visibleWhen: (v) => v.srcMode === 'displace' && v.sDirection === 'angle' },
  enm('sWarp', 'Displace', 'warp', [['warp', 'Geometry'], ['move', 'Whole elements']], { group: 'Remix', visibleWhen: is('displace') }),
  num('sSymbolSize', 'Symbol size', 6, 1, 40, 0.1, { unit: '%', group: 'Remix', visibleWhen: is('symbol') }),
  enm('sOrder', 'Source layer', 'below', [['below', 'Below'], ['above', 'Above']], { group: 'Remix', visibleWhen: is('overlay') }),
  { key: 'sSeed', label: 'Remix seed', type: 'int', default: 1, min: 0, max: 99999, step: 1, group: 'Remix', visibleWhen: is('mask', 'inverse', 'luminance', 'symbol') },
];

export const SOURCE_DEFAULTS = defaultsOf(SOURCE_PARAMS);

export const MODE_NOTE = {
  mask: 'Keeps generated elements inside the source shape',
  inverse: 'Keeps generated elements outside the source shape',
  luminance: 'Source brightness sets element size',
  colour: 'Source colour paints the elements',
  displace: 'Source detail pushes the geometry',
  symbol: 'The source artwork repeats at each element',
  overlay: 'The source is drawn as editable vector shapes',
};

export function defaultSource() {
  return { kind: 'procedural', mode: 'mask', assets: { image: null, svg: null }, params: {} };
}

const clampStr = (s, n) => (typeof s === 'string' ? s.slice(0, n) : '');
const DATA_URL = /^data:(image\/(?:png|jpeg|webp|svg\+xml));base64,[A-Za-z0-9+/=]+$/;
export const sanitiseAsset = (a) => {
  if (!(a && typeof a === 'object' && typeof a.id === 'string' && /^[0-9a-f]{8,64}$/.test(a.id))) return null;
  const out = { id: a.id, name: clampStr(a.name, 160) || 'Untitled', mime: clampStr(a.mime, 60), w: Number(a.w) || 0, h: Number(a.h) || 0, bytes: Math.max(0, Number(a.bytes) || 0) };
  // an exported file may carry the original bytes; the app moves them into its asset store on load
  if (typeof a.data === 'string' && a.data.length < 30e6 && DATA_URL.test(a.data)) out.data = a.data;
  return out;
};

/** Validate untrusted source settings (from JSON). Never throws. */
export function sanitiseSource(raw) {
  const warnings = [];
  const out = defaultSource();
  if (!raw || typeof raw !== 'object') return { source: out, warnings };
  out.mode = MODES.some((m) => m.id === raw.mode) ? raw.mode : out.mode;
  out.assets = { image: sanitiseAsset(raw.assets?.image), svg: sanitiseAsset(raw.assets?.svg) };
  out.kind = SOURCE_KINDS.includes(raw.kind) ? raw.kind : 'procedural';
  if (out.kind !== 'procedural' && !out.assets[out.kind]) { warnings.push(`source: no ${out.kind} file, using procedural`); out.kind = 'procedural'; }
  const v = validateParams(SOURCE_PARAMS, raw.params ?? {});
  warnings.push(...v.warnings.map((w) => `source.${w}`));
  for (const k of Object.keys(raw.params ?? {})) if (k in v.values && v.values[k] !== SOURCE_DEFAULTS[k]) out.params[k] = v.values[k];
  return { source: out, warnings };
}

/** Full value set for the active source, with defaults filled in. */
export function sourceValues(source) {
  return { ...SOURCE_DEFAULTS, ...(source.params ?? {}) };
}
