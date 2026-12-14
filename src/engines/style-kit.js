// Style modules. An engine is a legacy core (parameters shared by its first styles) plus any number of
// style modules. A module is one file:
//
//   export default {
//     id, label, defaults,            style id, name, parameter defaults when this style is chosen
//     uses: ['cols', 'seed'],         shared engine parameters this style honours (all others are hidden for it)
//     params: [descriptor, ...],      parameters owned by this style (visible only for it)
//     estimate(p, frame) -> number,   upper-ish bound on node count, checked before generating
//     generate({ p, frame, S, W, H }) -> nodes[] | { nodes, warnings }
//   }
//
// Two modules in one engine may declare the same parameter key if the descriptors match: the key is then
// shown for each of them. A key that clashes with different limits or defaults throws at load time.

import { isVisible } from '../core/schema.js';
import { createScene, layer } from '../core/scene.js';
import { shortSide } from '../core/units.js';

const SAME = ['type', 'default', 'min', 'max', 'step', 'unit', 'group', 'label'];

export function assembleEngine(base, modules) {
  const byId = new Map(modules.map((m) => [m.id, m]));
  if (byId.size !== modules.length) throw new Error(`${base.id}: duplicate style module id`);
  const baseIds = new Set(base.styles.map((s) => s.id));
  for (const m of modules) if (baseIds.has(m.id)) throw new Error(`${base.id}: style ${m.id} clashes with an existing style`);

  const baseKeys = new Set(base.params.map((d) => d.key));
  for (const m of modules) for (const k of m.uses ?? []) if (!baseKeys.has(k)) throw new Error(`${base.id}/${m.id}: uses unknown shared parameter ${k}`);

  // shared parameters: hidden for a module unless it lists them in `uses`
  const params = base.params.map((d) => ({
    ...d,
    visibleWhen: (v) => {
      const m = byId.get(v.style);
      if (!m) return isVisible({ visibleWhen: d.visibleWhen }, v);
      if (!(m.uses ?? []).includes(d.key)) return false;
      // a module that uses the key opts out of the legacy "only for these styles" rule, but still obeys
      // conditions on other parameters (for example caps hidden while tapering)
      return base.styles.some((s) => isVisible({ visibleWhen: d.visibleWhen }, { ...v, style: s.id }));
    },
  }));

  // module-owned parameters, merged by key
  const owned = new Map();
  for (const m of modules) {
    for (const d of m.params ?? []) {
      if (baseKeys.has(d.key)) throw new Error(`${base.id}/${m.id}: parameter ${d.key} clashes with a shared parameter`);
      const prev = owned.get(d.key);
      if (prev) {
        for (const f of SAME) if (JSON.stringify(prev.d[f]) !== JSON.stringify(d[f])) throw new Error(`${base.id}: parameter ${d.key} differs between ${prev.styles[0]} and ${m.id} (${f})`);
        prev.styles.push(m.id);
        prev.conds.set(m.id, d.visibleWhen);
      } else owned.set(d.key, { d, styles: [m.id], conds: new Map([[m.id, d.visibleWhen]]) });
    }
  }
  for (const { d, styles, conds } of owned.values()) {
    params.push({
      ...d, group: d.group ?? 'Style',
      visibleWhen: (v) => styles.includes(v.style) && isVisible({ visibleWhen: conds.get(v.style) }, v),
    });
  }

  const styles = [...base.styles, ...modules.map((m) => ({ id: m.id, label: m.label, defaults: m.defaults ?? {} }))];

  function generate(args) {
    const m = byId.get(args.style);
    if (!m) return base.generate(args);
    const frame = args.frame;
    const out = m.generate({ p: args.params, frame, S: shortSide(frame), W: frame.w, H: frame.h });
    const nodes = Array.isArray(out) ? out : out.nodes;
    const scene = createScene(frame, [layer('artwork', nodes)]);
    if (!Array.isArray(out) && out.warnings?.length) scene.warnings = out.warnings.slice(0, 1);
    return scene;
  }

  function estimate(p, style, frame) {
    const m = byId.get(style);
    return m ? m.estimate(p, frame) : base.estimate(p, style, frame);
  }

  return { ...base, styles, params, generate, estimate, modules: byId };
}

/** Parameter descriptor helper: keeps module files short and every descriptor complete. */
export const num = (key, label, def, min, max, step, extra = {}) => ({ key, label, type: 'number', default: def, min, max, step, ...extra });
export const int = (key, label, def, min, max, extra = {}) => ({ key, label, type: 'int', default: def, min, max, step: 1, ...extra });
export const angle = (key, label, def, min, max, step = 0.5, extra = {}) => ({ key, label, type: 'angle', default: def, min, max, step, unit: '°', ...extra });
export const choice = (key, label, def, options, extra = {}) => ({
  key, label, type: 'enum', default: def,
  options: options.map((o) => (Array.isArray(o) ? { value: o[0], label: o[1] } : { value: o, label: o })),
  remix: { options: options.map((o) => (Array.isArray(o) ? o[0] : o)) }, ...extra,
});
export const flag = (key, label, def, extra = {}) => ({ key, label, type: 'bool', default: def, ...extra });
