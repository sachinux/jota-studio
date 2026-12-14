// Geometry Remix: seeded variation inside each parameter's predefined `remix` range.
// Locked parameters are never touched. Same seed + same document => same result.

import { hash01 } from '../core/rng.js';

function decimals(step) {
  const s = String(step);
  return s.includes('.') ? s.split('.')[1].length : 0;
}

/**
 * @param descriptors engine param descriptors
 * @param current     full validated values
 * @param locks       { [key]: true }
 * @param seed        integer
 * @param strength    0..1, how far toward the sampled value (1 = fully)
 * @returns {{ params: object, changed: string[] }}  `params` holds only remixed keys
 */
export function remixParams(descriptors, current, locks, seed, strength = 1) {
  const params = {};
  const changed = [];
  for (const d of descriptors) {
    if (locks?.[d.key] || d.lockable === false && d.type !== 'seed') continue;
    if (d.type === 'seed') {
      params[d.key] = Math.floor(hash01(seed, 'remix', d.key) * 1e6) + 1;
      changed.push(d.key);
      continue;
    }
    const r = d.remix;
    if (!r) continue;
    const u = hash01(seed, 'remix', d.key);
    if (r.options) {
      if (hash01(seed, 'remix-pick', d.key) <= strength) {
        const v = r.options[Math.floor(u * r.options.length)];
        if (v !== current[d.key]) { params[d.key] = v; changed.push(d.key); }
      }
      continue;
    }
    if (r.min === undefined || r.max === undefined || r.min === r.max) continue;
    let target = r.min + (r.max - r.min) * u;
    let v = current[d.key] + (target - current[d.key]) * strength;
    if (d.step) v = d.min !== undefined ? d.min + Math.round((v - d.min) / d.step) * d.step : Math.round(v / d.step) * d.step;
    if (d.type === 'int') v = Math.round(v);
    v = Number(v.toFixed(Math.max(0, decimals(d.step ?? 1)) + 1));
    if (d.min !== undefined) v = Math.max(d.min, v);
    if (d.max !== undefined) v = Math.min(d.max, v);
    if (v !== current[d.key]) { params[d.key] = v; changed.push(d.key); }
  }
  return { params, changed };
}
