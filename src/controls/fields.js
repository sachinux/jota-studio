// Small DOM helpers and the generic parameter field (slider + editable number + lock + reset).
// Browser-only. Every number gets both inputs; the slider is never the only way in.

import { icon } from '../ui/icons.js';

export function h(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v === null || v === undefined) continue;
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'text') e.textContent = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) e.append(kid);
  return e;
}

const ICON_FOR = { lock: 'lock', unlock: 'lock-open', reset: 'rotate-ccw', shuffle: 'shuffle' };

export function iconButton(name, label, onclick, on = false) {
  const b = h('button', { class: `icon${on ? ' on' : ''}`, type: 'button', 'aria-label': label, 'aria-pressed': name.startsWith('lock') || name === 'unlock' ? String(on) : false, onclick });
  b.append(icon(ICON_FOR[name], { size: 14 }));
  return b;
}

export function decimalsOf(step) {
  const s = String(step ?? 1);
  return s.includes('.') ? s.split('.')[1].length : 0;
}

const fmtVal = (v, step) => (Number.isFinite(v) ? v.toFixed(decimalsOf(step)) : '');

/**
 * hooks = {
 *   get(): current value,
 *   commit(value, {gesture}): apply (gesture string coalesces undo steps),
 *   end(): gesture finished,
 *   locked?(): bool, toggleLock?(), reset?()
 * }
 * Returns { root, sync() }.
 */
export function makeField(d, hooks) {
  const root = h('div', { class: 'field' });
  const head = h('div', { class: 'head' }, h('span', { class: 'label', text: d.unit && !['%', '°', '×'].includes(d.unit) ? `${d.label} (${d.unit})` : d.label }));
  let lockBtn = null;
  if (hooks.toggleLock && d.lockable !== false) {
    lockBtn = iconButton('unlock', `Lock ${d.label}`, () => { hooks.toggleLock(); sync(); });
    head.append(lockBtn);
  }
  if (hooks.reset) head.append(iconButton('reset', `Reset ${d.label}`, () => hooks.reset()));
  root.append(head);

  let sync;
  const gesture = `p:${d.key}`;

  if (['number', 'int', 'angle', 'percent'].includes(d.type)) {
    const step = d.step ?? (d.type === 'int' ? 1 : 0.01);
    const range = d.noSlider ? null : h('input', { type: 'range', min: d.min, max: d.max, step, 'aria-label': d.label });
    const num = h('input', { class: 'num', type: 'text', inputmode: 'decimal', 'aria-label': `${d.label} value` });
    const unit = d.unit ? h('span', { class: 'note', text: d.unit }) : null;
    const paint = () => { if (range) range.style.setProperty('--pct', `${Math.min(100, Math.max(0, ((Number(range.value) - d.min) / (d.max - d.min)) * 100))}%`); };
    range?.addEventListener('input', () => { paint(); hooks.commit(Number(range.value), { gesture }); });
    range?.addEventListener('change', () => hooks.end());
    const applyNum = () => {
      const v = Number(num.value.replace(',', '.'));
      if (!Number.isFinite(v)) { sync(); return; }
      let n = d.type === 'int' ? Math.round(v) : v;
      if (d.min !== undefined) n = Math.max(d.min, n);
      if (d.max !== undefined) n = Math.min(d.max, n);
      hooks.commit(n, { gesture: null });
      hooks.end();
    };
    num.addEventListener('change', applyNum);
    num.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') applyNum();
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        const mult = e.shiftKey ? 10 : 1;
        const cur = Number(hooks.get());
        let n = cur + (e.key === 'ArrowUp' ? 1 : -1) * step * mult;
        if (d.min !== undefined) n = Math.max(d.min, n);
        if (d.max !== undefined) n = Math.min(d.max, n);
        hooks.commit(Number(n.toFixed(decimalsOf(step) + 1)), { gesture: `k:${d.key}` });
      }
    });
    num.addEventListener('keyup', (e) => { if (e.key.startsWith('Arrow')) hooks.end(); });
    root.append(h('div', { class: 'ctl' }, range, num, unit));
    sync = () => {
      const v = hooks.get();
      if (range) { range.value = v; paint(); }
      if (document.activeElement !== num) num.value = fmtVal(v, step);
      if (range) range.disabled = !!hooks.locked?.();
      num.disabled = !!hooks.locked?.();
      root.classList.toggle('locked', !!hooks.locked?.());
      lockBtn?.classList.toggle('on', !!hooks.locked?.());
      lockBtn?.setAttribute('aria-pressed', String(!!hooks.locked?.()));
    };
  } else if (d.type === 'enum') {
    const opts = d.options;
    if (opts.length <= 4) {
      const seg = h('div', { class: 'seg', role: 'group', 'aria-label': d.label });
      const btns = opts.map((o) => h('button', { type: 'button', text: o.label, onclick: () => { hooks.commit(o.value, { gesture: null }); hooks.end(); } }));
      seg.append(...btns);
      root.append(seg);
      sync = () => {
        const v = hooks.get();
        btns.forEach((b, i) => { b.classList.toggle('on', opts[i].value === v); b.disabled = !!hooks.locked?.(); });
        root.classList.toggle('locked', !!hooks.locked?.());
        lockBtn?.classList.toggle('on', !!hooks.locked?.());
      };
    } else {
      const sel = h('select', { 'aria-label': d.label }, opts.map((o) => h('option', { value: o.value, text: o.label })));
      sel.addEventListener('change', () => { hooks.commit(sel.value, { gesture: null }); hooks.end(); });
      root.append(sel);
      sync = () => { sel.value = hooks.get(); sel.disabled = !!hooks.locked?.(); root.classList.toggle('locked', !!hooks.locked?.()); lockBtn?.classList.toggle('on', !!hooks.locked?.()); };
    }
  } else if (d.type === 'bool') {
    const box = h('input', { type: 'checkbox', role: 'switch' });
    box.addEventListener('change', () => { hooks.commit(box.checked, { gesture: null }); hooks.end(); });
    head.querySelector('.label').replaceWith(h('label', { class: 'switch label' }, box, h('span', { class: 'switch-ui' }), d.label));
    sync = () => { box.checked = !!hooks.get(); box.disabled = !!hooks.locked?.(); root.classList.toggle('locked', !!hooks.locked?.()); lockBtn?.classList.toggle('on', !!hooks.locked?.()); };
  } else if (d.type === 'seed') {
    const num = h('input', { class: 'num', type: 'text', inputmode: 'numeric', 'aria-label': `${d.label} value`, style: 'width:100px' });
    const apply = () => { const v = Math.trunc(Number(num.value)); if (Number.isFinite(v)) { hooks.commit(v, { gesture: null }); hooks.end(); } else sync(); };
    num.addEventListener('change', apply);
    const shuffle = iconButton('shuffle', `New ${d.label}`, () => {
      const cur = Math.trunc(Number(hooks.get())) || 1;
      hooks.commit((Math.imul(cur, 1103515245) + 12345 >>> 0) % 1000000 + 1, { gesture: null });
      hooks.end();
    });
    root.append(h('div', { class: 'ctl' }, num, shuffle));
    sync = () => { if (document.activeElement !== num) num.value = String(hooks.get()); num.disabled = !!hooks.locked?.(); root.classList.toggle('locked', !!hooks.locked?.()); lockBtn?.classList.toggle('on', !!hooks.locked?.()); };
  } else {
    sync = () => {};
  }
  sync();
  return { root, sync };
}

export function group(title, open, ...kids) {
  const d = h('details', open ? { open: true } : {});
  d.append(h('summary', { text: title }), h('div', { class: 'body' }, ...kids));
  return d;
}
