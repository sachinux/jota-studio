// Edit Palette popover: the only place individual colours and HEX values appear. Protected master colours
// are shown but cannot be changed. Browser-only.

import { h } from '../../controls/fields.js';
import { icon } from '../icons.js';
import { createPopover } from './popover.js';

const HEX = /^#[0-9a-f]{6}$/i;
const ROLE_LABEL = [['background', 'Background'], ['foreground', 'Primary'], ['secondary', 'Secondary'], ['accent', 'Accent']];

/**
 * @param palette  () => [{ hex, name, protected, shipped }]
 * @param roles    () => roles map (role -> slot)
 * @param edited   () => boolean
 * @param onEdit   (slot, hex) => void     live, coalesced by the caller
 * @param onEnd    () => void              end of an edit gesture
 * @param onReset  () => void
 */
export function createPaletteEditor({ anchor, palette, roles, edited, onEdit, onEnd, onReset }) {
  function build(pop) {
    const rows = [];
    const body = h('div', { class: 'pal-edit' });
    const reset = h('button', { type: 'button', class: 'btn', onclick: () => onReset() }, icon('rotate-ccw', { size: 16 }), 'Reset to original');

    palette().forEach((col, i) => {
      const picker = h('input', { type: 'color', 'aria-label': `Colour ${i + 1}`, disabled: col.protected });
      const txt = h('input', { class: 'text', type: 'text', maxlength: 7, 'aria-label': `Colour ${i + 1} HEX`, disabled: col.protected });
      const role = h('span', { class: 'role' });
      const lock = h('span', { class: 'badge protected' }, icon('lock', { size: 12 }), 'Protected');
      lock.hidden = !col.protected;
      const apply = (v) => {
        const hex = v.startsWith('#') ? v : `#${v}`;
        if (!HEX.test(hex)) { txt.value = palette()[i].hex; return; }
        onEdit(i, hex.toUpperCase());
      };
      picker.addEventListener('input', () => apply(picker.value));
      picker.addEventListener('change', () => onEnd());
      txt.addEventListener('change', () => { apply(txt.value.trim()); onEnd(); });
      const row = h('div', { class: 'hexrow' }, picker, txt, role, lock);
      rows.push({ picker, txt, role });
      body.append(row);
    });

    function sync() {
      const pal = palette(), r = roles();
      pal.forEach((col, i) => {
        const x = rows[i];
        if (!x) return;
        if (document.activeElement !== x.picker) x.picker.value = col.hex.toLowerCase();
        if (document.activeElement !== x.txt) x.txt.value = col.hex;
        x.role.textContent = ROLE_LABEL.filter(([k]) => r[k] === i).map(([, l]) => l)[0] ?? '';
      });
      reset.disabled = !edited();
    }
    sync();
    return { el: h('div', { class: 'pal-pop' }, h('div', { class: 't-section', text: 'Edit palette' }), body, h('div', { class: 'pal-foot' }, h('span'), reset)), sync };
  }
  return createPopover({ anchor, label: 'Edit palette', build, width: 340 });
}
