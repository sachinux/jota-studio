// Canvas: zoom, pan, fit, and the guide overlay. The artwork is the generated SVG string, injected as-is.
// Guides and grid live in a separate overlay and never enter the export.

export function createCanvas({ viewport, stage, art, overlay, compare }) {
  let view = { x: 0, y: 0, k: 1 };
  let box = { w: 100, h: 100 };       // artwork box in CSS px (artboard + bleed)
  let guides = { show: true, grid: false, bleed: 0, safe: 0, artW: 100, artH: 100 };
  let fittedOnce = false;
  let autoFit = true;      // true until the user zooms or pans
  let lastSize = { w: 0, h: 0 };

  const apply = () => { stage.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.k})`; };

  function fit(margin = 40, reserveBottom = 56) {  // reserveBottom keeps the floating view controls off the artboard
    const vw = viewport.clientWidth, vh = viewport.clientHeight;
    const availH = vh - margin * 2 - reserveBottom;
    const k = Math.max(0.02, Math.min((vw - margin * 2) / box.w, availH / box.h));
    view = { k, x: (vw - box.w * k) / 2, y: margin + (availH - box.h * k) / 2 };
    autoFit = true;
    apply();
  }
  function actual() {
    const vw = viewport.clientWidth, vh = viewport.clientHeight;
    view = { k: 1, x: (vw - box.w) / 2, y: (vh - box.h) / 2 };
    autoFit = false;
    apply();
  }
  function zoomAt(px, py, factor) {
    const k = Math.min(32, Math.max(0.02, view.k * factor));
    const f = k / view.k;
    view = { k, x: px - (px - view.x) * f, y: py - (py - view.y) * f };
    autoFit = false;
    apply();
  }

  viewport.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = viewport.getBoundingClientRect();
    if (e.ctrlKey || e.metaKey) zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * 0.01));
    else { view = { ...view, x: view.x - e.deltaX, y: view.y - e.deltaY }; autoFit = false; apply(); }
  }, { passive: false });

  let drag = null;
  viewport.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.button !== 1) return;
    if (e.target.closest('[data-no-pan]')) return;
    drag = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, id: e.pointerId };
    viewport.setPointerCapture(e.pointerId);
    viewport.classList.add('panning');
  });
  viewport.addEventListener('pointermove', (e) => {
    if (!drag) return;
    view = { ...view, x: drag.vx + e.clientX - drag.x, y: drag.vy + e.clientY - drag.y };
    autoFit = false;
    apply();
  });
  const stop = () => { drag = null; viewport.classList.remove('panning'); };
  viewport.addEventListener('pointerup', stop);
  viewport.addEventListener('pointercancel', stop);
  viewport.addEventListener('dblclick', () => fit());
  new ResizeObserver(() => {
    const w = viewport.clientWidth, h = viewport.clientHeight;
    if (!w || !h) return;
    if (!fittedOnce) { fit(); fittedOnce = true; }
    else if (autoFit) fit();
    else { view = { ...view, x: view.x + (w - lastSize.w) / 2, y: view.y + (h - lastSize.h) / 2 }; apply(); } // keep the same artwork point centred
    lastSize = { w, h };
  }).observe(viewport);

  function drawOverlay() {
    overlay.textContent = '';
    if (!guides.show && !guides.grid) return;
    const { bleed, safe, artW, artH } = guides;
    const mk = (cls, l, t, w, hgt) => {
      const e = document.createElement('div');
      e.className = cls;
      Object.assign(e.style, { left: `${l}px`, top: `${t}px`, width: `${w}px`, height: `${hgt}px` });
      overlay.append(e);
    };
    if (guides.grid) {
      const cell = Math.max(8, Math.min(artW, artH) / 12);
      const e = document.createElement('div');
      e.className = 'grid';
      Object.assign(e.style, { left: `${bleed}px`, top: `${bleed}px`, width: `${artW}px`, height: `${artH}px`, backgroundSize: `${cell}px ${cell}px` });
      overlay.append(e);
    }
    if (guides.show) {
      mk('box artboard', bleed, bleed, artW, artH);
      if (safe > 0) mk('box safe', bleed + safe, bleed + safe, artW - safe * 2, artH - safe * 2);
    }
  }

  return {
    /** svg: string, boxPx: {w,h} full viewBox in CSS px, guides: in CSS px */
    setArt(svg, boxPx, g, transparent) {
      const changed = boxPx.w !== box.w || boxPx.h !== box.h;
      box = boxPx;
      guides = { ...guides, ...g };
      stage.style.width = `${box.w}px`;
      stage.style.height = `${box.h}px`;
      art.innerHTML = svg;
      art.classList.toggle('checker', !!transparent);
      drawOverlay();
      if (changed && fittedOnce) fit();
    },
    setGuides(g) { guides = { ...guides, ...g }; drawOverlay(); },
    /**
     * Preview-only view of the original source, placed as the remix sees it. Never part of the export.
     * c = { mode: 'original'|'split', pos, url, box: {left, top, w, h}, img: {cx, cy, w, h, rot} } in stage px, or null.
     */
    setCompare(c) {
      if (!compare) return;
      compare.hidden = !c;
      if (!c) return;
      let img = compare.querySelector('img'), line = compare.querySelector('.divider');
      if (!img) { img = document.createElement('img'); img.alt = ''; img.draggable = false; line = document.createElement('i'); line.className = 'divider'; compare.append(img, line); }
      Object.assign(compare.style, { left: `${c.box.left}px`, top: `${c.box.top}px`, width: `${c.box.w}px`, height: `${c.box.h}px`, clipPath: c.mode === 'split' ? `inset(0 ${100 - c.pos}% 0 0)` : 'none' });
      if (img.dataset.url !== c.url) { img.src = c.url; img.dataset.url = c.url; }
      Object.assign(img.style, { left: `${c.img.cx - c.box.left - c.img.w / 2}px`, top: `${c.img.cy - c.box.top - c.img.h / 2}px`, width: `${c.img.w}px`, height: `${c.img.h}px`, transform: `rotate(${c.img.rot}deg)` });
      line.hidden = c.mode !== 'split';
      line.style.left = `calc(${c.pos}% - 4px)`;
    },
    fit, actual,
    getView: () => ({ ...view }),
    zoomBy(f) { zoomAt(viewport.clientWidth / 2, viewport.clientHeight / 2, f); },
  };
}
