// Right panel (generated from schemas). Browser-only. The left style library lives in ui/components/style-library.js.
// Structural changes (style, mode, palette, visible params) rebuild the DOM; value changes only sync fields,
// so a slider drag never loses focus.

import { h, makeField, group } from './fields.js';
import { icon } from '../ui/icons.js';
import { ENGINES, getEngine, getStyle, styleDefaults } from '../engines/index.js';
import { isVisible, validateParams } from '../core/schema.js';
import { GLOBAL_PARAMS, presetList, changeUnit } from '../presets/doc.js';
import { UNITS } from '../core/units.js';
import { updateConfig, resolvePalette, setPalette, setBackground, shuffleRoles, setColour, resetEdits, isEdited } from '../colour/colour-state.js';
import { getPalette, randomPalette } from '../colour/palette-registry.js';
import { createPaletteGallery, strip } from '../ui/components/palette-gallery.js';
import { createPaletteEditor } from '../ui/components/palette-editor.js';
import { DISTRIBUTION_MODES, DISTRIBUTION_PARAMS, DEFAULT_PARAMS } from '../colour/distribution.js';
import { imageLayerSections, IMAGE_SECTION_TITLES } from './image-layer-panel.js';
import { sourceSections, visibleSourceParams, effectiveKind, SOURCE_SECTION_TITLES } from './source-panel.js';

export function engineValues(doc) {
  const eng = getEngine(doc.engine.id);
  return validateParams(eng.params, { ...styleDefaults(eng, doc.engine.style), ...doc.engine.params }).values;
}

export function setStyle(store, engineId, styleId) {
  store.update((s) => {
    const same = s.engine.id === engineId;
    const kept = {};
    if (same) for (const k of Object.keys(s.engine.params)) if (s.locks[k]) kept[k] = s.engine.params[k];
    return { ...s, engine: { id: engineId, style: styleId, params: kept }, locks: same ? s.locks : {} };
  });
}

