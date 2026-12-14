// Style library: one collapsible accordion per engine, each a grid of thumbnail cards.
// Selecting a card switches the style. Thumbnails render lazily when a card scrolls into view and repaint
// (without regenerating geometry) a moment after the palette changes. Browser only.

import { h } from '../../controls/fields.js';
import { icon } from '../icons.js';
import { ENGINES } from '../../engines/index.js';
import { setStyle } from '../../controls/panel.js';
import { createThumbnails } from '../thumbnails.js';

export function createStyleLibrary(root, { store, registry, defaults, prefs }) {
  const thumbs = createThumbnails({ registry, defaults });
  const cards = new Map();   // card element -> { engineId, styleId, img, key, want }
  const visible = new Set();
  const sections = new Map(); // engine id -> details element
  let lastColour = store.get().colour;
  let lastEngine = store.get().engine.id;
  let refreshTimer = 0;

  const observer = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (e.isIntersecting) { visible.add(e.target); load(e.target); } else visible.delete(e.target);
    }
  }, { rootMargin: '120px 0px' });

  function load(card) {
    const s = cards.get(card);
    const colour = store.get().colour;
    const key = thumbs.keyOf(s.engineId, s.styleId, colour);
    if (s.key === key) return;
    s.want = key;
    thumbs.request(s.engineId, s.styleId, colour, (url, k) => {
      if (s.want !== k || !url) return;
      if (s.key) thumbs.unpin(s.key);
      s.key = k;
      thumbs.pin(k);
      if (!s.img) { s.img = h('img', { alt: '', draggable: false, decoding: 'async' }); card.querySelector('.card-thumb').append(s.img); }
      s.img.src = url;
    }, () => s.want === key && card.isConnected);
  }

  function build() {
    root.textContent = '';
    const active = store.get().engine.id;
    for (const eng of ENGINES) {
      const body = h('div', { class: 'body lib-grid' });
      const det = h('details', { class: 'lib-engine' },
        h('summary', {}, h('span', { class: 'lib-title' }, h('span', { text: eng.label }), h('span', { class: 'lib-count', text: String(eng.styles.length) }))),
        body);
      det.open = prefs.sectionOpen('_library', eng.label, eng.id === active);
      det.addEventListener('toggle', () => prefs.setSectionOpen('_library', eng.label, det.open));
      sections.set(eng.id, det);
      for (const st of eng.styles) {
        const btn = h('button', { type: 'button', class: 'card-main', 'aria-pressed': 'false', onclick: () => setStyle(store, eng.id, st.id) },
          h('div', { class: 'card-thumb' }),
          h('div', { class: 'card-meta' }, h('span', { class: 'name', text: st.label })));
        const card = h('div', { class: 'card style-card' }, btn, h('span', { class: 'card-check' }, icon('check', { size: 14 })));
        cards.set(card, { engineId: eng.id, styleId: st.id, img: null, key: null, want: null });
        body.append(card);
        observer.observe(card);
      }
      root.append(det);
    }
    mark();
  }

  function mark() {
    const { id, style } = store.get().engine;
    for (const [card, s] of cards) {
      const on = s.engineId === id && s.styleId === style;
      card.classList.toggle('is-selected', on);
      card.firstElementChild.setAttribute('aria-pressed', String(on));
    }
  }

  function sync() {
    const d = store.get();
    mark();
    if (d.engine.id !== lastEngine) {
      lastEngine = d.engine.id;
      const det = sections.get(lastEngine);
      if (det && !det.open) det.open = true;
    }
    if (d.colour !== lastColour) {
      lastColour = d.colour;
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => { for (const card of visible) load(card); }, 200);
    }
  }

  build();
  return { sync };
}
