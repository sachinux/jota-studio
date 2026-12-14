// Theme: sets data-theme on <html>. Only interface tokens change; the artwork SVG is never touched.

const THEMES = ['system', 'light', 'dark'];

export function resolveTheme(pref, systemDark) {
  return pref === 'system' ? (systemDark ? 'dark' : 'light') : pref;
}

export function nextTheme(pref) {
  return THEMES[(THEMES.indexOf(pref) + 1) % THEMES.length];
}

export function createTheme({ root = document.documentElement, matchMedia = window.matchMedia.bind(window) } = {}) {
  const mq = matchMedia('(prefers-color-scheme: dark)');
  let pref = 'system';
  const apply = () => { root.dataset.theme = resolveTheme(pref, mq.matches); root.dataset.themePref = pref; };
  mq.addEventListener('change', apply);
  return {
    set(p) { pref = THEMES.includes(p) ? p : 'system'; apply(); },
    get: () => pref,
  };
}

export function applyCanvasSurface(value, root = document.documentElement) {
  if (value === 'light' || value === 'dark') root.dataset.canvas = value; else delete root.dataset.canvas;
}
