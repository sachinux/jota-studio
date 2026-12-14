// The document: everything that defines a design. Serialises to the portable JSON config.
// Same document (and algorithm versions) => byte-identical SVG.

import { validateParams } from '../core/schema.js';
import { UNITS, DIGITAL_PRESETS, PRINT_PRESETS, convert } from '../core/units.js';
import { ENGINES, getEngine, getStyle } from '../engines/index.js';
import { createColourState, sanitiseColourState } from '../colour/colour-state.js';
import { ALGORITHM_VERSION } from '../colour/seeded-random.js';
import { parseWordmark, clampPlacement } from '../renderer/wordmark.js';
import { defaultSource, sanitiseSource } from '../source/params.js';
import { defaultImageLayer, sanitiseImageLayer } from '../renderer/image-layer.js';

export const DOC_SCHEMA_VERSION = 2;

export const GLOBAL_PARAMS = [
  { key: 'posX', label: 'Horizontal position', type: 'number', default: 0, min: -100, max: 100, step: 0.1, unit: '%' },
  { key: 'posY', label: 'Vertical position', type: 'number', default: 0, min: -100, max: 100, step: 0.1, unit: '%' },
  { key: 'scale', label: 'Scale', type: 'number', default: 1, min: 0.1, max: 8, step: 0.01, unit: '×' },
  { key: 'rotation', label: 'Rotation', type: 'angle', default: 0, min: -360, max: 360, step: 0.1, unit: '°' },
  { key: 'opacity', label: 'Opacity', type: 'number', default: 1, min: 0, max: 1, step: 0.01 },
  { key: 'crop', label: 'Crop to artboard', type: 'bool', default: true },
];

export const LOGO_PARAMS = [
  { key: 'x', label: 'Wordmark X', type: 'number', default: 50, min: 0, max: 100, step: 0.1, unit: '%' },
  { key: 'y', label: 'Wordmark Y', type: 'number', default: 50, min: 0, max: 100, step: 0.1, unit: '%' },
  { key: 'scale', label: 'Wordmark width', type: 'number', default: 30, min: 2, max: 100, step: 0.1, unit: '%' },
];

/** brand = { wordmark: string|null }  the bundled wordmark file text, supplied by the host */
export function createDefaultDoc(registry, defaults, brand = {}) {
  return {
    schemaVersion: DOC_SCHEMA_VERSION,
    algorithmVersion: ALGORITHM_VERSION,
    project: { name: 'Untitled' },
    artboard: { w: 1080, h: 1080, unit: 'px', preset: 'square' },
    bleed: 0,
    safe: 0,
    global: Object.fromEntries(GLOBAL_PARAMS.map((p) => [p.key, p.default])),
    engine: { id: ENGINES[0].id, style: ENGINES[0].styles[0].id, params: {} },
    locks: {},
    logo: { enabled: false, x: 50, y: 50, scale: 30, source: brand.wordmark ?? null },
    colour: createColourState(registry, defaults),
    source: defaultSource(),
    imageLayer: defaultImageLayer(),
  };
}

export function presetList() {
  return [...DIGITAL_PRESETS.map((p) => ({ ...p, kind: 'digital' })), ...PRINT_PRESETS.map((p) => ({ ...p, kind: 'print' }))];
}

/** Change artboard unit, keeping the physical size (px at 96 dpi). */
export function changeUnit(doc, unit) {
  if (!UNITS.includes(unit) || unit === doc.artboard.unit) return doc;
  const k = (v) => Math.round(convert(v, doc.artboard.unit, unit) * 1e4) / 1e4;
  return { ...doc, artboard: { ...doc.artboard, unit, w: k(doc.artboard.w), h: k(doc.artboard.h), preset: 'custom' }, bleed: k(doc.bleed), safe: k(doc.safe) };
}

export function serializeDoc(doc) {
  return JSON.stringify(doc, null, 2);
}

