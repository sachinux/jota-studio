// Parameter schema. One descriptor list drives UI generation, validation, remix ranges and presets.
//
// descriptor = {
//   key, label, type: 'number'|'int'|'angle'|'percent'|'bool'|'enum'|'seed'|'text',
//   default, min?, max?, step?, unit?, options?: [{value,label}], group?,
//   remix?: { min, max } | { options: [...] }, lockable?: boolean (default true),
//   visibleWhen?: { key: value | [values] } | fn(values)
// }

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

export function defaultsOf(descriptors) {
  const out = {};
  for (const d of descriptors) out[d.key] = d.default;
  return out;
}

export function isVisible(d, values) {
  const w = d.visibleWhen;
  if (!w) return true;
  if (typeof w === 'function') return !!w(values);
  return Object.entries(w).every(([k, v]) => (Array.isArray(v) ? v.includes(values[k]) : values[k] === v));
}

/** Coerce, clamp, fall back to default on NaN. Unknown keys are dropped with a warning. */
export function validateParams(descriptors, input = {}) {
  const warnings = [];
  const values = {};
  const known = new Set();
  for (const d of descriptors) {
    known.add(d.key);
    let v = input[d.key];
    if (v === undefined) { values[d.key] = d.default; continue; }
    switch (d.type) {
      case 'bool':
        values[d.key] = v === true || v === 'true' || v === 1;
        break;
      case 'enum': {
        const ok = d.options.some((o) => o.value === v);
        if (!ok) { warnings.push(`${d.key}: "${v}" is not an option, using default`); v = d.default; }
        values[d.key] = v;
        break;
      }
      case 'text':
        values[d.key] = String(v);
        break;
      case 'seed': {
        const n = Math.trunc(Number(v));
        if (!Number.isFinite(n)) { warnings.push(`${d.key}: invalid seed, using default`); values[d.key] = d.default; }
        else values[d.key] = n;
        break;
      }
      default: {
        let n = Number(v);
        if (!Number.isFinite(n)) { warnings.push(`${d.key}: not a number, using default`); n = d.default; }
        if (d.type === 'int') n = Math.round(n);
        if (d.min !== undefined && n < d.min) { warnings.push(`${d.key}: ${n} raised to ${d.min}`); n = d.min; }
        if (d.max !== undefined && n > d.max) { warnings.push(`${d.key}: ${n} lowered to ${d.max}`); n = d.max; }
        values[d.key] = n;
      }
    }
  }
  for (const k of Object.keys(input)) if (!known.has(k)) warnings.push(`${k}: unknown parameter dropped`);
  return { values, warnings };
}

export { clamp };
