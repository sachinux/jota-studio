import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fromHex, luminance } from '../../src/colour/colour-model.js';

const read = (f) => readFileSync(new URL(`../../styles/${f}`, import.meta.url), 'utf8');
const themesCss = read('themes.css');

const block = (selector) => {
  const i = themesCss.indexOf(`${selector} {`);
  assert.ok(i >= 0, `missing ${selector}`);
  const body = themesCss.slice(i, themesCss.indexOf('\n}', i));
  return Object.fromEntries([...body.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\b/g)].map((m) => [m[1], m[2]]));
};
const light = block(':root, [data-theme="light"]');
const dark = { ...light, ...block('[data-theme="dark"]') };
const ratio = (a, b) => { const x = luminance(fromHex(a)), y = luminance(fromHex(b)); const [hi, lo] = x > y ? [x, y] : [y, x]; return (hi + 0.05) / (lo + 0.05); };

const SURFACES = ['ui-bg', 'ui-panel', 'ui-surface-2', 'ui-elevated', 'ui-hover', 'ui-active', 'ui-selected'];
const check = (t, name, pairs, min) => {
  for (const [fg, bg] of pairs) assert.ok(ratio(t[fg], t[bg]) >= min, `${name}: ${fg} ${t[fg]} on ${bg} ${t[bg]} = ${ratio(t[fg], t[bg]).toFixed(2)} (need ${min})`);
};

for (const [name, t] of [['light', light], ['dark', dark]]) {
  test(`${name} theme: text meets AA 4.5:1 on every surface it is used on`, () => {
    check(t, name, SURFACES.map((s) => ['ui-text', s]), 4.5);
    check(t, name, ['ui-bg', 'ui-panel', 'ui-surface-2', 'ui-elevated', 'ui-hover', 'ui-selected'].map((s) => ['ui-text-2', s]), 4.5);
    check(t, name, [['ui-primary-text', 'ui-primary-bg'], ['ui-accent-text', 'ui-accent'], ['ui-on-mark', 'ui-mark']], 4.5);
    check(t, name, ['ui-panel', 'ui-bg', 'ui-surface-2', 'ui-elevated', 'ui-selected'].flatMap((s) => [['ui-lock', s], ['ui-success', s], ['ui-warning', s], ['ui-error', s], ['ui-info', s]]).filter(([f, s]) => !(f !== 'ui-lock' && s === 'ui-selected')), 4.5);
  });
  test(`${name} theme: controls and focus meet 3:1 non-text contrast`, () => {
    check(t, name, ['ui-panel', 'ui-bg', 'ui-surface-2'].map((s) => ['ui-control-line', s]), 3);
    check(t, name, [...SURFACES, 'ui-canvas'].map((s) => ['ui-focus', s]), 3);
    check(t, name, ['ui-panel', 'ui-surface-2', 'ui-selected'].map((s) => ['ui-mark', s]), 3);
  });
}

test('surfaces are visibly distinct from each other in both themes (no single flat colour)', () => {
  for (const t of [light, dark]) {
    const set = new Set(['ui-bg', 'ui-panel', 'ui-surface-2', 'ui-canvas', 'ui-hover', 'ui-selected'].map((k) => t[k]));
    assert.equal(set.size, 6);
  }
  assert.notEqual(dark['ui-panel'], dark['ui-canvas']);
});

test('tertiary text token is used only for decorative glyphs', () => {
  const css = ['components.css', 'layout.css', 'typography.css'].map(read).join('\n');
  const uses = css.split('\n').filter((l) => l.includes('var(--ui-text-3)'));
  assert.ok(uses.every((l) => l.startsWith('.glyph-quiet')), uses.join('\n'));
});

test('component CSS uses tokens: no hardcoded colours, radii come from the radius scale', () => {
  const allowedHex = new Set(['#8883', '#8885']); // neutral checkerboard and grid overlays
  for (const f of ['components.css', 'layout.css', 'typography.css']) {
    const css = read(f).replace(/\/\*[\s\S]*?\*\//g, '');
    const hexes = [...css.matchAll(/#[0-9a-fA-F]{3,8}\b/g)].map((m) => m[0]).filter((h) => !allowedHex.has(h));
    assert.deepEqual(hexes, [], `${f} hardcodes colours`);
    for (const m of css.matchAll(/border-radius:\s*([^;]+);/g)) {
      assert.ok(m[1].includes('var(--r-') || m[1].trim() === '0', `${f}: border-radius ${m[1]}`);
    }
  }
});
