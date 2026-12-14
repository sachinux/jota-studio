// Helpers shared by style modules. No DOM, no Math.random.
import { num, choice } from '../style-kit.js';

export const DEG = Math.PI / 180;
export const TAU = Math.PI * 2;
export const SQ3 = Math.sqrt(3);

export const kindOf = (render) => (render === 'fill' ? 'fill' : render === 'stroke' ? 'stroke' : 'both');
export const mod = (a, n) => ((a % n) + n) % n;

/** Centred lattice positions: `count` positions symmetric about 0, plus `extra` beyond each end. */
export function centred(count, extra = 1) {
  const out = [];
  const half = (count - 1) / 2;
  for (let i = -extra; i < count + extra; i++) out.push(i - half);
  return out;
}

/** Odd row count so one row sits on the centre line (keeps keys stable when the artboard height changes). */
export function oddRows(rows, cell, H, extra = 0) {
  let r = rows > 0 ? rows : Math.ceil(H / cell);
  if (rows === 0 && r % 2 === 0) r += 1;
  return r + 2 * extra;
}

/** Shared by the styles that draw lines with their own mode switch (so a hidden render mode never hides it). */
export const RULE = num('ruleWidth', 'Line thickness', 1, 0.05, 10, 0.05, { unit: '%', group: 'Style', remix: { min: 0.4, max: 2.5 } });
export const RENDER_FILL_STROKE = choice('render', 'Fill and stroke', 'fill', [['fill', 'Fill'], ['stroke', 'Stroke'], ['both', 'Both']]);

/** Sequence counter for node ordering. */
export const counter = () => { let n = 0; return () => n++; };
