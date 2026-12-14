// Colour state, palette-first. One palette is active; choosing another replaces only the palette and the
// things derived from it (role bindings, the slots that paint elements, proportion targets). Distribution,
// seed, channels, outline and reverse are unrelated to which palette is active and are always kept.
//
//   paletteId  id in the registry (JOTA and universal palettes share one list)
//   colours    null, or an edited copy of the active palette's hexes (same length, protected slots unchanged)
//   roles      role -> palette slot, activeSlots: slots that paint elements (every slot except the background)
//   shuffle    how many times roles were shuffled for this palette (feeds the next deterministic shuffle)

import { getPalette } from './palette-registry.js';
import { defaultRoles, rolesFromOrder } from './colour-roles.js';
import { defaultTargets, fitTargets } from './proportions.js';
import { fromHex, toOklch } from './colour-model.js';
import { colourRng } from './seeded-random.js';

const HEX = /^#[0-9a-f]{6}$/i;
const MIN_BG_GAP = 0.3; // OKLCH lightness gap between background and primary that shuffles try to keep

function derived(n, defaults) {
  const order = Array.from({ length: n }, (_, i) => i);
  const { roles, activeSlots } = rolesFromOrder(order);
  return {
    activeSlots,
    targets: defaultTargets(activeSlots.length),
    targetLocks: activeSlots.map(() => false),
    roles,
  };
}

function baseConfig(n, defaults) {
  return {
    ...derived(n, defaults),
    slotLocks: [],
    distribution: { mode: defaults.defaultDistribution, params: {} },
    channels: {
      fill: { visible: true, opacity: 1 },
      stroke: { visible: true, opacity: 1, source: 'same' },
    },
    outlineOnly: false,
    transparentBackground: false,
    reverse: false,
    seed: 1,
    shuffle: 0,
  };
}

export function createColourState(registry, defaults, paletteId = defaults.defaultPaletteId) {
  const pal = getPalette(registry, paletteId) ?? getPalette(registry, defaults.defaultPaletteId);
  return { paletteId: pal.id, colours: null, ...baseConfig(pal.colours.length, defaults), ui: { decorative: true } };
}

/** Everything except the palette-derived fields stays. Kept as a function so tests and the UI share one patch path. */
export function updateConfig(state, patch) {
  return { ...state, ...patch };
}

/** The working colours as [{ hex, name, protected }] in palette order, with any edits applied. */
export function resolvePalette(state, registry) {
  const pal = getPalette(registry, state.paletteId) ?? getPalette(registry, registry.palettes[0].id);
  return pal.colours.map((c, i) => ({
    hex: !c.protected && state.colours?.[i] ? state.colours[i] : c.hex,
    name: c.name, protected: c.protected, shipped: c.hex,
  }));
}

export function isEdited(state, registry) {
  return resolvePalette(state, registry).some((c) => c.hex.toUpperCase() !== c.shipped.toUpperCase());
}

/**
 * Switch palette. Geometry never sees this. Roles and proportions are re-derived from the new palette
 * (background first, then primary, secondary, accent); slots the user locked keep their role bindings.
 */
export function setPalette(state, registry, defaults, paletteId) {
  const pal = getPalette(registry, paletteId);
  if (!pal) return state;
  if (pal.id === state.paletteId && !state.colours) return state;
  const fresh = derived(pal.colours.length, defaults);
  const locked = new Set(state.slotLocks);
  const roles = { ...fresh.roles };
  for (const [k, v] of Object.entries(state.roles)) if (locked.has(v) && v < pal.colours.length) roles[k] = v;
  return {
    ...state,
    paletteId: pal.id, colours: null,
    activeSlots: fresh.activeSlots, roles,
    targets: fitTargets(state.targets, fresh.activeSlots.length),
    targetLocks: fresh.activeSlots.map(() => false),
    slotLocks: state.slotLocks.filter((i) => i < pal.colours.length),
    shuffle: 0,
  };
}

