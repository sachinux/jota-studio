// Confirmation dialog (browser only). Built on the native <dialog>, so the page behind is inert, focus is trapped,
// Escape cancels and focus returns to the control that opened it. Resolves true only on an explicit confirm.
// Error prevention: focus starts on Cancel, so Enter never confirms by accident.

import { h } from '../../controls/fields.js';
import { closeAllPopovers } from './popover.js';

let seq = 0;

/**
 * @param title    short question
 * @param body     one sentence of consequence
 * @param rows     [[label, text], ...] shown under the body (what changes, what stays)
 * @param confirm  label of the confirming button, a verb
 * @returns Promise<boolean>
 */
export function confirmDialog({ title, body, rows = [], confirm = 'Confirm', cancel = 'Cancel' }) {
  closeAllPopovers();
  const id = `dlg-${++seq}`;
  return new Promise((resolve) => {
    const cancelBtn = h('button', { type: 'button', class: 'btn', text: cancel, autofocus: true });
    const okBtn = h('button', { type: 'button', class: 'btn primary', text: confirm });
    const dlg = h('dialog', { class: 'modal', 'aria-labelledby': `${id}-t`, 'aria-describedby': `${id}-b` },
      h('div', { class: 'dialog' },
        h('div', { class: 't-major', id: `${id}-t`, text: title }),
        h('div', { class: 't-support', id: `${id}-b`, text: body }),
        rows.length ? h('dl', { class: 'dialog-rows' }, rows.flatMap(([k, v]) => [h('dt', { text: k }), h('dd', { text: v })])) : null,
        h('div', { class: 'dialog-actions' }, cancelBtn, okBtn)));
    let result = false;
    okBtn.addEventListener('click', () => { result = true; dlg.close(); });
    cancelBtn.addEventListener('click', () => dlg.close());
    // a press on the backdrop (outside the panel) cancels
    dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
    dlg.addEventListener('close', () => { dlg.remove(); resolve(result); });
    document.body.append(dlg);
    dlg.showModal();
    cancelBtn.focus();
  });
}

/**
 * Ask for one line of text. Resolves to the trimmed text, or null when cancelled. Focus starts in the field,
 * Enter confirms, Escape cancels. Empty text cannot be confirmed.
 */
export function promptDialog({ title, label, value = '', confirm = 'Save', cancel = 'Cancel', max = 120 }) {
  closeAllPopovers();
  const id = `dlg-${++seq}`;
  return new Promise((resolve) => {
    const input = h('input', { type: 'text', class: 'text', id: `${id}-i`, value, maxlength: String(max), autocomplete: 'off', spellcheck: 'false' });
    const cancelBtn = h('button', { type: 'button', class: 'btn', text: cancel });
    const okBtn = h('button', { type: 'button', class: 'btn primary', text: confirm });
    const dlg = h('dialog', { class: 'modal', 'aria-labelledby': `${id}-t` },
      h('form', { class: 'dialog', method: 'dialog' },
        h('div', { class: 't-major', id: `${id}-t`, text: title }),
        h('label', { class: 'field', for: `${id}-i` }, h('span', { class: 'label', text: label }), input),
        h('div', { class: 'dialog-actions' }, cancelBtn, okBtn)));
    let result = null;
    const sync = () => { okBtn.disabled = !input.value.trim(); };
    input.addEventListener('input', sync);
    dlg.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); if (input.value.trim()) { result = input.value.trim(); dlg.close(); } });
    okBtn.type = 'submit';
    cancelBtn.addEventListener('click', () => dlg.close());
    dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
    dlg.addEventListener('close', () => { dlg.remove(); resolve(result); });
    sync();
    document.body.append(dlg);
    dlg.showModal();
    input.focus();
    input.select();
  });
}
