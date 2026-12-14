// Icons: Lucide (ISC) subset vendored in vendor/lucide and compiled into icons.data.js.
// Browser-only helper. Icons are decorative unless a label is given.

import { ICON_DATA } from './icons.data.js';

export const hasIcon = (name) => name in ICON_DATA;

export function icon(name, { size = 16, label = null } = {}) {
  const body = ICON_DATA[name];
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('class', 'icon-svg');
  if (label) { svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', label); } else svg.setAttribute('aria-hidden', 'true');
  if (!body) return svg; // unknown name renders an empty box rather than throwing
  // body comes from the build step, which only emits fixed drawing elements; parse as SVG, never as HTML
  const doc = new DOMParser().parseFromString(`<svg xmlns="${ns}">${body}</svg>`, 'image/svg+xml');
  for (const n of [...doc.documentElement.children]) svg.append(document.importNode(n, true));
  return svg;
}

/** Replace <span data-icon="name" data-size="16"> placeholders inside root. */
export function hydrateIcons(root = document) {
  root.querySelectorAll('[data-icon]').forEach((el) => {
    el.replaceChildren(icon(el.dataset.icon, { size: Number(el.dataset.size) || 16 }));
    el.removeAttribute('data-icon');
    el.classList.add('ico');
  });
}