/** Make any swatch of the active palette the background. The others paint the elements, in palette order. */
export function setBackground(state, registry, slot) {
  const n = resolvePalette(state, registry).length;
  if (!Number.isInteger(slot) || slot < 0 || slot >= n || slot === state.roles.background) return state;
  const order = [slot, ...Array.from({ length: n }, (_, i) => i).filter((i) => i !== slot)];
  return applyOrder(state, order);
}

function applyOrder(state, order) {
  const { roles, activeSlots } = rolesFromOrder(order);
  return {
    ...state,
    roles: { ...state.roles, ...roles }, activeSlots,
    targets: fitTargets(state.targets, activeSlots.length),
    targetLocks: activeSlots.map(() => false),
  };
}

const sameRoles = (a, b) => Object.keys(a).every((k) => a[k] === b[k]);

/**
 * Rearrange which colour plays which role. Deterministic: the result depends only on the palette, the
 * shuffle counter and the colours, never on the clock. Candidates are drawn from a seeded stream and the
 * first one whose background is far enough from the primary colour in lightness wins, so shuffling does
 * not bury the artwork in its own background. If none qualifies, the widest gap found is used.
 */
export function shuffleRoles(state, registry) {
  const pal = resolvePalette(state, registry);
  const n = pal.length;
  if (n < 2) return state;
  const L = pal.map((c) => toOklch(fromHex(c.hex)).L);
  const step = state.shuffle + 1;
  let best = null, bestGap = -1;
  for (let attempt = 0; attempt < 64; attempt++) {
    const rnd = colourRng(step, `shuffle:${state.paletteId}:${attempt}`);
    const order = Array.from({ length: n }, (_, i) => i);
    for (let i = n - 1; i > 0; i--) { const j = Math.floor(rnd.next() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    if (sameRoles(rolesFromOrder(order).roles, state.roles)) continue;
    const gap = Math.abs(L[order[0]] - L[order[1]]);
    if (gap >= MIN_BG_GAP) { best = order; break; }
    if (gap > bestGap) { best = order; bestGap = gap; }
  }
  if (!best) return state;
  return { ...applyOrder(state, best), shuffle: step };
}

/** Edit one colour of the active palette. Protected (master) colours cannot be changed. */
export function setColour(state, registry, slot, hex) {
  const pal = resolvePalette(state, registry);
  if (!Number.isInteger(slot) || slot < 0 || slot >= pal.length || pal[slot].protected || !HEX.test(hex)) return state;
  const colours = pal.map((c) => c.hex);
  colours[slot] = hex.toUpperCase();
  const same = colours.every((h, i) => h.toUpperCase() === pal[i].shipped.toUpperCase());
  return { ...state, colours: same ? null : colours };
}

/** Drop edits and return to the shipped palette. Roles and everything else stay. */
export function resetEdits(state) {
  return state.colours ? { ...state, colours: null } : state;
}

/** One click back to the default palette (JOTA Signature). */
export function restoreMasterPalette(state, registry, defaults) {
  return setPalette(resetEdits(state), registry, defaults, defaults.defaultPaletteId);
}

const clampInt = (v, lo, hi, d) => (Number.isInteger(v) && v >= lo && v <= hi ? v : d);

/**
 * Rebuild a colour state from untrusted JSON (import, localStorage). Anything missing or invalid falls
 * back to the defaults and the fallback is reported. Never throws.
 * Documents saved before the palette-first redesign carry `{ active, modes }`; they are migrated here.
 */
export function sanitiseColourState(raw, registry, defaults) {
  const warnings = [];
  const fresh = createColourState(registry, defaults);
  if (!raw || typeof raw !== 'object') return { state: fresh, warnings: ['colour: missing, using defaults'] };

  let src = raw, legacyColours = null;
  if (raw.modes && typeof raw.modes === 'object') {
    const active = typeof raw.active === 'string' && raw.modes[raw.active] ? raw.active : 'brand';
    const m = raw.modes[active];
    src = m && typeof m === 'object' ? m : {};
    if (active !== 'brand') {
      legacyColours = Array.isArray(src.colours) ? src.colours.filter((h) => typeof h === 'string' && HEX.test(h)).map((h) => h.toUpperCase()) : [];
      src = { ...src, paletteId: defaults.defaultPaletteId };
    }
    warnings.push('colour: migrated from the older mode-based format');
  }

  const pal = getPalette(registry, src.paletteId);
  if (!pal) warnings.push(`colour: palette "${src.paletteId}" not found, using ${defaults.defaultPaletteId}`);
  const base = createColourState(registry, defaults, pal?.id);
  const n = getPalette(registry, base.paletteId).colours.length;
  const cfg = { ...base, ui: { decorative: raw.ui?.decorative !== false } };

  const editSrc = legacyColours ?? src.colours;
  if (Array.isArray(editSrc) && editSrc.length) {
    const hexes = editSrc.filter((h) => typeof h === 'string' && HEX.test(h)).map((h) => h.toUpperCase());
    if (hexes.length === n && editSrc.length === n) cfg.colours = hexes;
    else warnings.push('colour: custom colours do not fit the palette, using the palette as shipped');
  }
  if (cfg.colours) { // master colours are never editable, whatever the file says
    const shipped = getPalette(registry, cfg.paletteId).colours;
    cfg.colours = cfg.colours.map((h, i) => (shipped[i].protected ? shipped[i].hex : h));
    if (cfg.colours.every((h, i) => h === shipped[i].hex.toUpperCase())) cfg.colours = null;
  }

  const slots = Array.isArray(src.activeSlots) ? src.activeSlots.filter((i) => Number.isInteger(i) && i >= 0 && i < n) : [];
  if (slots.length) cfg.activeSlots = [...new Set(slots)].slice(0, 16);
  cfg.targets = fitTargets(Array.isArray(src.targets) ? src.targets.map((v) => (Number.isInteger(v) && v >= 0 ? v : 0)) : cfg.targets, cfg.activeSlots.length);
  cfg.targetLocks = cfg.activeSlots.map((_, i) => !!src.targetLocks?.[i]);
  cfg.slotLocks = Array.isArray(src.slotLocks) ? src.slotLocks.filter((i) => Number.isInteger(i) && i >= 0 && i < n) : [];
  const roles = { ...defaultRoles(n) };
  for (const k of Object.keys(roles)) if (src.roles && (src.roles[k] === null || (Number.isInteger(src.roles[k]) && src.roles[k] >= 0 && src.roles[k] < n))) roles[k] = src.roles[k];
  cfg.roles = roles;
  const dm = src.distribution?.mode;
  cfg.distribution = { mode: typeof dm === 'string' ? dm : cfg.distribution.mode, params: typeof src.distribution?.params === 'object' && src.distribution.params ? { ...src.distribution.params } : {} };
  const ch = src.channels ?? {};
  const op = (v) => (typeof v === 'number' && v >= 0 && v <= 1 ? v : 1);
  cfg.channels = {
    fill: { visible: ch.fill?.visible !== false, opacity: op(ch.fill?.opacity) },
    stroke: { visible: ch.stroke?.visible !== false, opacity: op(ch.stroke?.opacity), source: typeof ch.stroke?.source === 'string' ? ch.stroke.source : 'same' },
  };
  cfg.outlineOnly = !!src.outlineOnly;
  cfg.transparentBackground = !!src.transparentBackground;
  cfg.reverse = !!src.reverse;
  cfg.seed = clampInt(src.seed, -2147483648, 2147483647, 1);
  cfg.shuffle = clampInt(src.shuffle, 0, 1e6, 0);
  return { state: cfg, warnings };
}
