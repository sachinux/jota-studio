// Dropdown menu (browser only), built on the popover: one open at a time, closes on outside press, Escape and
// resize, and returns focus to its trigger. Adds menu semantics and keyboard use: Arrow keys, Home and End move,
// Enter and Space activate. Items are read when the menu opens, so labels and enabled states are always current.

import { h } from '../../controls/fields.js';
import { icon } from '../icons.js';
import { createPopover } from './popover.js';

/**
 * items() -> [{ label, icon?, hint?, onSelect, disabled?, danger?, checked? } | { separator: true } | { heading }]
 * `checked` (true or false) makes the item a radio-style choice.
 */
export function createMenu({ anchor, label, items, width = 236 }) {
  const pop = createPopover({
    anchor, label, width, className: 'menu-pop',
    build: (api) => {
      const list = h('div', { class: 'menu-list', role: 'menu', 'aria-label': label });
      for (const it of items()) {
        if (it.separator) { list.append(h('div', { class: 'menu-sep', role: 'separator' })); continue; }
        if (it.heading) { list.append(h('div', { class: 'menu-label', text: it.heading })); continue; }
        const radio = it.checked !== undefined;
        const b = h('button', {
          type: 'button', role: radio ? 'menuitemradio' : 'menuitem', tabindex: '-1', disabled: !!it.disabled,
          class: `menu-item${it.danger ? ' is-danger' : ''}${it.checked ? ' is-selected' : ''}`,
          'aria-checked': radio ? String(!!it.checked) : false,
        }, it.icon ? icon(it.icon, { size: 18 }) : h('span', { class: 'menu-gap' }), h('span', { class: 'menu-text', text: it.label }),
        it.checked ? h('span', { class: 'trail' }, icon('check', { size: 16 })) : it.hint ? h('span', { class: 'trail', text: it.hint }) : null);
        b.addEventListener('click', () => { api.close('programmatic'); it.onSelect?.(); });
        list.append(b);
      }
      const enabled = () => [...list.querySelectorAll('button:not(:disabled)')];
      list.addEventListener('keydown', (e) => {
        const all = enabled();
        const i = all.indexOf(document.activeElement);
        let n = null;
        if (e.key === 'ArrowDown') n = all[(i + 1) % all.length];
        else if (e.key === 'ArrowUp') n = all[(i - 1 + all.length) % all.length];
        else if (e.key === 'Home') n = all[0];
        else if (e.key === 'End') n = all[all.length - 1];
        else if (e.key === 'Tab') { api.close('programmatic'); return; }
        if (n) { e.preventDefault(); n.focus(); }
      });
      queueMicrotask(() => enabled()[0]?.focus({ preventScroll: true }));
      return list;
    },
  });
  anchor.setAttribute('aria-haspopup', 'menu');
  anchor.addEventListener('click', () => pop.toggle());
  return pop;
}
