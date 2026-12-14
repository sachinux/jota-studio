// Application shell. Wires the store, the pure render pipeline, the canvas and the panels together.
// All design state lives in one document; everything here is derived from it.

import { createStore } from './core/history.js';
import { convert, formatDimensions } from './core/units.js';
import { buildRegistry } from './colour/palette-registry.js';
import { getEngine } from './engines/index.js';
import { createDefaultDoc, parseDoc, serializeDoc } from './presets/doc.js';
import { remixParams } from './presets/remix.js';
import { render } from './renderer/pipeline.js';
import { createCanvas } from './controls/canvas.js';
import { createPanel, engineValues } from './controls/panel.js';
import { createStyleLibrary } from './ui/components/style-library.js';
import { downloadText, downloadBlob, safeName, readFileText } from './export/files.js';
import { svgToPng } from './export/png.js';
import { h } from './controls/fields.js';
import { createPreferences } from './ui/state/preferences.js';
import { createTheme, nextTheme, applyCanvasSurface } from './ui/workspace/theme.js';
import { createPanelManager } from './ui/workspace/panel-manager.js';
import { hydrateIcons, icon } from './ui/icons.js';
import { createSourceLibrary } from './source/library.js';
import { confirmDialog, promptDialog } from './ui/components/dialog.js';
import { createMenu } from './ui/components/menu.js';
import { makePlacement } from './source/sampler.js';
import { sourceValues } from './source/params.js';

const $ = (id) => document.getElementById(id);
const KEY_CURRENT = 'jota.current';
const KEY_SAVED = 'jota.saved';

const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* storage unavailable or full */ } };

