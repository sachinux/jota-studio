// Design-system showcase. Separate from the creative workflow. Renders every component in every state,
// in light and dark side by side, using the same CSS the product uses. Thumbnails come from the real engines.

import { h, makeField, group } from '../controls/fields.js';
import { icon, hydrateIcons } from './icons.js';
import { buildRegistry, getPalette } from '../colour/palette-registry.js';
import { createDefaultDoc } from '../presets/doc.js';
import { render } from '../renderer/pipeline.js';
import { ENGINES } from '../engines/index.js';

const TOKENS = {
  Surfaces: ['ui-bg', 'ui-panel', 'ui-surface-2', 'ui-canvas', 'ui-elevated', 'ui-hover', 'ui-active', 'ui-selected'],
  Text: ['ui-text', 'ui-text-2', 'ui-text-3', 'ui-text-disabled'],
  Borders: ['ui-border', 'ui-border-strong', 'ui-divider', 'ui-control-line'],
  Interactive: ['ui-primary-bg', 'ui-primary-text', 'ui-accent', 'ui-accent-text', 'ui-focus', 'ui-mark', 'ui-on-mark', 'ui-lock'],
  Feedback: ['ui-success', 'ui-warning', 'ui-error', 'ui-info'],
};
const RADII = [['badge', 'r-badge'], ['button', 'r-btn'], ['select', 'r-select'], ['card', 'r-card'], ['float', 'r-float'], ['panel', 'r-panel'], ['dialog', 'r-dialog'], ['full', 'r-full']];
const SPACING = [['0', 's-0'], ['1', 's-1'], ['2', 's-2'], ['3', 's-3'], ['4', 's-4'], ['5', 's-5'], ['6', 's-6'], ['8', 's-8'], ['12', 's-12']];

const [palCfg, uniCfg, defaults] = await Promise.all([
  fetch('src/config/jota-palettes.json').then((r) => r.json()),
  fetch('src/config/universal-palettes.json').then((r) => r.json()),
  fetch('src/config/colour-defaults.json').then((r) => r.json()),
]);
const registry = buildRegistry(palCfg, { universal: uniCfg });

/* real procedural thumbnails, rendered once, shown as <img src=blob:> */
const thumbs = new Map();
function thumb(engineId, styleId) {
  const key = `${engineId}/${styleId}`;
  if (!thumbs.has(key)) {
    const doc = createDefaultDoc(registry, defaults);
    doc.artboard = { w: 240, h: 240, unit: 'px', preset: 'custom' };
    doc.engine = { id: engineId, style: styleId, params: {} };
    const r = render(doc, registry);
    thumbs.set(key, r.svg ? URL.createObjectURL(new Blob([r.svg], { type: 'image/svg+xml' })) : null);
  }
  return thumbs.get(key);
}

const sec = (title, ...kids) => h('section', { class: 'sec' }, h('h3', { text: title }), ...kids);
const row = (...kids) => h('div', { class: 'rowx' }, ...kids);
const cap = (t) => h('div', { class: 'cap', text: t });
const btn = (label, cls = '', extra = {}) => h('button', { type: 'button', class: `btn ${cls}`.trim(), ...extra }, label);

function field(d, initial, locked = false) {
  let v = initial, lock = locked;
  return makeField(d, { get: () => v, commit: (x) => { v = x; }, end() {}, locked: () => lock, toggleLock: () => { lock = !lock; }, reset: () => { v = d.default; } }).root;
}

function card({ name, category, engineId, styleId, selected = false, hover = false, fav = false }) {
  const url = thumb(engineId, styleId);
  const favBtn = h('button', { class: `icon${fav ? ' on' : ''}`, type: 'button', 'aria-label': `Favourite ${name}`, 'aria-pressed': String(fav) }, icon('star', { size: 14 }));
  return h('div', { class: `card${selected ? ' is-selected' : ''}${hover ? ' is-hover' : ''}` },
    h('div', { class: 'card-thumb' }, url ? h('img', { src: url, alt: `${name}, ${category}` }) : null),
    h('span', { class: 'card-check' }, icon('check', { size: 14 })),
    h('div', { class: 'card-actions' }, favBtn),
    h('div', { class: 'card-meta' }, h('span', { class: 'name', text: name }), h('span', { class: 'cap', text: category })));
}

