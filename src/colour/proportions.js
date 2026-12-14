// Colour proportions. Targets are INTEGER TENTHS of a percent summing to exactly 1000, so there are
// no floating-point sum errors. Up to 16 colours. Individual targets can be locked.

export const TOTAL = 1000;
export const MAX_COLOURS = 16;

/** Largest-remainder rounding: non-negative weights -> integers summing to `total`. */
export function largestRemainder(weights, total) {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (weights.length === 0) return [];
  const w = sum > 0 ? weights : weights.map(() => 1);
  const wsum = sum > 0 ? sum : w.length;
  const raw = w.map((x) => (x / wsum) * total);
  const base = raw.map(Math.floor);
  let left = total - base.reduce((a, b) => a + b, 0);
  const order = raw
    .map((r, i) => ({ i, frac: r - base[i] }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (let k = 0; left > 0; k = (k + 1) % order.length, left--) base[order[k].i] += 1;
  return base;
}

export function equalTargets(k) {
  return largestRemainder(Array(k).fill(1), TOTAL);
}

/** Default JOTA split: 60 / 30 / 10 for three colours, graceful for other counts. */
export function defaultTargets(k) {
  if (k <= 0) return [];
  if (k === 1) return [TOTAL];
  if (k === 2) return [700, 300];
  if (k === 3) return [600, 300, 100];
  const head = [500, 250, 150];
  const rest = largestRemainder(Array(k - 3).fill(1), TOTAL - 900);
  return [...head, ...rest];
}

export const PRESETS = [
  { id: '50-50', label: '50 / 50', values: [500, 500] },
  { id: '70-30', label: '70 / 30', values: [700, 300] },
  { id: '80-20', label: '80 / 20', values: [800, 200] },
  { id: '90-10', label: '90 / 10', values: [900, 100] },
  { id: '60-30-10', label: '60 / 30 / 10', values: [600, 300, 100] },
  { id: '70-20-10', label: '70 / 20 / 10', values: [700, 200, 100] },
  { id: '50-30-20', label: '50 / 30 / 20', values: [500, 300, 200] },
];

/** Presets whose colour count matches `k`, plus Equal. Custom is always available in the UI. */
export function presetsFor(k) {
  return [...PRESETS.filter((p) => p.values.length === k), { id: 'equal', label: 'Equal', values: equalTargets(k) }];
}

/** Resize `targets` to `k` colours, keeping the total at exactly 1000. */
export function fitTargets(targets, k) {
  if (targets.length === k && targets.reduce((a, b) => a + b, 0) === TOTAL) return targets.slice();
  if (!targets.length || targets.length > k) return defaultTargets(k);
  const padded = [...targets, ...Array(k - targets.length).fill(0)];
  return largestRemainder(padded, TOTAL);
}

/**
 * Change colour `i` to `value` (tenths). Unlocked others absorb the difference in proportion to
 * their current values. Never breaks the total, never moves a locked value.
 */
export function redistribute(targets, locked, i, value) {
  const n = targets.length;
  if (i < 0 || i >= n) return { ok: false, reason: 'No such colour', targets };
  if (locked[i]) return { ok: false, reason: 'This colour is locked', targets };
  const want = Math.round(Number(value));
  if (!Number.isFinite(want)) return { ok: false, reason: 'Not a number', targets };

  const others = [];
  let lockedSum = 0;
  for (let j = 0; j < n; j++) {
    if (j === i) continue;
    if (locked[j]) lockedSum += targets[j];
    else others.push(j);
  }
  if (others.length === 0) return { ok: false, reason: 'No unlocked colour can absorb the change', targets };

  const max = TOTAL - lockedSum;
  const v = Math.min(max, Math.max(0, want));
  const parts = largestRemainder(others.map((j) => targets[j]), max - v);
  const next = targets.slice();
  next[i] = v;
  others.forEach((j, idx) => { next[j] = parts[idx]; });
  return { ok: true, targets: next, clamped: v !== want };
}

export function sumTargets(targets) {
  return targets.reduce((a, b) => a + b, 0);
}
