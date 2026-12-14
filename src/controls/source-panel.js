// Source panel (browser only): where uploaded artwork enters the design. Built from the same parameter
// descriptors and field helper as every other panel, so sliders always come with editable numbers.
//
//   Source           kind (Procedural / Image / SVG), the file, mode, compare
//   Source placement scale, position, rotation, aspect
//   Source tone      brightness, contrast, invert, threshold, sampling resolution
//   Source remix     the parameters of the chosen mode, only those
//
// Per-view state that is not part of the design (a kind picked before a file exists, the compare view) lives in
// `ui`, owned by main.js, so it never enters undo history or exports.

import { h, makeField, group } from './fields.js';
import { icon } from '../ui/icons.js';
import { isVisible } from '../core/schema.js';
import { SOURCE_PARAMS, MODES, sourceValues, SOURCE_KINDS } from '../source/params.js';
import { ACCEPT } from '../source/loader.js';

const GROUP_TITLE = { Placement: 'Source placement', Tone: 'Source tone', Remix: 'Source remix' };
export const SOURCE_SECTION_TITLES = ['Source', ...Object.values(GROUP_TITLE)];

const KIND_LABEL = { procedural: 'Procedural', image: 'Image', svg: 'SVG' };
const ACCEPT_BY_KIND = { image: 'image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp', svg: 'image/svg+xml,.svg' };
const TYPES_NOTE = { image: 'PNG, JPG or WebP, up to 20 MB', svg: 'SVG, up to 2 MB of markup' };

/** The kind the panel is showing: the document's, or one picked before its file exists. */
export const effectiveKind = (doc, ui) => (doc.source.kind !== 'procedural' ? doc.source.kind : ui.kind ?? 'procedural');

export function visibleSourceParams(doc, ui) {
  const kind = effectiveKind(doc, ui);
  if (kind === 'procedural' || !doc.source.assets[kind]) return [];
  const vals = { ...sourceValues(doc.source), srcMode: doc.source.mode, srcKind: kind };
  return SOURCE_PARAMS.filter((d) => isVisible(d, vals));
}