function paletteCard(id, { selected = false, locked = false } = {}) {
  const p = getPalette(registry, id);
  return h('div', { class: `card palette-card${selected ? ' is-selected' : ''}` },
    h('div', { class: 'palette-strip' }, p.colours.map((c) => h('i', { style: `background:${c.hex}` }))),
    h('span', { class: 'card-check' }, icon('check', { size: 14 })),
    h('div', { class: 'card-meta' },
      h('span', { class: 'name', text: p.name }),
      h('span', { class: 'cap', text: `${p.colours.length} colours · ${p.status}` })),
    locked ? h('div', { class: 'card-actions' }, h('span', { class: 'icon on', 'aria-label': 'Protected' }, icon('lock', { size: 14 }))) : null);
}

function specimens(themeName) {
  const root = h('div', { class: 'sheet', 'data-theme': themeName });
  root.append(h('header', {}, h('div', { class: 't-major', text: `${themeName[0].toUpperCase()}${themeName.slice(1)} theme` }), h('span', { class: 'cap', text: 'JOTA Visual Studio design system' })));

  // tokens
  root.append(sec('Colour tokens', ...Object.entries(TOKENS).map(([g, names]) => h('div', { class: 'stack' }, cap(g),
    h('div', { class: 'grid-tokens' }, names.map((n) => h('div', { class: 'tok' }, h('i', { style: `background:var(--${n})` }), h('div', { text: n.replace('ui-', '') }), h('span', { 'data-token': n }))))))));

  // typography
  root.append(sec('Typography',
    h('div', { class: 't-identity', text: 'Application identity, 20 Sora' }),
    h('div', { class: 't-major', text: 'Major heading, 18 Sora' }),
    h('div', { class: 't-panel', text: 'Panel heading, 15 Outfit 600' }),
    h('div', { class: 't-section', text: 'Section heading, 13 Outfit 600' }),
    h('div', { text: 'Standard interface text, 13 Outfit 400. The quick brown fox.' }),
    h('div', { class: 't-support', text: 'Supporting information, 12 Outfit 400' }),
    h('div', { class: 'value', text: 'Numerical values 0123456789  1,080.50 px' })));

  // spacing, radii, elevation
  root.append(sec('Spacing', h('div', { class: 'stack' }, SPACING.map(([n, t]) => h('div', { class: 'space' }, h('span', { text: `${n}`, style: 'width:24px' }), h('i', { style: `width:var(--${t})` }), h('span', { class: 'tnum', 'data-px': t }))))));
  root.append(sec('Corner radii', row(...RADII.map(([n, t]) => h('div', { class: 'rad', style: `border-radius:var(--${t})`, text: n })))));
  root.append(sec('Elevation', row(...['elev-1', 'elev-2', 'elev-3'].map((e, i) => h('div', { class: 'elev', style: `box-shadow:var(--${e})`, text: `Level ${i + 1}` })))));

  // buttons
  const forced = (cls, label, force) => btn(label, `${cls} ${force}`);
  root.append(sec('Buttons',
    cap('Primary'), row(forced('primary', 'Default', ''), forced('primary', 'Hover', 'is-hover'), forced('primary', 'Active', 'is-active'), forced('primary', 'Focus', 'is-focus'), btn('Disabled', 'primary', { disabled: true }), btn('Loading', 'primary is-loading')),
    cap('Secondary'), row(forced('', 'Default', ''), forced('', 'Hover', 'is-hover'), forced('', 'Active', 'is-active'), forced('', 'Focus', 'is-focus'), btn('Disabled', '', { disabled: true }), btn('Loading', 'is-loading')),
    cap('Tertiary'), row(forced('ghost', 'Default', ''), forced('ghost', 'Hover', 'is-hover'), forced('ghost', 'Active', 'is-active'), forced('ghost', 'Focus', 'is-focus'), btn('Disabled', 'ghost', { disabled: true })),
    cap('Icon buttons'), row(
      ...['download', 'settings', 'search'].map((n, i) => h('button', { class: `btn icon-only${['', ' is-hover', ' is-focus'][i]}`, type: 'button', 'aria-label': n }, icon(n, { size: 18 }))),
      h('button', { class: 'btn icon-only toggle on', type: 'button', 'aria-pressed': 'true', 'aria-label': 'Selected' }, icon('grid-3x3', { size: 18 })),
      h('button', { class: 'btn icon-only', type: 'button', disabled: true, 'aria-label': 'Disabled' }, icon('trash-2', { size: 18 }))),
    cap('With icon and large'), row(btn('', 'lg primary', {}), btn('', 'lg', {}))));
  const lg = root.querySelectorAll('.btn.lg');
  lg[0].append(icon('download', { size: 18 }), 'Export SVG'); lg[1].append(icon('shuffle', { size: 18 }), 'Remix');

  // inputs
  const text = (cls, value, extra = {}) => h('input', { class: `text ${cls}`.trim(), type: 'text', value, 'aria-label': `Text input ${cls || 'default'}`, ...extra });
  root.append(sec('Inputs and selects',
    row(text('', 'Default'), text('is-hover', 'Hover'), text('is-focus', 'Focus'), text('', 'Disabled', { disabled: true }), text('is-error', 'Error')),
    h('div', { class: 'field-msg' }, icon('triangle-alert', { size: 14 }), 'Enter a width between 1 and 100000'),
    row(h('select', { 'aria-label': 'Select', style: 'width:220px' }, h('option', { text: 'Geometric Grid' }), h('option', { text: 'Linear and Curve' })), h('select', { disabled: true, 'aria-label': 'Select disabled', style: 'width:160px' }, h('option', { text: 'Disabled' }))),
    cap('Parameter controls: slider + editable value + lock + reset'),
    h('div', { class: 'panelbox' },
      field({ key: 'a', label: 'Stroke width', type: 'number', min: 0, max: 20, step: 0.1, unit: 'px', default: 2 }, 6.4),
      field({ key: 'b', label: 'Rotation', type: 'angle', min: -180, max: 180, step: 1, unit: '°', default: 0 }, -35, true),
      field({ key: 'c', label: 'Columns', type: 'int', min: 1, max: 40, step: 1, default: 10 }, 12),
      field({ key: 'd', label: 'Outline only', type: 'bool', default: false }, true),
      field({ key: 'e', label: 'Corner style', type: 'enum', default: 'a', options: [{ value: 'a', label: 'Sharp' }, { value: 'b', label: 'Soft' }, { value: 'c', label: 'Round' }] }, 'b'))));

  // choice controls
  const seg = (labels, on) => h('div', { class: 'seg', role: 'group' }, labels.map((l, i) => h('button', { type: 'button', class: i === on ? 'on' : '', text: l })));
  const sw = (checked, disabled = false) => h('label', { class: 'switch' }, h('input', { type: 'checkbox', role: 'switch', checked, disabled }), h('span', { class: 'switch-ui' }), checked ? 'On' : 'Off');
  const cb = (label, props) => h('label', { class: 'check' }, h('input', { type: 'checkbox', ...props }), label);
  const rb = (label, checked) => h('label', { class: 'check' }, h('input', { type: 'radio', name: `r-${themeName}`, checked }), label);
  root.append(sec('Segmented, toggles, checkboxes, radios',
    seg(['JOTA', 'Universal', 'Custom'], 0), seg(['Design', 'Colour', 'Artboard'], 1), seg(['Portrait', 'Landscape'], 1),
    row(sw(true), sw(false), sw(true, true)),
    row(cb('Checked', { checked: true }), cb('Unchecked', {}), cb('Indeterminate', { 'data-ind': '1' }), cb('Disabled', { disabled: true })),
    row(rb('Option A', true), rb('Option B', false)),
    row(...['Modular', 'Checkerboard'].map((l, i) => h('button', { class: `chip${i === 0 ? ' on' : ''}`, type: 'button', text: l })), h('span', { class: 'badge', text: 'Proposed' }), h('span', { class: 'badge protected' }, icon('lock', { size: 12 }), 'Protected'), h('span', { class: 'badge approved', text: 'Approved' }))));

  // colour
  const swatches = ['#182416', '#C8F16A', '#9B83E8', '#F5F2E9'];
  root.append(sec('Colour swatches and palettes',
    row(...swatches.map((c, i) => h('button', { class: `sw${i === 0 ? ' bg' : ''}`, type: 'button', style: `background:${c}`, 'aria-label': c })), h('button', { class: 'sw is-transparent', type: 'button', 'aria-label': 'Transparent' })),
    h('div', { class: 'cards' }, paletteCard('signature', { selected: true, locked: true }), paletteCard('signature'), paletteCard('signature'))));

  // cards
  root.append(sec('Thumbnail cards (real engine output)',
    h('div', { class: 'cards' },
      card({ name: 'Modular geometry', category: 'Geometric Grid', engineId: 'geometric', styleId: 'modular' }),
      card({ name: 'Sine waves', category: 'Linear and Curve', engineId: 'curves', styleId: 'sine', hover: true }),
      card({ name: 'Ripples', category: 'Radial Geometry', engineId: 'radial', styleId: 'ripples', selected: true, fav: true }))));

  // floating
  const item = (label, extra = '', trail = null, ic = null) => h('div', { class: `menu-item ${extra}`.trim(), role: 'menuitem' }, ic ? icon(ic, { size: 16 }) : null, label, trail ? h('span', { class: 'trail' }, trail) : null);
  root.append(sec('Menus and popovers',
    row(
      h('div', { class: 'menu' }, h('div', { class: 'menu-label', text: 'File' }), item('New project', '', '⌘N', 'file-plus'), item('Open…', 'is-hover', '⌘O', 'folder-open'), item('Save', '', '⌘S', 'save'), h('div', { class: 'menu-sep' }), item('Duplicate', 'is-disabled', null, 'copy'), item('Delete', 'is-danger', null, 'trash-2')),
      h('div', { class: 'menu' }, h('div', { class: 'menu-label', text: 'Format' }), item('Social media', 'is-selected', icon('check', { size: 16 })), item('Website'), item('Print')),
      h('div', { class: 'popover', style: 'width:200px' }, h('div', { class: 't-section', text: 'Popover' }), h('div', { class: 'cap', text: 'Contextual controls without leaving the canvas.' }))),
    row(h('span', { class: 'tooltip', text: 'Lock parameter' }))));

  // accordion
  const acc = (title, open) => { const d = h('details', open ? { open: true } : {}, h('summary', { text: title }), h('div', { class: 'body' }, field({ key: 'x' + title, label: 'Amplitude', type: 'number', min: 0, max: 100, step: 1, default: 40 }, 40))); return d; };
  root.append(sec('Property groups', h('div', { class: 'panelbox', style: 'padding:0;gap:0;overflow:hidden' }, acc('Geometry', true), acc('Appearance', false))));

  // feedback
  const toast = (kind, ic, title, text) => h('div', { class: 'toast', 'data-kind': kind, role: 'status' }, icon(ic, { size: 18 }), h('div', {}, h('div', { class: 't-section', text: title }), h('div', { class: 'cap', text })));
  root.append(sec('Feedback',
    h('div', { class: 'stack' },
      toast('success', 'circle-check', 'Saved', 'Project saved to this browser.'),
      toast('info', 'info', 'Imported', 'Wordmark imported.'),
      toast('warning', 'triangle-alert', 'Heavy artwork', 'About 120,000 elements. The preview may be slow.'),
      toast('error', 'triangle-alert', 'Export failed', 'Image size exceeds the browser limit.')),
    h('div', { class: 'inline-alert', 'data-kind': 'warning' }, icon('triangle-alert', { size: 16 }), 'Wordmark is Kinetic Lime and may not be legible on this palette.'),
    row(h('span', { class: 'spinner', role: 'status', 'aria-label': 'Loading' }), h('span', { class: 'cap', text: 'Generating variations' })),
    h('div', { class: 'panelbox' }, h('div', { class: 'empty' }, icon('library', { size: 22 }), h('div', { class: 't-section', text: 'No saved designs' }), h('div', { text: 'Designs you save appear here.' }), btn('Save current design', 'wide')))));

  root.append(sec('Dialog',
    h('div', { class: 'scrim-demo' }, h('div', { class: 'dialog', style: 'width:360px' },
      h('div', { class: 't-major', text: 'Replace palette?' }),
      h('div', { class: 't-support', text: 'Your Custom palette will be replaced. You can undo this.' }),
      h('div', { class: 'dialog-actions' }, btn('Cancel', 'ghost'), btn('Replace', 'primary'))))));

  // post-process indeterminate checkboxes
  root.querySelectorAll('input[data-ind]').forEach((i) => { i.indeterminate = true; });
  return root;
}

const wrap = document.getElementById('wrap');
wrap.append(specimens('light'), specimens('dark'));
hydrateIcons(wrap);

// show computed values next to tokens, so the sheet documents itself
requestAnimationFrame(() => {
  const toHex = (rgb) => { const m = rgb.match(/\d+(\.\d+)?/g); return m ? `#${m.slice(0, 3).map((n) => Math.round(Number(n)).toString(16).padStart(2, '0')).join('').toUpperCase()}` : rgb; };
  wrap.querySelectorAll('[data-token]').forEach((el) => { el.textContent = toHex(getComputedStyle(el.previousSibling.previousSibling).backgroundColor); });
  wrap.querySelectorAll('[data-px]').forEach((el) => { el.textContent = getComputedStyle(el.previousSibling).width; });
});
window.__showcaseReady = true;