async function boot() {
  const [palCfg, uniCfg, defaults] = await Promise.all([
    fetch('src/config/jota-palettes.json').then((r) => r.json()),
    fetch('src/config/universal-palettes.json').then((r) => r.json()),
    fetch('src/config/colour-defaults.json').then((r) => r.json()),
  ]);
  const registry = buildRegistry(palCfg, { universal: uniCfg });
  const brand = {};
  // the artwork wordmark layer has no controls any more, so a file that had it switched on opens with it off
  const noLogo = (d) => (d.logo?.enabled ? { ...d, logo: { ...d.logo, enabled: false } } : d);

  let initial = createDefaultDoc(registry, defaults, brand);
  let startupWarnings = [];
  const saved = lsGet(KEY_CURRENT);
  if (saved) {
    const p = parseDoc(saved, registry, defaults, brand);
    if (p.ok) { initial = noLogo(p.doc); startupWarnings = p.warnings; }
  }
  const store = createStore(initial);

  hydrateIcons();
  const prefs = createPreferences((() => { try { return localStorage; } catch { return null; } })());
  const canvas = createCanvas({ viewport: $('viewport'), stage: $('stage'), art: $('art'), overlay: $('overlay'), compare: $('compare') });
  let result = null;
  const cache = {};
  // live palette preview: a candidate colour state rendered instead of the document's, never stored
  let previewColour = null;
  // uploaded artwork: decoded sources for render(), originals in IndexedDB. View state (compare, a kind chosen
  // before its file exists) is not part of the design, so it stays out of the store and out of history.
  const lib = createSourceLibrary({ onChange: () => schedule() });
  const sourceUi = { kind: null, compare: 'remixed', split: 50 };
  const remixUi = { strength: 1 }; // how far Remix may move unlocked parameters; a working setting, not part of the design
  const panel = createPanel($('panel'), {
    store, registry, defaults, prefs, result: () => result,
    preview: (colour) => { previewColour = colour; schedule(); },
    lib, sourceUi, notice: (t, ms) => notice(t, ms), sourceChanged: () => schedule(),
    remix: { get: () => remixUi.strength, set: (v) => { remixUi.strength = v; schedule(); } },
  });
  const library = createStyleLibrary($('engine-list'), { store, registry, defaults, prefs });

  /* ---------- notices ---------- */
  let noticeTimer = 0;
  function notice(text, ms = 0) {
    const n = $('notice');
    clearTimeout(noticeTimer);
    n.hidden = !text;
    n.replaceChildren();
    if (text) { const span = document.createElement('span'); span.textContent = text; n.append(icon('triangle-alert', { size: 16 }), span); }
    if (text && ms) noticeTimer = setTimeout(() => { n.hidden = true; }, ms);
  }

  /* ---------- render loop ---------- */
  let queued = false;
  function schedule() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; renderNow(); });
  }

  function renderNow() {
    const d = store.get();
    const t0 = performance.now();
    const r = render(d, registry, { cache, colourOverride: previewColour ?? undefined, sources: lib.runtime, imageHref: (id) => lib.previewUrl(id) });
    const ms = performance.now() - t0;
    result = r;
    const a = d.artboard;
    $('artboard-readout').textContent = formatDimensions(a); // rounded for display only
    if (document.activeElement !== $('project-name')) $('project-name').value = d.project.name;

    if (r.refused) {
      notice(r.warnings.join(' '));
    } else {
      notice(null);
      const unit = r.frame.unit;
      const bleedAu = convert(d.bleed, a.unit, unit);
      const px = (v) => convert(v, unit, 'px');
      canvas.setArt(r.svg,
        { w: px(r.frame.w + 2 * bleedAu), h: px(r.frame.h + 2 * bleedAu) },
        { bleed: px(bleedAu), safe: convert(d.safe, a.unit, 'px'), artW: px(r.frame.w), artH: px(r.frame.h) },
        (previewColour ?? d.colour).transparentBackground);
    }
    $('st-nodes').textContent = `${r.nodeCount.toLocaleString()} elements`;
    $('st-time').textContent = `${ms.toFixed(0)} ms`;
    $('st-size').textContent = r.svg ? `${(r.svg.length / 1024).toFixed(1)} KB` : '';
    showCompare(d, r);
    const warn = r.warnings.filter((w, i, arr) => arr.indexOf(w) === i);
    const sa = d.source.kind !== 'procedural' ? d.source.assets[d.source.kind] : null;
    if (sa && r.source?.pending) warn.push(lib.isMissing(sa.id) ? `${sa.name} is not stored on this device` : `Loading ${sa.name}`);
    const la = d.source.kind === 'image' ? d.source.assets.image : null;
    if (la && d.imageLayer.visible && r.imageLayer?.pending) warn.push(lib.isMissing(la.id) ? `${la.name} is not stored on this device` : `Loading ${la.name}`);
    $('st-warn').textContent = warn.join(' · ');
    $('st-warn').title = warn.join('\n');

    $('btn-undo').disabled = !store.canUndo();
    $('btn-redo').disabled = !store.canRedo();
    $('btn-reset').disabled = isPristine();
    panel.update();
    library.sync();
  }

  /* original-versus-remixed: the source drawn as the remix sees it (same placement), preview only */
  function showCompare(d, r) {
    const asset = d.source.kind !== 'procedural' ? d.source.assets[d.source.kind] : null;
    const rt = asset && lib.runtime.get(asset.id);
    if (!rt || r.refused || sourceUi.compare === 'remixed') { canvas.setCompare(null); return; }
    const unit = r.frame.unit, f = convert(1, unit, 'px');
    const bleed = convert(convert(d.bleed, d.artboard.unit, unit), unit, 'px');
    const p = makePlacement(sourceValues(d.source), r.frame, rt.aspect);
    canvas.setCompare({
      mode: sourceUi.compare, pos: sourceUi.split, url: lib.previewUrl(asset.id),
      box: { left: bleed, top: bleed, w: r.frame.w * f, h: r.frame.h * f },
      img: { cx: p.cx * f + bleed, cy: p.cy * f + bleed, w: p.wb * f, h: p.hb * f, rot: (p.rot * 180) / Math.PI },
    });
  }

  let saveTimer = 0;
  store.subscribe(() => {
    lib.ensure(store.get());
    schedule();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => lsSet(KEY_CURRENT, serializeDoc(store.get())), 400);
  });

  /* ---------- toolbar ---------- */
  $('project-name').addEventListener('input', (e) => {
    const v = e.target.value;
    store.update((s) => ({ ...s, project: { name: v.slice(0, 120) } }), { gesture: 'name' });
  });
  $('project-name').addEventListener('change', () => store.endGesture());
  $('btn-undo').addEventListener('click', () => store.undo());
  $('btn-redo').addEventListener('click', () => store.redo());

  let remixCount = 0;
  $('btn-remix').addEventListener('click', () => {
    remixCount += 1;
    const strength = Math.min(1, Math.max(0, remixUi.strength));
    const seed = Math.imul(remixCount, 2654435761) >>> 0;
    store.update((s) => {
      const eng = getEngine(s.engine.id);
      const { params } = remixParams(eng.params, engineValues(s), s.locks, seed, strength);
      return { ...s, engine: { ...s.engine, params: { ...s.engine.params, ...params } } };
    });
  });

  /* ---------- workspace preferences: theme, canvas surface, view toggles, panels ---------- */
  const theme = createTheme();
  const grid = $('btn-grid'), guides = $('btn-guides');
  const THEME_ICON = { system: 'monitor', light: 'sun', dark: 'moon' };
  const SURFACE_LABEL = { auto: 'Auto', light: 'Light', dark: 'Dark' };
  function applyPrefs() {
    const p = prefs.get();
    theme.set(p.theme);
    applyCanvasSurface(p.canvasSurface);
    const tb = $('btn-theme');
    tb.setAttribute('aria-label', `Theme: ${p.theme}`);
    tb.replaceChildren(icon(THEME_ICON[p.theme], { size: 18 }));
    document.documentElement.dataset.density = p.density;
    $('btn-surface').textContent = `Canvas: ${SURFACE_LABEL[p.canvasSurface]}`;
    grid.setAttribute('aria-pressed', String(p.view.grid));
    guides.setAttribute('aria-pressed', String(p.view.guides));
    canvas.setGuides({ grid: p.view.grid, show: p.view.guides });
  }
  prefs.subscribe(applyPrefs);
  applyPrefs();
  grid.addEventListener('click', () => prefs.update((s) => ({ ...s, view: { ...s.view, grid: !s.view.grid } })));
  guides.addEventListener('click', () => prefs.update((s) => ({ ...s, view: { ...s.view, guides: !s.view.guides } })));
  createMenu({
    anchor: $('btn-settings'), label: 'Settings',
    items: () => [
      { heading: 'Density' },
      ...[['comfortable', 'Comfortable'], ['compact', 'Compact']].map(([v, label]) => ({ label, checked: prefs.get().density === v, onSelect: () => prefs.update((s) => ({ ...s, density: v })) })),
    ],
  });
  $('btn-theme').addEventListener('click', () => prefs.update((s) => ({ ...s, theme: nextTheme(s.theme) })));
  $('btn-surface').addEventListener('click', () => prefs.update((s) => ({ ...s, canvasSurface: { auto: 'light', light: 'dark', dark: 'auto' }[s.canvasSurface] })));
  const panels = createPanelManager({
    app: $('app'), rail: $('rail'), left: $('left'), splitLeft: $('split-left'), splitRight: $('split-right'),
    panes: { engines: $('pane-engines'), library: $('pane-library') }, prefs,
  });
  document.querySelectorAll('[data-toggle]').forEach((b) => b.addEventListener('click', () => (b.dataset.toggle === 'left' ? panels.toggleLeft() : panels.toggleRight())));
  $('btn-fit').addEventListener('click', () => canvas.fit());
  $('btn-100').addEventListener('click', () => canvas.actual());
  $('btn-full').addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else document.documentElement.requestFullscreen?.();
  });

  /* universal reset: the whole design and every view setting back to a fresh start, after confirmation.
     It is one undo step, and uploaded files stay in storage, so a mistake is recoverable. Workspace
     preferences (theme, layout, density) are the user's setup, not the design, so they stay. */
  const freshDoc = () => createDefaultDoc(registry, defaults, brand);
  const pristineJson = JSON.stringify(freshDoc());
  const isPristine = () => JSON.stringify(store.get()) === pristineJson && sourceUi.compare === 'remixed' && !sourceUi.kind;
  $('btn-reset').addEventListener('click', async () => {
    if (isPristine()) return;
    const ok = await confirmDialog({
      title: 'Reset everything?',
      body: 'The design returns to its starting state.',
      rows: [
        ['Resets', 'Engine and style, parameters, locks, colours, source, artboard, view'],
        ['Keeps', 'Theme, panel layout, saved designs, uploaded files'],
        ['Undo', 'Brings it back'],
      ],
      confirm: 'Reset everything', cancel: 'Cancel',
    });
    if (!ok) return;
    Object.assign(sourceUi, { kind: null, compare: 'remixed', split: 50 });
    previewColour = null;
    remixCount = 0;
    remixUi.strength = 1;
    store.update(() => freshDoc());
    canvas.fit();
    notice(null);
  });
  const fileName = (ext) => {
    const d = store.get();
    return `${safeName(d.project.name)}-${d.artboard.w}x${d.artboard.h}${d.artboard.unit}.${ext}`;
  };
  async function saveJson() {
    // the file carries the original artwork, so a design opens complete on another machine
    const { doc, skipped } = await lib.embed(store.get());
    downloadText(fileName('json'), serializeDoc(doc), 'application/json');
    if (skipped.length) notice(`Saved without ${skipped.join(', ')}: file too large to embed`, 7000);
  }
  // export always renders the document itself, so a palette preview can never leak into a file.
  // The image layer is embedded as a data: URL of the original bytes, so the file stands alone.
  async function exportRender() {
    const d = store.get();
    const la = d.source.kind === 'image' ? d.source.assets.image : null;
    const data = la && d.imageLayer.visible ? await lib.dataUrl(la.id) : null;
    const out = render(d, registry, { cache, sources: lib.runtime, imageHref: () => data });
    if (out.refused) return null;
    if (out.source?.pending) { notice('The source file is still loading. Try again in a moment.', 5000); return null; }
    if (out.imageLayer?.pending) { notice(`${la.name} is not available. Choose it again in Source.`, 5000); return null; }
    return { out, d };
  }
  async function exportSvg() {
    const r = await exportRender();
    if (!r) return;
    downloadText(fileName('svg'), r.out.svg, 'image/svg+xml');
    if (r.out.imageLayer?.present && r.d.imageLayer.mode !== 'normal') {
      notice('Exported with blend mode metadata. Figma may not keep the blend mode when it imports this SVG.', 9000);
    }
  }
  async function exportPng(scale) {
    const r = await exportRender();
    if (!r) return;
    const f = r.out.frame, bleedAu = convert(r.d.bleed, r.d.artboard.unit, f.unit);
    const px = (v) => convert(v, f.unit, 'px');
    try {
      const blob = await svgToPng(r.out.svg, { w: px(f.w + 2 * bleedAu) * scale, h: px(f.h + 2 * bleedAu) * scale, dpi: 96 * scale });
      downloadBlob(fileName(`${scale}x.png`), blob);
    } catch (e) { notice(e.message, 7000); }
  }
  async function saveAs() {
    const name = await promptDialog({ title: 'Save as', label: 'Project name', value: store.get().project.name, confirm: 'Save' });
    if (!name) return;
    store.update((s) => ({ ...s, project: { name: name.slice(0, 120) } }));
    await saveJson();
  }
  function renameProject() { const i = $('project-name'); i.focus(); i.select(); }
  async function newProject() {
    const ok = await confirmDialog({
      title: 'Start a new project?',
      body: 'The current design is replaced and Undo history is cleared. Save it first to keep a copy.',
      confirm: 'New project',
    });
    if (!ok) return;
    Object.assign(sourceUi, { kind: null, compare: 'remixed', split: 50 });
    previewColour = null; remixCount = 0; remixUi.strength = 1;
    store.reset(freshDoc());
    canvas.fit();
    notice(null);
  }
  createMenu({
    anchor: $('btn-project'), label: 'Project',
    items: () => [
      { label: 'New project', icon: 'file-plus', onSelect: newProject, disabled: isPristine() && !store.canUndo() },
      { label: 'Open…', icon: 'folder-open', onSelect: () => $('file-json').click() },
      { separator: true },
      { label: 'Save', icon: 'save', onSelect: saveJson },
      { label: 'Save as…', icon: 'copy', onSelect: saveAs },
      { separator: true },
      { label: 'Rename', icon: 'pencil', onSelect: renameProject },
    ],
  });
  createMenu({
    anchor: $('btn-export'), label: 'Export',
    items: () => [
      { heading: 'Export as' },
      { label: 'SVG', hint: '.svg', icon: 'file-code', onSelect: exportSvg, disabled: !!result?.refused },
      { label: 'PNG 1×', hint: '.png', icon: 'image', onSelect: () => exportPng(1), disabled: !!result?.refused },
      { label: 'PNG 2×', hint: '.png', icon: 'image', onSelect: () => exportPng(2), disabled: !!result?.refused },
      { label: 'PNG 4×', hint: '.png', icon: 'image', onSelect: () => exportPng(4), disabled: !!result?.refused },
      { label: 'JSON configuration', hint: '.json', icon: 'file-json', onSelect: saveJson },
    ],
  });
  $('file-json').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try {
      const p = parseDoc(await readFileText(f), registry, defaults, brand);
      if (!p.ok) { notice(`Import failed: ${p.error}`, 6000); return; }
      const rs = await lib.restore(p.doc);
      sourceUi.kind = null;
      store.reset(noLogo(rs.doc));
      const all = [...p.warnings, ...rs.warnings];
      if (all.length) notice(`Imported with ${all.length} fixes: ${all.slice(0, 3).join('; ')}`, 8000);
    } catch (err) { notice(err.message, 6000); }
  });

  /* ---------- saved configurations ---------- */
  const loadSaved = () => { try { return JSON.parse(lsGet(KEY_SAVED) ?? '[]'); } catch { return []; } };
  function drawSaved() {
    const ul = $('saved-list');
    ul.textContent = '';
    loadSaved().forEach((it, i) => {
      ul.append(h('li', {},
        h('button', { class: 'name', type: 'button', text: it.name, onclick: () => {
          const p = parseDoc(it.json, registry, defaults, brand);
          if (p.ok) store.reset(noLogo(p.doc));
        } }),
        h('button', { class: 'icon', type: 'button', 'aria-label': `Delete ${it.name}`, text: '×', onclick: () => {
          const list = loadSaved();
          list.splice(i, 1);
          lsSet(KEY_SAVED, JSON.stringify(list));
          drawSaved();
        } })));
    });
  }
  $('btn-saved-add').addEventListener('click', () => {
    const name = $('saved-name').value.trim() || store.get().project.name;
    const list = loadSaved().filter((x) => x.name !== name);
    list.unshift({ name, json: serializeDoc(store.get()) });
    lsSet(KEY_SAVED, JSON.stringify(list.slice(0, 50)));
    $('saved-name').value = '';
    drawSaved();
  });
  drawSaved();

  /* ---------- keyboard ---------- */
  window.addEventListener('keydown', (e) => {
    const t = e.target;
    if (t instanceof HTMLInputElement && ['text', 'search', 'number'].includes(t.type)) return;
    if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z') return;
    e.preventDefault();
    if (e.shiftKey) store.redo(); else store.undo();
  });

  lib.ensure(store.get());
  renderNow();
  requestAnimationFrame(() => requestAnimationFrame(() => document.documentElement.classList.remove('preload')));
  if (startupWarnings.length) notice(`Restored with ${startupWarnings.length} fixes`, 5000);

  // exposed for the browser test page and debugging; carries no secrets
  window.__jota = { store, registry, defaults, render: () => result, lib, sourceUi };
}

boot().catch((err) => {
  document.body.append(h('pre', { style: 'color:#ff8a7a;padding:16px;white-space:pre-wrap', text: `Failed to start: ${err.stack ?? err}` }));
});