export function createPanel(root, ctx) {
  const { store, registry, defaults } = ctx;
  const doc = () => store.get();
  let fields = [];
  let key = null;
  // section expansion is a workspace preference: shared sections are global, engine sections are per engine
  const SHARED = new Set(['Colour', 'Artboard', 'Global transform', 'Remix', ...SOURCE_SECTION_TITLES, ...IMAGE_SECTION_TITLES]);
  const scopeOf = (title) => (SHARED.has(title) ? '_shared' : doc().engine.id);
  const isOpen = (title, fallback = false) => ctx.prefs.sectionOpen(scopeOf(title), title, title === 'Colour' ? true : fallback);
  const remember = (title, open) => ctx.prefs.setSectionOpen(scopeOf(title), title, open);

  const set = (fn, opts) => store.update(fn, opts);
  const track = (f) => { fields.push(f); return f.root; };

  const colourHooks = (get, commit, extra = {}) => ({ get, commit: (v, o) => commit(v, o), end: () => store.endGesture(), ...extra });
  const patchCfg = (patch, opts) => set((s) => ({ ...s, colour: updateConfig(s.colour, patch) }), opts);

  /* ---------- Artboard ---------- */
  function artboardSection() {
    const d = doc();
    const a = d.artboard;
    const presets = presetList();
    const sel = h('select', { 'aria-label': 'Artboard preset' },
      h('optgroup', { label: 'Digital' }, presets.filter((p) => p.kind === 'digital').map((p) => h('option', { value: p.id, text: p.label }))),
      h('optgroup', { label: 'Print' }, presets.filter((p) => p.kind === 'print').map((p) => h('option', { value: p.id, text: p.label }))),
      h('option', { value: 'custom', text: 'Custom' }));
    sel.value = a.preset;
    sel.addEventListener('change', () => {
      const p = presets.find((x) => x.id === sel.value);
      if (p) set((s) => ({ ...s, artboard: { w: p.w, h: p.h, unit: p.unit, preset: p.id } }));
    });
    const step = a.unit === 'px' ? 1 : 0.1;
    const dim = (k, label) => track(makeField({ key: k, label, type: 'number', min: 0.1, max: 100000, step, noSlider: true, unit: a.unit }, colourHooks(
      () => doc().artboard[k], (v) => set((s) => ({ ...s, artboard: { ...s.artboard, [k]: v, preset: 'custom' } })))));
    const unitSel = h('select', { 'aria-label': 'Unit' }, UNITS.map((u) => h('option', { value: u, text: u })));
    unitSel.value = a.unit;
    unitSel.addEventListener('change', () => set((s) => changeUnit(s, unitSel.value)));
    const extra = (k, label) => track(makeField({ key: k, label, type: 'number', min: 0, max: 1000, step, noSlider: true, unit: a.unit }, colourHooks(
      () => doc()[k], (v) => set((s) => ({ ...s, [k]: v })))));
    // the artboard is the first thing set, so it sits at the top, open, and compact: size on one row, the rest on another
    const unitField = h('div', { class: 'field' }, h('div', { class: 'head' }, h('span', { class: 'label', text: 'Unit' })), unitSel);
    return group('Artboard', isOpen('Artboard', true), sel,
      h('div', { class: 'field-row' }, dim('w', 'Width'), dim('h', 'Height')),
      h('div', { class: 'field-row three' }, unitField, extra('bleed', 'Bleed'), extra('safe', 'Safe')));
  }

  /* ---------- Engine ---------- */
  function engineSections(visible) {
    const eng = getEngine(doc().engine.id);
    const byGroup = new Map();
    for (const p of visible) {
      const g = p.group ?? 'Parameters';
      if (!byGroup.has(g)) byGroup.set(g, []);
      byGroup.get(g).push(p);
    }
    let first = true;
    const out = [];
    for (const [g, list] of byGroup) {
      const open = isOpen(g, first);
      first = false;
      out.push(group(g, open, list.map((p) => track(makeField(p, {
        get: () => engineValues(doc())[p.key],
        commit: (v, o) => set((s) => ({ ...s, engine: { ...s.engine, params: { ...s.engine.params, [p.key]: v } } }), o),
        end: () => store.endGesture(),
        locked: () => !!doc().locks[p.key],
        toggleLock: () => set((s) => {
          const locks = { ...s.locks };
          if (locks[p.key]) delete locks[p.key]; else locks[p.key] = true;
          return { ...s, locks };
        }, { history: false }),
        reset: () => set((s) => {
          const params = { ...s.engine.params };
          delete params[p.key];
          return { ...s, engine: { ...s.engine, params } };
        }),
      })))));
    }
    void eng;
    return out;
  }

  /* ---------- Remix (the toolbar button is the action; this is its setting) ---------- */
  function remixSection() {
    return group('Remix', isOpen('Remix', true), track(makeField(
      { key: 'remixStrength', label: 'Remix strength', type: 'number', min: 0, max: 1, step: 0.05, default: 1, lockable: false },
      colourHooks(() => ctx.remix.get(), (v) => ctx.remix.set(v), { reset: () => ctx.remix.set(1) }))));
  }

  /* ---------- Composition ---------- */
  function compositionSection() {
    return group('Global transform', isOpen('Global transform'), GLOBAL_PARAMS.map((p) => track(makeField(p, {
      get: () => doc().global[p.key],
      commit: (v, o) => set((s) => ({ ...s, global: { ...s.global, [p.key]: v } }), o),
      end: () => store.endGesture(),
      reset: () => set((s) => ({ ...s, global: { ...s.global, [p.key]: p.default } })),
    }))));
  }

  /* ---------- Colour ---------- */
  const applyPalette = (id) => {
    set((s) => ({ ...s, colour: setPalette(s.colour, registry, defaults, id) }));
    ctx.prefs.pushRecent('palettes', id);
  };
  let gallery = null, editor = null;

  function colourSection() {
    const kids = [];

    // palette trigger: strip, name, collection
    const trigger = h('button', { type: 'button', class: 'palette-trigger', 'aria-label': 'Choose palette' });
    gallery?.close('programmatic');
    editor?.close('programmatic');
    gallery = createPaletteGallery({
      anchor: trigger, registry, prefs: ctx.prefs, current: () => doc().colour.paletteId,
      onPreview: (id) => ctx.preview?.(id ? setPalette(doc().colour, registry, defaults, id) : null),
      onApply: applyPalette,
      onRandom: () => { const p = randomPalette(registry, doc().colour.paletteId, Math.random); if (p) applyPalette(p.id); },
    });
    trigger.addEventListener('click', () => gallery.toggle());
    track({ root: trigger, sync() {
      const c = doc().colour;
      const pal = getPalette(registry, c.paletteId);
      const coll = registry.collections.find((x) => x.id === pal.collection);
      trigger.replaceChildren(
        strip(resolvePalette(c, registry), 'sm'),
        h('span', { class: 'pal-name' }, h('span', { class: 'name', text: pal.name + (isEdited(c, registry) ? ' (edited)' : '') }), h('span', { class: 'cap', text: coll?.name ?? '' })),
        icon('chevron-down', { size: 16 }));
    } });
    kids.push(trigger);

    // swatches: choose the background
    const swWrap = h('div', { class: 'swatches', role: 'group', 'aria-label': 'Background colour' });
    track({ root: swWrap, sync() {
      const c = doc().colour;
      swWrap.replaceChildren(...resolvePalette(c, registry).map((col, i) => h('button', {
        type: 'button', class: `sw${c.roles.background === i ? ' bg' : ''}`, style: `background:${col.hex}`,
        'aria-pressed': String(c.roles.background === i), 'aria-label': `${col.name === col.hex ? '' : `${col.name} `}${col.hex}${c.roles.background === i ? ', background' : ', use as background'}`,
        onclick: () => set((s) => ({ ...s, colour: setBackground(s.colour, registry, i) })),
      })));
    } });

    // actions
    const fav = h('button', { type: 'button', class: 'btn icon-only toggle', 'aria-label': 'Favourite palette', title: 'Favourite palette' }, icon('star', { size: 16 }));
    const syncFav = () => {
      const on = ctx.prefs.isFavourite('palettes', doc().colour.paletteId);
      fav.setAttribute('aria-pressed', String(on));
      fav.classList.toggle('on', on);
    };
    fav.addEventListener('click', () => { ctx.prefs.toggleFavourite('palettes', doc().colour.paletteId); syncFav(); });
    const edit = h('button', { type: 'button', class: 'btn icon-only', 'aria-label': 'Edit palette', title: 'Edit palette' }, icon('pencil', { size: 16 }));
    editor = createPaletteEditor({
      anchor: edit, palette: () => resolvePalette(doc().colour, registry), roles: () => doc().colour.roles, edited: () => isEdited(doc().colour, registry),
      onEdit: (slot, hex) => set((s) => ({ ...s, colour: setColour(s.colour, registry, slot, hex) }), { gesture: `hex:${slot}` }),
      onEnd: () => store.endGesture(),
      onReset: () => set((s) => ({ ...s, colour: resetEdits(s.colour) })),
    });
    edit.addEventListener('click', () => editor.toggle());
    const shuffle = h('button', { type: 'button', class: 'btn grow', 'aria-label': 'Shuffle colour roles', onclick: () => set((s) => ({ ...s, colour: shuffleRoles(s.colour, registry) })) }, icon('shuffle', { size: 16 }), 'Shuffle');
    const random = h('button', { type: 'button', class: 'btn grow', onclick: () => { const p = randomPalette(registry, doc().colour.paletteId, Math.random); if (p) applyPalette(p.id); } }, icon('dices', { size: 16 }), 'Random');
    track({ root: fav, sync() { syncFav(); editor.sync(); } });
    kids.push(h('div', { class: 'row between' }, swWrap, h('div', { class: 'row' }, fav, edit)));
    kids.push(h('div', { class: 'row' }, shuffle, random));

    // distribution
    const avail = ctx.result()?.report?.modeAvailability ?? {};
    const dsel = h('select', { 'aria-label': 'Distribution' }, DISTRIBUTION_MODES.map((m) => {
      const a = avail[m.id];
      const off = a && a.enabled === false;
      return h('option', { value: m.id, text: off ? `${m.label} (${a.reason})` : m.label, disabled: off });
    }));
    dsel.value = doc().colour.distribution.mode;
    dsel.addEventListener('change', () => patchCfg({ distribution: { mode: dsel.value, params: doc().colour.distribution.params } }));
    kids.push(h('div', { class: 'field' }, h('div', { class: 'head' }, h('span', { class: 'label', text: 'Distribution' })), dsel));

    for (const p of DISTRIBUTION_PARAMS.filter((x) => x.modes.includes(doc().colour.distribution.mode))) {
      kids.push(track(makeField(p, colourHooks(
        () => doc().colour.distribution.params[p.key] ?? DEFAULT_PARAMS[p.key],
        (v, o) => set((s) => {
          const cur = s.colour;
          return { ...s, colour: updateConfig(s.colour, { distribution: { ...cur.distribution, params: { ...cur.distribution.params, [p.key]: v } } }) };
        }, o),
        { reset: () => set((s) => {
          const cur = s.colour;
          const params = { ...cur.distribution.params };
          delete params[p.key];
          return { ...s, colour: updateConfig(s.colour, { distribution: { ...cur.distribution, params } }) };
        }) }))));
    }

    kids.push(track(makeField({ key: 'colourSeed', label: 'Colour seed', type: 'seed', lockable: false }, colourHooks(
      () => doc().colour.seed, (v) => patchCfg({ seed: v })))));
    for (const [k, label] of [['outlineOnly', 'Outline only'], ['transparentBackground', 'Transparent background'], ['reverse', 'Reverse order']]) {
      kids.push(track(makeField({ key: k, label, type: 'bool' }, colourHooks(() => doc().colour[k], (v) => patchCfg({ [k]: v })))));
    }

    // estimated share bar
    const bar = h('div', { class: 'share', role: 'img', 'aria-label': 'Estimated colour share' });
    const cap = h('div', { class: 'note' });
    kids.push(h('div', { class: 'field' }, h('div', { class: 'head' }, h('span', { class: 'label', text: 'Estimated coverage' })), bar, cap));
    track({ root: bar, sync() {
      const rep = ctx.result()?.report?.estimated;
      bar.textContent = '';
      if (!rep) { cap.textContent = ''; return; }
      const pal = resolvePalette(doc().colour, registry);
      const cf = doc().colour;
      const parts = [];
      cf.activeSlots.forEach((slot, i) => {
        const share = rep.elementShares[i] ?? 0;
        bar.append(h('i', { style: `width:${(share * 100).toFixed(2)}%;background:${pal[slot]?.hex ?? '#000'}` }));
        parts.push(`${(share * 100).toFixed(0)}%`);
      });
      cap.textContent = `Estimated: ${parts.join(' / ')}`;
    } });

    return group('Colour', isOpen('Colour'), ...kids);
  }

  /* ---------- build / sync ---------- */
  function computeKey(d) {
    const eng = getEngine(d.engine.id);
    const vals = { ...engineValues(d), style: d.engine.style };
    const vis = eng.params.filter((p) => isVisible(p, vals));
    const c = d.colour;
    const av = ctx.result()?.report?.modeAvailability;
    const so = d.source, sav = ctx.result()?.source;
    const asset = so.kind !== 'procedural' ? so.assets[so.kind] : null;
    return {
      vis,
      key: JSON.stringify([d.engine.id, d.engine.style, d.artboard.unit, d.artboard.preset, vis.map((p) => p.key), c.paletteId,
        c.distribution.mode, av ? Object.entries(av).filter(([, v]) => !v.enabled).map(([k]) => k) : null,
        // source: what it is, which file, which mode, which parameters apply, and what the file's state is
        effectiveKind(d, ctx.sourceUi), so.mode, so.assets.image?.id ?? null, so.assets.svg?.id ?? null, visibleSourceParams(d, ctx.sourceUi).map((p) => p.key),
        ctx.sourceUi.compare === 'split', ctx.lib.version, asset ? ctx.lib.isMissing(asset.id) : null,
        sav?.availability ? Object.entries(sav.availability).filter(([, v]) => !v.enabled).map(([k]) => k) : null, sav?.warnings?.join('|') ?? '']),
    };
  }

  /* one control for every section of the inspector: collapses all, or expands all once everything is closed */
  function collapser() {
    const sections = () => [...root.querySelectorAll(':scope > details')];
    const btn = h('button', { type: 'button', class: 'btn ghost' });
    const sync = () => {
      const open = sections().some((d) => d.open);
      btn.replaceChildren(icon(open ? 'chevron-up' : 'chevron-down', { size: 16 }), open ? 'Collapse all' : 'Expand all');
      btn.setAttribute('aria-label', open ? 'Collapse all sections' : 'Expand all sections');
    };
    btn.addEventListener('click', () => { const target = !sections().some((d) => d.open); sections().forEach((d) => { d.open = target; }); });
    sync();
    return { el: h('div', { class: 'panel-bar' }, btn), sync };
  }

  function rebuild(vis) {
    fields = [];
    root.textContent = '';
    const bar = collapser();
    root.append(bar.el, artboardSection(), ...sourceSections({ doc, set, store, track, isOpen, lib: ctx.lib, ui: ctx.sourceUi, notice: ctx.notice, result: ctx.result, changed: ctx.sourceChanged }),
      ...imageLayerSections({ doc, set, store, track, isOpen, lib: ctx.lib, ui: ctx.sourceUi }),
      colourSection(), remixSection(), ...engineSections(vis), compositionSection());
    root.querySelectorAll(':scope > details').forEach((el) => el.addEventListener('toggle', () => { remember(el.querySelector('summary').textContent, el.open); bar.sync(); }));
    bar.sync();
    fields.forEach((f) => f.sync());
  }

  return {
    update() {
      const { vis, key: k } = computeKey(doc());
      if (k !== key) { key = k; rebuild(vis); } else fields.forEach((f) => f.sync());
    },
    sync() { fields.forEach((f) => f.sync()); },
  };
}
