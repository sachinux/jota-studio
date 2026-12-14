// Shared colour distribution. Works on abstract ITEMS, never on engine internals:
//   item = { key, seq, group, cx, cy, area }
// Two families:
//   ORDER modes     compute a key in [0,1] per item, sort, then slice by cumulative AREA at the target
//                   proportions (linear, radial, angular, symmetrical, edge/centre).
//   OTHER modes     statistical or sequence rules (weighted, equal, accent, random, alternating, ...).
// Randomness is per-key hashing, so an item's colour does not depend on how many items precede it.
// Assignment uses ESTIMATED areas only, so output is deterministic across browsers.

import { colourHash } from './seeded-random.js';
import { TOTAL, equalTargets, largestRemainder } from './proportions.js';

export const DISTRIBUTION_MODES = [
  { id: 'monochromatic', label: 'Monochromatic', family: 'other' },
  { id: 'duotone', label: 'Duotone', family: 'other' },
  { id: 'tritone', label: 'Tritone', family: 'other' },
  { id: 'alternating', label: 'Alternating', family: 'other' },
  { id: 'equal', label: 'Equal distribution', family: 'other' },
  { id: 'weighted', label: 'Weighted distribution', family: 'other' },
  { id: 'accent', label: 'Accent-driven', family: 'other' },
  { id: 'random', label: 'Controlled random', family: 'other' },
  { id: 'linear', label: 'Linear', family: 'order' },
  { id: 'radial', label: 'Radial', family: 'order' },
  { id: 'angular', label: 'Angular', family: 'order' },
  { id: 'symmetrical', label: 'Symmetrical', family: 'order' },
  { id: 'edge-to-centre', label: 'Edge to centre', family: 'order' },
  { id: 'centre-to-edge', label: 'Centre to edge', family: 'order' },
  { id: 'grouped', label: 'Grouped', family: 'other', needs: 'groups' },
];

export const DEFAULT_PARAMS = {
  angle: 0,            // degrees: linear direction, angular offset, symmetry axis
  centreX: 0.5,        // 0..1 of frame
  centreY: 0.5,
  scale: 1,            // multiplies the key before repeat
  repeat: 1,           // repeat count of the colour sequence
  position: 0.5,       // transition position (0..1), shifts the cut points
  sharpness: 1,        // 1 = hard cuts, <1 = deterministic dithered soft edge
  run: 1,              // alternating: items per colour step
  groupSize: 1,        // grouped: groups per colour step
  accentFrequency: 0.1,
  baseSlot: 0,
  accentSlot: 1,
  variation: 0.6,      // monochromatic: tint/shade spread (0..1)
};

/** Parameter descriptors for the distribution controls (schema-driven UI). `modes` lists where each applies. */
export const DISTRIBUTION_PARAMS = [
  { key: 'angle', label: 'Direction angle', type: 'angle', min: -180, max: 180, step: 1, unit: '°', modes: ['linear', 'angular', 'symmetrical'] },
  { key: 'centreX', label: 'Centre X', type: 'number', min: 0, max: 1, step: 0.01, modes: ['radial', 'angular', 'symmetrical', 'linear'] },
  { key: 'centreY', label: 'Centre Y', type: 'number', min: 0, max: 1, step: 0.01, modes: ['radial', 'angular', 'symmetrical', 'linear'] },
  { key: 'scale', label: 'Distribution scale', type: 'number', min: 0.25, max: 4, step: 0.05, modes: ['linear', 'radial', 'angular', 'symmetrical', 'edge-to-centre', 'centre-to-edge'] },
  { key: 'repeat', label: 'Repeat count', type: 'int', min: 1, max: 16, step: 1, modes: ['linear', 'radial', 'angular', 'symmetrical', 'edge-to-centre', 'centre-to-edge'] },
  { key: 'position', label: 'Transition position', type: 'number', min: 0, max: 1, step: 0.01, modes: ['linear', 'radial', 'angular', 'symmetrical', 'edge-to-centre', 'centre-to-edge'] },
  { key: 'sharpness', label: 'Transition sharpness', type: 'number', min: 0, max: 1, step: 0.01, modes: ['linear', 'radial', 'angular', 'symmetrical', 'edge-to-centre', 'centre-to-edge'] },
  { key: 'run', label: 'Sequence run', type: 'int', min: 1, max: 64, step: 1, modes: ['alternating'] },
  { key: 'groupSize', label: 'Group size', type: 'int', min: 1, max: 32, step: 1, modes: ['grouped'] },
  { key: 'accentFrequency', label: 'Accent frequency', type: 'number', min: 0, max: 1, step: 0.01, modes: ['accent'] },
  { key: 'baseSlot', label: 'Dominant colour (index)', type: 'int', min: 0, max: 15, step: 1, modes: ['accent'] },
  { key: 'accentSlot', label: 'Accent colour (index)', type: 'int', min: 0, max: 15, step: 1, modes: ['accent'] },
  { key: 'variation', label: 'Tint and shade spread', type: 'number', min: 0, max: 1, step: 0.01, modes: ['monochromatic'] },
];

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const q = (v) => Math.round(v * 1e9) / 1e9;

