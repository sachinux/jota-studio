// Panel manager: collapsible, resizable left discovery panel and right inspector. Persists sizes.
// Resizing only changes the viewport box. The canvas keeps its centre or refits, so artwork is never distorted.

import { LIMITS } from '../state/preferences.js';

export function createPanelManager({ app, rail, left, splitLeft, splitRight, panes, prefs, onChange }) {
  const L = () => prefs.get().layout;
  // Below 1024px the side panels are overlay drawers. Their open state is per session, so a narrow screen
  // never overwrites the saved desktop layout and always starts with the canvas fully visible.
  const narrowMQ = window.matchMedia('(max-width: 1023px)');
  const session = { leftOpen: false, rightOpen: false };
  const isOpen = (side) => (narrowMQ.matches ? session[`${side}Open`] : L()[`${side}Open`]);

  function render() {
    const l = L();
    const narrow = narrowMQ.matches;
    const lo = isOpen('left'), ro = isOpen('right');
    app.dataset.narrow = String(narrow);
    app.style.setProperty('--left-w', `${lo && !narrow ? l.leftWidth : 0}px`);
    app.style.setProperty('--right-w', `${ro && !narrow ? l.rightWidth : 0}px`);
    app.style.setProperty('--drawer-left-w', `${l.leftWidth}px`);
    app.style.setProperty('--drawer-right-w', `${l.rightWidth}px`);
    app.dataset.left = lo ? 'open' : 'closed';
    app.dataset.right = ro ? 'open' : 'closed';
    left.hidden = !lo;
    splitLeft.hidden = !lo || narrow;
    splitRight.hidden = !ro || narrow;
    document.getElementById('right').hidden = !ro;
    rail.querySelectorAll('[data-rail]').forEach((b) => {
      const on = b.dataset.rail === l.rail && lo;
      b.setAttribute('aria-pressed', String(on));
      b.classList.toggle('on', on);
    });
    for (const [k, el] of Object.entries(panes)) el.hidden = k !== l.rail;
    splitLeft.setAttribute('aria-valuenow', String(l.leftWidth));
    splitRight.setAttribute('aria-valuenow', String(l.rightWidth));
    for (const b of document.querySelectorAll('[data-toggle]')) {
      b.setAttribute('aria-pressed', String(isOpen(b.dataset.toggle)));
    }
    onChange?.();
  }

  const setLayout = (patch) => prefs.update((s) => ({ ...s, layout: { ...s.layout, ...patch } }));
  const setOpen = (side, value) => {
    if (narrowMQ.matches) { session[`${side}Open`] = value; if (value) session[side === 'left' ? 'rightOpen' : 'leftOpen'] = false; render(); } // one drawer at a time
    else setLayout({ [`${side}Open`]: value });
  };

  function wireSplitter(el, side) {
    const key = side === 'left' ? 'leftWidth' : 'rightWidth';
    const openKey = side === 'left' ? 'leftOpen' : 'rightOpen';
    const [lo, hi] = LIMITS[key];
    el.setAttribute('role', 'separator');
    el.setAttribute('aria-orientation', 'vertical');
    el.setAttribute('aria-valuemin', String(lo));
    el.setAttribute('aria-valuemax', String(hi));
    el.tabIndex = 0;
    let drag = null;
    el.addEventListener('pointerdown', (e) => {
      drag = { x: e.clientX, w: L()[key] };
      el.setPointerCapture(e.pointerId);
      app.classList.add('resizing');
    });
    el.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x;
      setLayout({ [key]: drag.w + (side === 'left' ? dx : -dx) });
    });
    const end = () => { drag = null; app.classList.remove('resizing'); };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('dblclick', () => setLayout({ [openKey]: false }));
    void openKey;
    el.addEventListener('keydown', (e) => {
      const step = e.shiftKey ? 64 : 16;
      const dir = side === 'left' ? 1 : -1;
      let w = L()[key];
      if (e.key === 'ArrowLeft') w -= step * dir;
      else if (e.key === 'ArrowRight') w += step * dir;
      else if (e.key === 'Home') w = lo;
      else if (e.key === 'End') w = hi;
      else if (e.key === 'Enter') { setLayout({ [openKey]: false }); return; }
      else return;
      e.preventDefault();
      setLayout({ [key]: w });
    });
  }
  wireSplitter(splitLeft, 'left');
  wireSplitter(splitRight, 'right');

  rail.addEventListener('click', (e) => {
    const b = e.target.closest('[data-rail]');
    if (!b) return;
    const l = L();
    // selecting the active item collapses the panel; selecting another switches content
    if (b.dataset.rail === l.rail && isOpen('left')) setOpen('left', false);
    else { setLayout({ rail: b.dataset.rail }); setOpen('left', true); }
  });
  narrowMQ.addEventListener('change', render);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && narrowMQ.matches && (session.leftOpen || session.rightOpen)) { session.leftOpen = session.rightOpen = false; render(); }
  });

  // wrapped headers change height on narrow screens; drawers need to start below the real header
  const toolbar = document.getElementById('toolbar');
  new ResizeObserver(() => app.style.setProperty('--toolbar-h', `${toolbar.offsetHeight}px`)).observe(toolbar);

  prefs.subscribe(render);
  render();

  return {
    toggleLeft: () => setOpen('left', !isOpen('left')),
    toggleRight: () => setOpen('right', !isOpen('right')),
    closeDrawers: () => { if (narrowMQ.matches) { session.leftOpen = session.rightOpen = false; render(); } },
  };
}
