// Palette registry. Builds a frozen, validated registry from jota-palettes.json (+ optional user overlay).
//
//  - Master colours are referenced (`ref: "masters.x"`), never copied. A literal copy of a master hex
//    inside any palette is a hard error, so the master values have exactly one source of truth.
//  - Locked palettes and master refs cannot be changed by an overlay.
//  - The shipped file is immutable at runtime. User edits live in the overlay only.

import { parseHex, rgb8ToHex } from './colour-spaces.js';
import { deepFreeze } from '../core/history.js';

function normHex(hex, where) {
  const p = parseHex(hex);
  if (!p || p.a !== 1) throw new Error(`Invalid hex at ${where}: ${hex}`);
  return rgb8ToHex(p.r, p.g, p.b);
}

function resolveRef(ref, masters, shared, where) {
  const [bucket, key] = String(ref).split('.');
  const src = bucket === 'masters' ? masters : bucket === 'shared' ? shared : null;
  if (!src || !src[key]) throw new Error(`Unknown colour ref at ${where}: ${ref}`);
  return { name: src[key].name, hex: src[key].hex, ref: `${bucket}.${key}`, protected: bucket === 'masters' };
}

function resolveColours(list, masters, shared, masterHexes, paletteId) {
  return list.map((c, i) => {
    const where = `${paletteId}[${i}]`;
    let out;
    if (typeof c === 'string') c = { hex: c }; // universal palettes list plain hex strings
    if (c.ref) out = resolveRef(c.ref, masters, shared, where);
    else {
      const hex = normHex(c.hex, where);
      if (masterHexes.has(hex)) throw new Error(`${where}: literal copy of master colour ${hex}. Use a ref.`);
      out = { name: c.name ?? hex, hex, ref: null, protected: false };
    }
    return { id: `${paletteId}:${i}`, ...out };
  });
}

/**
 * @param config    jota-palettes.json (masters, shared colours, collections, tags, JOTA palettes)
 * @param opts      { universal: universal-palettes.json, overlay }  Both files feed ONE registry, one list.
 */
export function buildRegistry(config, { overlay = null, universal = null } = {}) {
  if (!config || config.schemaVersion !== 1) throw new Error('Unsupported palette config schema');
  if (universal && universal.schemaVersion !== 1) throw new Error('Unsupported universal palette config schema');
  const warnings = [];

  const masters = {};
  for (const [k, v] of Object.entries(config.masters)) masters[k] = { name: v.name, hex: normHex(v.hex, `masters.${k}`) };
  const shared = {};
  for (const [k, v] of Object.entries(config.shared ?? {})) shared[k] = { name: v.name, hex: normHex(v.hex, `shared.${k}`) };
  const masterHexes = new Set(Object.values(masters).map((m) => m.hex));

  const ids = new Set();
  const collections = (config.collections ?? []).map((c) => ({ id: c.id, name: c.name }));
  const tags = (config.tags ?? []).map((t) => ({ id: t.id, name: t.name }));
  const collectionIds = new Set(collections.map((c) => c.id));
  const tagIds = new Set(tags.map((t) => t.id));
  const source = [...config.palettes, ...(universal?.palettes ?? [])];
  let palettes = source.map((p) => {
    if (p.collection !== undefined && !collectionIds.has(p.collection)) throw new Error(`${p.id}: unknown collection ${p.collection}`);
    for (const t of p.tags ?? []) if (!tagIds.has(t)) throw new Error(`${p.id}: unknown tag ${t}`);
    if (ids.has(p.id)) throw new Error(`Duplicate palette id: ${p.id}`);
    ids.add(p.id);
    if (!Array.isArray(p.colours) || p.colours.length < 1 || p.colours.length > 16) throw new Error(`${p.id}: palettes need 1 to 16 colours`);
    return {
      id: p.id, name: p.name, number: p.number ?? null, brief: p.brief ?? '',
      collection: p.collection ?? null, tags: Object.freeze([...(p.tags ?? [])]),
      status: p.status, locked: !!p.locked || p.status === 'master',
      colours: resolveColours(p.colours, masters, shared, masterHexes, p.id),
      tombstoned: false, edited: false,
    };
  });

  if (overlay) {
    const byId = new Map(palettes.map((p) => [p.id, p]));
    for (const id of overlay.approved ?? []) {
      const p = byId.get(id);
      if (!p) continue;
      if (p.locked) { warnings.push(`${id}: locked, approval ignored`); continue; }
      p.status = 'approved';
    }
    for (const [id, edit] of Object.entries(overlay.edits ?? {})) {
      const p = byId.get(id);
      if (!p) continue;
      if (p.locked) { warnings.push(`${id}: locked, edit ignored`); continue; }
      if (edit.name) p.name = edit.name;
      if (edit.colours) {
        p.colours = resolveColours(edit.colours, masters, shared, masterHexes, id);
        p.edited = true;
      }
    }
    for (const id of overlay.removed ?? []) {
      const p = byId.get(id);
      if (!p) continue;
      if (p.locked) { warnings.push(`${id}: locked, removal ignored`); continue; }
      p.tombstoned = true;
    }
    palettes = palettes.filter((p) => !p.tombstoned);
  }

  return deepFreeze({ masters, shared, palettes, collections, tags, warnings, masterHexes: [...masterHexes] });
}

export function getPalette(registry, id) {
  return registry.palettes.find((p) => p.id === id) ?? null;
}

export function listPalettes(registry, { status } = {}) {
  return status ? registry.palettes.filter((p) => p.status === status) : registry.palettes.slice();
}

export function isMasterHex(registry, hex) {
  return registry.masterHexes.includes(String(hex).toUpperCase());
}

/** Badge shown beside a palette: protected brand colours vs approved vs proposed vs experimental. */
export function badgeFor(palette) {
  if (palette.status === 'master') return 'protected';
  if (palette.status === 'approved') return 'approved';
  if (palette.status === 'proposed') return 'proposed';
  return 'experimental';
}

/** Palettes grouped by collection, in collection order. Palettes without a collection go last under "Other". */
export function groupByCollection(registry, palettes = registry.palettes) {
  const out = registry.collections.map((c) => ({ id: c.id, name: c.name, palettes: palettes.filter((p) => p.collection === c.id) }));
  const rest = palettes.filter((p) => !registry.collections.some((c) => c.id === p.collection));
  if (rest.length) out.push({ id: 'other', name: 'Other', palettes: rest });
  return out.filter((g) => g.palettes.length);
}

/**
 * Search by palette name, collection name, category tag, hex value or number. Every word must match (AND).
 * Pure and case-insensitive. `tag` additionally restricts to one category.
 */
export function searchPalettes(registry, query = '', { tag = null } = {}) {
  const words = String(query).toLowerCase().split(/\s+/).filter(Boolean);
  const coll = new Map(registry.collections.map((c) => [c.id, c.name.toLowerCase()]));
  return registry.palettes.filter((p) => {
    if (tag && !p.tags.includes(tag)) return false;
    const hay = [p.name, coll.get(p.collection) ?? '', ...p.tags, String(p.number ?? ''), ...p.colours.map((c) => c.hex)].join(' ').toLowerCase();
    return words.every((w) => hay.includes(w.replace(/^#/, '')) || hay.includes(w));
  });
}

/** Pick a palette other than `excludeId`. `rand` returns [0,1) so callers inject their own source of randomness. */
export function randomPalette(registry, excludeId, rand) {
  const pool = registry.palettes.filter((p) => p.id !== excludeId);
  return pool[Math.min(pool.length - 1, Math.floor(rand() * pool.length))] ?? null;
}