/** Which modes can run on these items. Unavailable modes carry a short reason, never a silent fallback. */
export function availableModes(items) {
  const groups = new Set(items.map((i) => i.group).filter((g) => g !== null && g !== undefined));
  return Object.fromEntries(DISTRIBUTION_MODES.map((m) => {
    if (m.needs === 'groups' && groups.size < 2) return [m.id, { enabled: false, reason: 'no groups' }];
    if (items.length === 0) return [m.id, { enabled: false, reason: 'no elements' }];
    return [m.id, { enabled: true, reason: null }];
  }));
}

function orderKeys(mode, items, frame, p) {
  const cx = p.centreX * frame.w, cy = p.centreY * frame.h;
  const th = (p.angle * Math.PI) / 180;
  const raw = items.map((it) => {
    const dx = it.cx - cx, dy = it.cy - cy;
    switch (mode) {
      case 'linear': return dx * Math.cos(th) + dy * Math.sin(th);
      case 'radial': return Math.hypot(dx, dy);
      case 'angular': {
        const a = Math.atan2(dy, dx) / (2 * Math.PI) + 0.5 + p.angle / 360;
        return a - Math.floor(a);
      }
      case 'symmetrical': return Math.abs(-dx * Math.sin(th) + dy * Math.cos(th)); // distance to the axis
      case 'edge-to-centre': case 'centre-to-edge':
        return Math.max(Math.abs(dx) / (frame.w / 2), Math.abs(dy) / (frame.h / 2)); // rectangular distance
      default: return 0;
    }
  });
  let lo = Infinity, hi = -Infinity;
  for (const v of raw) { if (v < lo) lo = v; if (v > hi) hi = v; }
  const span = hi - lo || 1;
  return raw.map((v) => {
    let k = (v - lo) / span;
    if (mode === 'edge-to-centre') k = 1 - k;
    return k;
  });
}

function sliceByKey(items, keys, targets, seed, p) {
  const n = items.length;
  const k = targets.length;
  const adj = keys.map((v) => {
    let x = clamp01(v * p.scale + (0.5 - p.position));
    x = Math.min(x, 1 - 1e-9);
    return q(p.repeat > 1 ? (x * p.repeat) % 1 : x);
  });
  const order = [...Array(n).keys()].sort((a, b) => adj[a] - adj[b] || items[a].seq - items[b].seq);
  const total = items.reduce((s, it) => s + it.area, 0);
  const bounds = [];
  let acc = 0;
  for (let i = 0; i < k - 1; i++) { acc += targets[i]; bounds.push(acc / TOTAL); }

  const slots = new Int16Array(n);
  let cum = 0;
  let i = 0;
  while (i < n) {
    // equal keys form one band so mirrored items always share a colour
    let j = i, bandArea = 0;
    while (j < n && adj[order[j]] === adj[order[i]]) { bandArea += items[order[j]].area; j++; }
    const f = total > 0 ? (cum + bandArea / 2) / total : (i + (j - i) / 2) / n;
    let s = 0;
    while (s < bounds.length && f >= bounds[s]) s++;
    if (p.sharpness < 1) {
      const w = (1 - p.sharpness) * 0.08;
      for (let b = 0; b < bounds.length; b++) {
        if (Math.abs(f - bounds[b]) < w) {
          const pUpper = ((f - bounds[b]) / w + 1) / 2;
          s = colourHash(seed, 'soft', items[order[i]].key) < pUpper ? b + 1 : b;
          break;
        }
      }
    }
    for (let m = i; m < j; m++) slots[order[m]] = s;
    cum += bandArea;
    i = j;
  }
  return slots;
}