/**
 * Validate and migrate untrusted JSON. Never throws. Bad fields fall back to defaults and are reported.
 * @returns {{ ok: boolean, doc?, warnings: string[], error?: string }}
 */
export function parseDoc(text, registry, defaults, brand = {}) {
  let raw;
  try { raw = typeof text === 'string' ? JSON.parse(text) : text; } catch { return { ok: false, error: 'Not valid JSON', warnings: [] }; }
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'Not a configuration', warnings: [] };
  if (typeof raw.schemaVersion !== 'number') return { ok: false, error: 'Missing schemaVersion', warnings: [] };
  if (raw.schemaVersion > DOC_SCHEMA_VERSION) return { ok: false, error: `Schema version ${raw.schemaVersion} is newer than this app supports (${DOC_SCHEMA_VERSION})`, warnings: [] };

  const warnings = [];
  const base = createDefaultDoc(registry, defaults, brand);
  const doc = { ...base, schemaVersion: DOC_SCHEMA_VERSION };

  doc.project = { name: typeof raw.project?.name === 'string' && raw.project.name.trim() ? raw.project.name.slice(0, 120) : base.project.name };

  const a = raw.artboard ?? {};
  const num = (v, lo, hi, d) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : d);
  const unit = UNITS.includes(a.unit) ? a.unit : (warnings.push('artboard.unit invalid, using px'), 'px');
  doc.artboard = { unit, w: num(a.w, 0.1, 100000, 1080), h: num(a.h, 0.1, 100000, 1080), preset: typeof a.preset === 'string' ? a.preset : 'custom' };
  doc.bleed = num(raw.bleed, 0, 1000, 0);
  doc.safe = num(raw.safe, 0, 1000, 0);

  const g = validateParams(GLOBAL_PARAMS, raw.global ?? {});
  doc.global = g.values;
  warnings.push(...g.warnings.map((w) => `global.${w}`));

  const eng = ENGINES.find((e) => e.id === raw.engine?.id);
  if (!eng) { warnings.push(`engine "${raw.engine?.id}" not found, using ${base.engine.id}`); doc.engine = base.engine; }
  else {
    const style = getStyle(eng, raw.engine.style);
    if (style.id !== raw.engine.style) warnings.push(`style "${raw.engine.style}" not found, using ${style.id}`);
    const v = validateParams(eng.params, raw.engine.params ?? {});
    warnings.push(...v.warnings.map((w) => `engine.${w}`));
    const params = {};
    for (const k of Object.keys(raw.engine.params ?? {})) if (k in v.values) params[k] = v.values[k];
    doc.engine = { id: eng.id, style: style.id, params };
  }
  void getEngine;

  doc.locks = raw.locks && typeof raw.locks === 'object' ? Object.fromEntries(Object.entries(raw.locks).filter(([, v]) => v === true)) : {};
  const lg = raw.logo && typeof raw.logo === 'object' ? raw.logo : null;
  if (lg) {
    const place = clampPlacement(lg);
    let source = typeof lg.source === 'string' ? lg.source : null;
    if (source && !parseWordmark(source).ok) { warnings.push(`logo: ${parseWordmark(source).error}, using bundled wordmark`); source = brand.wordmark ?? null; }
    doc.logo = { enabled: lg.enabled === true && !!source, ...place, source: source ?? brand.wordmark ?? null };
  }
  if (!lg) doc.logo = { ...base.logo, enabled: false };
  // optional section: documents written before source remix simply have none
  const so = sanitiseSource(raw.source);
  doc.source = so.source;
  warnings.push(...so.warnings);
  // optional section: documents written before the image layer simply have none
  const il = sanitiseImageLayer(raw.imageLayer);
  doc.imageLayer = il.layer;
  warnings.push(...il.warnings);
  const c = sanitiseColourState(raw.colour, registry, defaults);
  doc.colour = c.state;
  warnings.push(...c.warnings);
  return { ok: true, doc, warnings };
}
