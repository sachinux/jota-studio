// Engine registry. Adding an engine = one new file plus one line here. Nothing else changes.

import { toVector } from '../core/vector.js';
import { defaultsOf, validateParams } from '../core/schema.js';
import geometric from './geometric.js';
import curves from './curves.js';
import radial from './radial.js';

export const ENGINES = [geometric, curves, radial];

export const NODE_SOFT_LIMIT = 100000;
export const NODE_HARD_LIMIT = 400000;

export function getEngine(id) {
  const e = ENGINES.find((x) => x.id === id);
  if (!e) throw new Error(`Unknown engine: ${id}`);
  return e;
}

export function getStyle(engine, styleId) {
  return engine.styles.find((s) => s.id === styleId) ?? engine.styles[0];
}

/** Parameter defaults for an engine style: schema defaults overlaid with the style's own defaults. */
export function styleDefaults(engine, styleId) {
  const style = getStyle(engine, styleId);
  return { ...defaultsOf(engine.params), ...style.defaults };
}

/** Every result can be read through the common vector interface (core/vector.js), built on first use. */
function lazyVector(scene) {
  let v = null;
  return () => (v ??= toVector(scene));
}

/**
 * Validate, check complexity, generate. Never throws on bad parameters.
 * @returns {{ scene, params, warnings, estimate, refused }}
 */
export function runEngine(engineId, styleId, rawParams, frame) {
  const engine = getEngine(engineId);
  const style = getStyle(engine, styleId);
  const merged = { ...styleDefaults(engine, style.id), ...rawParams };
  const { values, warnings } = validateParams(engine.params, merged);
  const est = engine.estimate(values, style.id, frame);
  if (est > NODE_HARD_LIMIT) {
    warnings.push(`Estimated ${est} elements exceeds the limit of ${NODE_HARD_LIMIT}. Reduce count or density.`);
    return { scene: null, params: values, warnings, estimate: est, refused: true };
  }
  if (est > NODE_SOFT_LIMIT) warnings.push(`Estimated ${est} elements is heavy. The preview may be slow.`);
  const scene = engine.generate({ params: values, style: style.id, frame });
  if (scene.warnings) warnings.push(...scene.warnings);
  return { scene, params: values, warnings, estimate: est, refused: false, vector: lazyVector(scene) };
}