/** Largest remaining deficit, largest items first, ties broken by key hash. */
function deficitAssign(items, targets, seed) {
  const n = items.length;
  const k = targets.length;
  const total = items.reduce((s, it) => s + it.area, 0);
  const order = [...Array(n).keys()].sort((a, b) =>
    items[b].area - items[a].area || colourHash(seed, 'w', items[a].key) - colourHash(seed, 'w', items[b].key));
  const got = new Float64Array(k);
  const slots = new Int16Array(n);
  for (const idx of order) {
    let best = 0, bestDef = -Infinity;
    for (let s = 0; s < k; s++) {
      const def = (targets[s] / TOTAL) * total - got[s];
      if (def > bestDef + 1e-12) { bestDef = def; best = s; }
    }
    slots[idx] = best;
    got[best] += items[idx].area;
  }
  return slots;
}

function restrictTargets(targets, count) {
  const sub = targets.slice(0, count);
  return largestRemainder(sub, TOTAL);
}

/**
 * @returns {{ slots: Int16Array, variation: Float64Array }}  slot index into the ACTIVE colour list
 */
export function assign({ items, frame, k, targets, mode, params = {}, seed = 1 }) {
  const p = { ...DEFAULT_PARAMS, ...params };
  const n = items.length;
  const slots = new Int16Array(n);
  const variation = new Float64Array(n);
  if (n === 0 || k <= 0) return { slots, variation };
  const tg = targets.length === k ? targets : equalTargets(k);

  switch (mode) {
    case 'monochromatic':
      for (let i = 0; i < n; i++) variation[i] = (colourHash(seed, 'mono', items[i].key) * 2 - 1) * p.variation;
      return { slots, variation };

    case 'duotone': return { slots: deficitAssign(items, restrictTargets(tg, Math.min(2, k)), seed), variation };
    case 'tritone': return { slots: deficitAssign(items, restrictTargets(tg, Math.min(3, k)), seed), variation };
    case 'equal': return { slots: deficitAssign(items, equalTargets(k), seed), variation };
    case 'weighted': return { slots: deficitAssign(items, tg, seed), variation };

    case 'alternating': {
      const run = Math.max(1, Math.round(p.run));
      for (let i = 0; i < n; i++) slots[i] = Math.floor(items[i].seq / run) % k;
      return { slots, variation };
    }

    case 'accent': {
      const base = Math.min(k - 1, Math.max(0, Math.round(p.baseSlot)));
      const accent = Math.min(k - 1, Math.max(0, Math.round(p.accentSlot)));
      const total = items.reduce((s, it) => s + it.area, 0);
      const goal = clamp01(p.accentFrequency) * total;
      const order = [...Array(n).keys()].sort((a, b) => colourHash(seed, 'acc', items[a].key) - colourHash(seed, 'acc', items[b].key));
      let acc = 0;
      slots.fill(base);
      for (const idx of order) {
        if (acc >= goal) break;
        slots[idx] = accent;
        acc += items[idx].area;
      }
      return { slots, variation };
    }

    case 'random': {
      const bounds = [];
      let c = 0;
      for (let i = 0; i < k - 1; i++) { c += tg[i]; bounds.push(c / TOTAL); }
      for (let i = 0; i < n; i++) {
        const u = colourHash(seed, 'rand', items[i].key);
        let s = 0;
        while (s < bounds.length && u >= bounds[s]) s++;
        slots[i] = s;
      }
      return { slots, variation };
    }

    case 'grouped': {
      const first = new Map();
      items.forEach((it) => {
        const g = it.group ?? it.key;
        if (!first.has(g) || it.seq < first.get(g)) first.set(g, it.seq);
      });
      const ordered = [...first.entries()].sort((a, b) => a[1] - b[1]).map((e) => e[0]);
      const rank = new Map(ordered.map((g, i) => [g, i]));
      const size = Math.max(1, Math.round(p.groupSize));
      for (let i = 0; i < n; i++) slots[i] = Math.floor(rank.get(items[i].group ?? items[i].key) / size) % k;
      return { slots, variation };
    }

    case 'linear': case 'radial': case 'angular': case 'symmetrical':
    case 'edge-to-centre': case 'centre-to-edge': {
      const keys = orderKeys(mode, items, frame, p);
      return { slots: sliceByKey(items, keys, tg, seed, p), variation };
    }

    default:
      throw new Error(`Unknown distribution mode: ${mode}`);
  }
}
