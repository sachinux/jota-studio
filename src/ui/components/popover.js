// Floating popover anchored to a trigger. One at a time. Closes on outside press, Escape and resize, and
// returns focus to the trigger. Positions itself inside the viewport and flips above when there is no room.
// Browser-only.

import { h } from '../../controls/fields.js';

let current = null;
export const isPopoverOpen = () => current !== null;
export const closeAllPopovers = () => current?.close('programmatic');

/**
 * @param anchor   trigger element
 * @param label    accessible name of the popover
 * @param build    (api) => HTMLElement | { el, sync? }   content, built every time the popover opens
 * @param onClose  (reason) => void
 * @param width    css width in px
 */
export function createPopover({ anchor, label, build, onClose, width = 360, className = '' }) {
  let el = null, content = null, ac = null;

  function place() {
    if (!el) return;
    const gap = 8, m = 12;
    const a = anchor.getBoundingClientRect();
    const w = Math.min(width, innerWidth - m * 2);
    el.style.width = `${w}px`;
    const left = Math.min(Math.max(m, a.left), Math.max(m, innerWidth - w - m));
    const below = innerHeight - a.bottom - gap - m;
    const above = a.top - gap - m;
    const useBelow = below >= 320 || below >= above;
    const room = Math.max(160, useBelow ? below : above);
    el.style.maxHeight = `${room}px`;
    el.style.left = `${left}px`;
    if (useBelow) { el.style.top = `${a.bottom + gap}px`; el.style.bottom = ''; }
    else { el.style.bottom = `${innerHeight - a.top + gap}px`; el.style.top = ''; }
  }

  function close(reason = 'programmatic') {
    if (!el) return;
    ac.abort();
    el.remove();
    el = null;
    if (current === api) current = null;
    anchor.setAttribute('aria-expanded', 'false');
    if (reason !== 'outside') anchor.focus({ preventScroll: true });
    onClose?.(reason);
  }

  function open() {
    if (el) return;
    current?.close('programmatic');
    ac = new AbortController();
    const { signal } = ac;
    content = build(api);
    const node = content.el ?? content;
    el = h('div', { class: `popover floating ${className}`.trim(), role: 'dialog', 'aria-label': label }, node);
    document.body.append(el);
    anchor.setAttribute('aria-expanded', 'true');
    place();
    current = api;
    document.addEventListener('pointerdown', (e) => { if (!el.contains(e.target) && !anchor.contains(e.target)) close('outside'); }, { signal, capture: true });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); close('escape'); } }, { signal });
    window.addEventListener('resize', place, { signal });
    el.querySelector('input, button, [tabindex]')?.focus({ preventScroll: true });
  }

  const api = {
    open, close,
    toggle: () => (el ? close('programmatic') : open()),
    isOpen: () => el !== null,
    sync: () => content?.sync?.(),
    get el() { return el; },
  };
  anchor.setAttribute('aria-haspopup', 'dialog');
  anchor.setAttribute('aria-expanded', 'false');
  return api;
}