const fmtBytes = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export function sourceSections({ doc, set, store, track, isOpen, lib, ui, notice, result, changed }) {
  const kind = effectiveKind(doc(), ui);
  const out = [];

  /* ----- take a file ----- */
  async function take(file) {
    if (!file) return;
    try {
      const { kind: k, meta, warnings } = await lib.add(file);
      ui.kind = null;
      set((s) => ({ ...s, source: { ...s.source, kind: k, assets: { ...s.source.assets, [k]: meta }, mode: k !== 'svg' && s.source.mode === 'symbol' ? 'mask' : s.source.mode } }));
      if (warnings.length) notice(`${meta.name}: ${warnings.slice(0, 2).join('; ')}`, 7000);
    } catch (e) { notice(e.message, 6000); }
  }
  const input = h('input', { type: 'file', accept: ACCEPT_BY_KIND[kind] ?? ACCEPT, hidden: true, 'aria-label': 'Choose source file' });
  input.addEventListener('change', () => { const f = input.files[0]; input.value = ''; take(f); });

  const kidsTop = [];

  /* ----- kind ----- */
  const kinds = h('div', { class: 'seg', role: 'group', 'aria-label': 'Source' }, SOURCE_KINDS.map((k) => h('button', {
    type: 'button', text: KIND_LABEL[k],
    onclick: () => {
      const d = doc();
      if (k === 'procedural') { ui.kind = null; if (d.source.kind !== 'procedural') set((s) => ({ ...s, source: { ...s.source, kind: 'procedural' } })); else changed(); return; }
      if (d.source.assets[k]) { ui.kind = null; set((s) => ({ ...s, source: { ...s.source, kind: k, mode: k !== 'svg' && s.source.mode === 'symbol' ? 'mask' : s.source.mode } })); } else { ui.kind = k; changed(); }
    },
  })));
  track({ root: kinds, sync() { [...kinds.children].forEach((b, i) => b.classList.toggle('on', SOURCE_KINDS[i] === effectiveKind(doc(), ui))); } });
  kidsTop.push(kinds);

  if (kind !== 'procedural') {
    const asset = doc().source.assets[kind];
    const missing = asset && lib.isMissing(asset.id);
    const loading = asset && lib.isLoading(asset.id);

    /* ----- file ----- */
    const zone = h('button', { type: 'button', class: 'dropzone', 'aria-label': `Choose ${kind === 'svg' ? 'SVG' : 'image'} file` },
      icon(kind === 'svg' ? 'file-code' : 'image', { size: 20 }),
      h('span', { class: 'dz-main', text: kind === 'svg' ? 'Choose or drop an SVG' : 'Choose or drop an image' }),
      h('span', { class: 'cap', text: TYPES_NOTE[kind] }));
    zone.addEventListener('click', () => input.click());
    for (const ev of ['dragenter', 'dragover']) zone.addEventListener(ev, (e) => { e.preventDefault(); zone.classList.add('over'); });
    for (const ev of ['dragleave', 'dragend']) zone.addEventListener(ev, () => zone.classList.remove('over'));
    zone.addEventListener('drop', (e) => { e.preventDefault(); zone.classList.remove('over'); take(e.dataTransfer?.files?.[0]); });

    if (!asset || missing) {
      if (missing) kidsTop.push(h('div', { class: 'inline-alert', 'data-kind': 'warning' }, icon('triangle-alert', { size: 16 }), lib.errorOf(asset.id) ?? `${asset.name} is not stored on this device. Choose it again.`));
      kidsTop.push(zone);
    } else if (loading) {
      kidsTop.push(h('div', { class: 'row' }, h('span', { class: 'spinner', role: 'status', 'aria-label': 'Loading' }), h('span', { class: 'cap', text: asset.name })));
    } else {
      const url = lib.previewUrl(asset.id);
      const dims = kind === 'svg' ? `viewBox ${asset.w} × ${asset.h}` : `${asset.w} × ${asset.h} px`;
      kidsTop.push(h('div', { class: 'src-card' },
        h('div', { class: 'src-thumb' }, url ? h('img', { src: url, alt: '' }) : null),
        h('div', { class: 'src-meta' }, h('span', { class: 'name', title: asset.name, text: asset.name }), h('span', { class: 'cap', text: `${dims} · ${fmtBytes(asset.bytes)}` }))));
      kidsTop.push(h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn grow', onclick: () => input.click() }, 'Replace'),
        h('button', { type: 'button', class: 'btn grow', onclick: () => set((s) => ({ ...s, source: { ...s.source, params: {} } })) }, 'Reset'),
        h('button', { type: 'button', class: 'btn grow', onclick: () => { ui.kind = null; set((s) => ({ ...s, source: { ...s.source, kind: 'procedural', assets: { ...s.source.assets, [kind]: null } } })); } }, 'Remove')));
    }

    /* ----- mode and compare ----- */
    if (asset && !missing && !loading) {
      const av = result()?.source?.availability ?? null;
      const sel = h('select', { 'aria-label': 'Remix mode' }, MODES.map((m) => {
        const a = av?.[m.id] ?? (m.id === 'symbol' && kind !== 'svg' ? { enabled: false, reason: 'SVG source only' } : { enabled: true });
        return h('option', { value: m.id, text: a.enabled ? m.label : `${m.label} (${a.reason})`, disabled: !a.enabled });
      }));
      sel.value = doc().source.mode;
      sel.addEventListener('change', () => set((s) => ({ ...s, source: { ...s.source, mode: sel.value } })));
      kidsTop.push(h('div', { class: 'field' }, h('div', { class: 'head' }, h('span', { class: 'label', text: 'Remix mode' })), sel));
      track({ root: sel, sync() { if (sel.value !== doc().source.mode) sel.value = doc().source.mode; } });

      const note = result()?.source;
      if (note?.warnings?.length) kidsTop.push(h('div', { class: 'inline-alert', 'data-kind': 'warning' }, icon('triangle-alert', { size: 16 }), note.warnings.slice(0, 2).join(' ')));

      kidsTop.push(track(makeField({ key: 'compare', label: 'Compare', type: 'enum', default: 'remixed', options: [{ value: 'remixed', label: 'Remixed' }, { value: 'original', label: 'Original' }, { value: 'split', label: 'Split' }] },
        { get: () => ui.compare, commit: (v) => { ui.compare = v; changed(); }, end() {} })));
      if (ui.compare === 'split') {
        kidsTop.push(track(makeField({ key: 'split', label: 'Split position', type: 'number', min: 0, max: 100, step: 1, unit: '%', default: 50 },
          { get: () => ui.split, commit: (v) => { ui.split = v; changed(); }, end() {}, reset: () => { ui.split = 50; changed(); } })));
      }
    }
  }

  out.push(group('Source', isOpen('Source', true), input, ...kidsTop));

  /* ----- parameters, by group, only those the mode uses ----- */
  const byGroup = new Map();
  for (const d of visibleSourceParams(doc(), ui)) {
    if (!byGroup.has(d.group)) byGroup.set(d.group, []);
    byGroup.get(d.group).push(d);
  }
  for (const g of ['Placement', 'Tone', 'Remix']) {
    const list = byGroup.get(g);
    if (!list) continue;
    out.push(group(GROUP_TITLE[g], isOpen(GROUP_TITLE[g], g === 'Remix'), list.map((d) => track(makeField(d, {
      get: () => sourceValues(doc().source)[d.key],
      commit: (v, o) => set((s) => ({ ...s, source: { ...s.source, params: { ...s.source.params, [d.key]: v } } }), o),
      end: () => store.endGesture(),
      reset: () => set((s) => { const params = { ...s.source.params }; delete params[d.key]; return { ...s, source: { ...s.source, params } }; }),
    })))));
  }
  return out;
}
