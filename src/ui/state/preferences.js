// UI preferences: workspace settings, never artwork. Separate storage key from the document, versioned,
// sanitised on load so a corrupt or old value can never break the interface. Storage is injected so
// the logic runs under node:test.

export const PREF_KEY = 'jota.prefs';
export const PREF_VERSION = 1;

export const LIMITS = {
  leftWidth: [220, 480],
  rightWidth: [280, 480],
  maxList: 50,
  maxRecents: 8,
  maxSections: 64,
};

export const DEFAULT_PREFS = Object.freeze({
  version: PREF_VERSION,
  theme: 'system',
  canvasSurface: 'auto',
  density: 'comfortable',
  layout: { rail: 'engines', leftOpen: true, leftWidth: 280, rightOpen: true, rightWidth: 320 },
  view: { grid: false, guides: true },
  sections: {},
  favourites: { styles: [], palettes: [] },
  recents: { styles: [], palettes: [] },
});

const oneOf = (v, list, d) => (list.includes(v) ? v : d);
const clampNum = (v, [lo, hi], d) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : d);
const bool = (v, d) => (typeof v === 'boolean' ? v : d);
const idList = (v) => (Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === 'string' && x.length > 0 && x.length < 80))].slice(0, LIMITS.maxList) : []);

/** Rebuild valid preferences from anything. Never throws. */
export function sanitisePrefs(raw) {
  const d = DEFAULT_PREFS;
  const r = raw && typeof raw === 'object' ? raw : {};
  const layout = r.layout && typeof r.layout === 'object' ? r.layout : {};
  const view = r.view && typeof r.view === 'object' ? r.view : {};
  const sections = {};
  if (r.sections && typeof r.sections === 'object') {
    for (const [scope, map] of Object.entries(r.sections).slice(0, LIMITS.maxSections)) {
      if (!map || typeof map !== 'object') continue;
      const clean = {};
      for (const [title, open] of Object.entries(map).slice(0, LIMITS.maxSections)) if (typeof open === 'boolean') clean[title] = open;
      sections[scope] = clean;
    }
  }
  return {
    version: PREF_VERSION,
    theme: oneOf(r.theme, ['system', 'light', 'dark'], d.theme),
    canvasSurface: oneOf(r.canvasSurface, ['auto', 'light', 'dark'], d.canvasSurface),
    density: oneOf(r.density, ['comfortable', 'compact'], d.density),
    layout: {
      rail: oneOf(layout.rail, ['engines', 'library'], d.layout.rail),
      leftOpen: bool(layout.leftOpen, d.layout.leftOpen),
      leftWidth: clampNum(layout.leftWidth, LIMITS.leftWidth, d.layout.leftWidth),
      rightOpen: bool(layout.rightOpen, d.layout.rightOpen),
      rightWidth: clampNum(layout.rightWidth, LIMITS.rightWidth, d.layout.rightWidth),
    },
    view: { grid: bool(view.grid, d.view.grid), guides: bool(view.guides, d.view.guides) },
    sections,
    favourites: { styles: idList(r.favourites?.styles), palettes: idList(r.favourites?.palettes) },
    recents: { styles: idList(r.recents?.styles), palettes: idList(r.recents?.palettes) },
  };
}

/**
 * @param storage { getItem(key), setItem(key, value) } or null
 */
export function createPreferences(storage) {
  let state;
  try { state = sanitisePrefs(JSON.parse(storage?.getItem(PREF_KEY) ?? 'null')); } catch { state = sanitisePrefs(null); }
  const listeners = new Set();

  const persist = () => { try { storage?.setItem(PREF_KEY, JSON.stringify(state)); } catch { /* storage unavailable or full */ } };

  return {
    get: () => state,
    /** fn(state) -> partial or full next state; result is re-sanitised, so invalid values cannot be stored */
    update(fn) {
      const next = sanitisePrefs(fn(state));
      if (JSON.stringify(next) === JSON.stringify(state)) return;
      state = next;
      persist();
      listeners.forEach((l) => l(state));
    },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    isFavourite: (kind, id) => state.favourites[kind]?.includes(id) ?? false,
    toggleFavourite(kind, id) {
      if (!(kind in state.favourites)) return;
      this.update((s) => {
        const list = s.favourites[kind];
        return { ...s, favourites: { ...s.favourites, [kind]: list.includes(id) ? list.filter((x) => x !== id) : [id, ...list] } };
      });
    },
    /** Most recent first, no duplicates, capped. Called when a choice is applied, never while previewing. */
    pushRecent(kind, id) {
      if (!(kind in state.recents)) return;
      this.update((s) => ({ ...s, recents: { ...s.recents, [kind]: [id, ...s.recents[kind].filter((x) => x !== id)].slice(0, LIMITS.maxRecents) } }));
    },
    /** Section expansion: scope is an engine id or '_shared'. */
    sectionOpen(scope, title, fallback) {
      const v = state.sections[scope]?.[title];
      return typeof v === 'boolean' ? v : fallback;
    },
    setSectionOpen(scope, title, open) {
      this.update((s) => ({ ...s, sections: { ...s.sections, [scope]: { ...(s.sections[scope] ?? {}), [title]: open } } }));
    },
  };
}
