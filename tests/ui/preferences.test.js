import test from 'node:test';
import assert from 'node:assert/strict';
import { createPreferences, sanitisePrefs, DEFAULT_PREFS, PREF_KEY, LIMITS } from '../../src/ui/state/preferences.js';
import { resolveTheme, nextTheme } from '../../src/ui/workspace/theme.js';
import { ICON_DATA } from '../../src/ui/icons.data.js';

const memory = (initial = {}) => { const m = { ...initial }; return { getItem: (k) => m[k] ?? null, setItem: (k, v) => { m[k] = v; }, dump: () => m }; };

test('defaults are valid and unknown or corrupt input falls back to them', () => {
  assert.deepEqual(sanitisePrefs(null), sanitisePrefs(DEFAULT_PREFS));
  for (const junk of [undefined, 5, 'x', [], { theme: 'neon', layout: 7, sections: 'a', favourites: { styles: 'nope' } }]) {
    const p = sanitisePrefs(junk);
    assert.equal(p.theme, 'system');
    assert.ok(Array.isArray(p.favourites.styles));
    assert.equal(typeof p.layout.leftWidth, 'number');
  }
  const bad = createPreferences(memory({ [PREF_KEY]: '{not json' }));
  assert.equal(bad.get().theme, 'system');
});

test('panel widths are clamped, lists are deduplicated and bounded', () => {
  const p = sanitisePrefs({ layout: { leftWidth: 5, rightWidth: 99999 }, favourites: { styles: ['a', 'a', 7, '', 'b'] } });
  assert.equal(p.layout.leftWidth, LIMITS.leftWidth[0]);
  assert.equal(p.layout.rightWidth, LIMITS.rightWidth[1]);
  assert.deepEqual(p.favourites.styles, ['a', 'b']);
  const many = sanitisePrefs({ recents: { styles: Array.from({ length: 500 }, (_, i) => `s${i}`) } });
  assert.equal(many.recents.styles.length, LIMITS.maxList);
});

test('updates persist, re-sanitise and notify only on real change', () => {
  const store = memory();
  const prefs = createPreferences(store);
  let calls = 0;
  prefs.subscribe(() => calls++);
  prefs.update((s) => ({ ...s, theme: 'dark' }));
  prefs.update((s) => ({ ...s, theme: 'dark' }));
  assert.equal(calls, 1);
  prefs.update((s) => ({ ...s, theme: 'purple', layout: { ...s.layout, leftWidth: 1 } }));
  assert.equal(prefs.get().theme, 'system');
  assert.equal(prefs.get().layout.leftWidth, LIMITS.leftWidth[0]);
  assert.equal(JSON.parse(store.dump()[PREF_KEY]).version, 1);
  assert.equal(createPreferences(store).get().layout.leftWidth, LIMITS.leftWidth[0]);
});

test('section expansion is stored per scope and never touches the document', () => {
  const prefs = createPreferences(memory());
  assert.equal(prefs.sectionOpen('radial', 'Layout', true), true);
  prefs.setSectionOpen('radial', 'Layout', false);
  prefs.setSectionOpen('_shared', 'Colour', false);
  assert.equal(prefs.sectionOpen('radial', 'Layout', true), false);
  assert.equal(prefs.sectionOpen('curves', 'Layout', true), true, 'other engines unaffected');
  assert.equal(prefs.sectionOpen('_shared', 'Colour', true), false);
  assert.ok(!JSON.stringify(prefs.get()).includes('schemaVersion'), 'no document fields in preferences');
});

test('theme resolution', () => {
  assert.equal(resolveTheme('system', true), 'dark');
  assert.equal(resolveTheme('system', false), 'light');
  assert.equal(resolveTheme('light', true), 'light');
  assert.deepEqual(['system', 'light', 'dark'].map(nextTheme), ['light', 'dark', 'system']);
});

test('icon data contains only drawing elements and every icon the shell uses', () => {
  for (const name of ['monitor', 'sun', 'moon', 'panel-left', 'panel-right', 'shapes', 'library']) assert.ok(ICON_DATA[name], name);
  for (const [k, v] of Object.entries(ICON_DATA)) {
    assert.ok(!/<(script|style|image|use|foreignObject)|href|on\w+=/i.test(v), k);
    assert.ok(/^(<(path|circle|rect|line|polyline|polygon|ellipse) [^>]*\/>)+$/.test(v), k);
  }
});

test('density preference is validated', () => {
  assert.equal(sanitisePrefs({ density: 'compact' }).density, 'compact');
  assert.equal(sanitisePrefs({ density: 'huge' }).density, 'comfortable');
});
