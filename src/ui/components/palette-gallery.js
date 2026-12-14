// Palette gallery: search, category chips, favourites, recents, then every collection. Each palette is a
// colour strip plus its name. Hovering or focusing a palette previews it on the artwork; clicking applies it.
// Previews never touch the document. Browser-only.

import { h } from '../../controls/fields.js';
import { icon } from '../icons.js';
import { groupByCollection, searchPalettes, getPalette } from '../../colour/palette-registry.js';
import { createPopover } from './popover.js';

export function strip(colours, cls = '') {
  return h('div', { class: `palette-strip ${cls}`.trim(), 'aria-hidden': 'true' }, colours.map((c) => h('i', { style: `background:${c.hex ?? c}` })));
}

/**
 * @param registry  palette registry
 * @param prefs     preferences store (favourites, recents)
 * @param current   () => active palette id
 * @param onPreview (paletteId | null) => void   live preview, no document change
 * @param onApply   (paletteId) => void
 * @param onRandom  () => void
 */
export function createPaletteGallery({ anchor, registry, prefs, current, onPreview, onApply, onRandom }) {
  const KIND = 'palettes';

  function build(pop) {
    let query = '', tag = null;
    const search = h('input', { class: 'text', type: 'search', 'aria-label': 'Search palettes', placeholder: 'Search palettes', autocomplete: 'off', spellcheck: 'false' });
    const tags = h('div', { class: 'pal-tags', role: 'group', 'aria-label': 'Palette categories' });
    const list = h('div', { class: 'pal-list' });
    const count = h('span', { class: 'cap' });

    const byId = (ids) => ids.map((id) => getPalette(registry, id)).filter(Boolean);

    function card(p) {
      const fav = prefs.isFavourite(KIND, p.id);
      const selected = p.id === current();
      const main = h('button', { type: 'button', class: 'pal-main', 'data-id': p.id, 'aria-label': `${p.name}${selected ? ', selected' : ''}`, 'aria-pressed': String(selected) },
        strip(p.colours),
        h('span', { class: 'card-meta' }, h('span', { class: 'name', text: p.name })));
      main.addEventListener('click', () => { onPreview(null); onApply(p.id); pop.close('apply'); });
      main.addEventListener('focus', () => onPreview(p.id));
      const star = h('button', { type: 'button', class: `icon${fav ? ' on' : ''}`, 'aria-label': `${fav ? 'Remove' : 'Add'} ${p.name} ${fav ? 'from' : 'to'} favourites`, 'aria-pressed': String(fav) }, icon('star', { size: 14 }));
      star.addEventListener('click', (e) => { e.stopPropagation(); prefs.toggleFavourite(KIND, p.id); renderList(); list.querySelector(`[data-fav="${CSS.escape(p.id)}"]`)?.focus({ preventScroll: true }); });
      star.setAttribute('data-fav', p.id);
      const el = h('div', { class: `card palette-card pal-card${selected ? ' is-selected' : ''}` },
        main,
        h('span', { class: 'card-check' }, icon('check', { size: 14 })),
        h('div', { class: `card-actions${fav ? ' pinned' : ''}` }, star));
      el.addEventListener('pointerenter', () => onPreview(p.id));
      return el;
    }

    const group = (title, palettes) => h('section', { class: 'pal-group', 'aria-label': title },
      h('h4', { text: title }), h('div', { class: 'pal-grid' }, palettes.map(card)));

    function renderList() {
      const top = list.scrollTop;
      list.replaceChildren();
      const searching = query.trim() !== '' || tag !== null;
      let shown = 0;
      if (searching) {
        const hits = searchPalettes(registry, query, { tag });
        shown = hits.length;
        if (!hits.length) list.append(h('div', { class: 'empty' }, icon('search', { size: 22 }), h('div', { class: 't-section', text: 'No palettes found' })));
        for (const g of groupByCollection(registry, hits)) list.append(group(g.name, g.palettes));
      } else {
        shown = registry.palettes.length;
        const favs = byId(prefs.get().favourites[KIND]);
        const recents = byId(prefs.get().recents[KIND]);
        if (favs.length) list.append(group('Favourites', favs));
        if (recents.length) list.append(group('Recently used', recents));
        for (const g of groupByCollection(registry)) list.append(group(g.name, g.palettes));
      }
      count.textContent = `${shown} ${shown === 1 ? 'palette' : 'palettes'}`;
      list.scrollTop = top;
    }

    function renderTags() {
      tags.replaceChildren(...registry.tags.map((t) => h('button', {
        type: 'button', class: `chip${tag === t.id ? ' on' : ''}`, text: t.name, 'aria-pressed': String(tag === t.id),
        onclick: () => { tag = tag === t.id ? null : t.id; renderTags(); renderList(); },
      })));
    }

    search.addEventListener('input', () => { query = search.value; renderList(); });
    list.addEventListener('pointerleave', () => onPreview(null));
    list.addEventListener('keydown', (e) => {
      const keys = ['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'];
      if (!keys.includes(e.key)) return;
      const items = [...list.querySelectorAll('.pal-main')];
      const i = items.indexOf(document.activeElement);
      if (i < 0) return;
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 2 : e.key === 'ArrowUp' ? -2 : e.key === 'ArrowRight' ? 1 : -1;
      items[Math.min(items.length - 1, Math.max(0, i + step))].focus();
    });
    search.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown') { e.preventDefault(); list.querySelector('.pal-main')?.focus(); } });

    const random = h('button', { type: 'button', class: 'btn', onclick: () => { onPreview(null); onRandom(); pop.close('apply'); } }, icon('dices', { size: 16 }), 'Random palette');
    const field = h('div', { class: 'pal-search' }, icon('search', { size: 16 }), search);

    renderTags();
    renderList();
    const el = h('div', { class: 'pal-pop' }, field, tags, list, h('div', { class: 'pal-foot' }, count, random));
    return { el, sync: renderList };
  }

  return createPopover({
    anchor, label: 'Palette library', build, width: 400, className: 'pal-popover',
    onClose: () => onPreview(null),
  });
}
