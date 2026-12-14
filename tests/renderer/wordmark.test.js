import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseWordmark, wordmarkMarkup, clampPlacement } from '../../src/renderer/wordmark.js';
import { createDefaultDoc, parseDoc, serializeDoc } from '../../src/presets/doc.js';
import { render } from '../../src/renderer/pipeline.js';
import { registry, defaults } from '../helpers.js';

const SRC = readFileSync(new URL('../../assets/logos/jota-wordmark.svg', import.meta.url), 'utf8');
const reg = registry(), defs = defaults();
const brand = { wordmark: SRC };

test('bundled wordmark validates and is Kinetic Lime only', () => {
  const p = parseWordmark(SRC);
  assert.ok(p.ok, p.error);
  assert.deepEqual(p.viewBox, { x: 0, y: 0, w: 780, h: 282 });
  const colours = new Set([...SRC.matchAll(/#[0-9a-f]{6}/gi)].map((m) => m[0].toUpperCase()));
  assert.deepEqual([...colours], ['#C8F16A']);
  assert.ok(p.carried.some(([k, v]) => k === 'fill' && v === 'none'), 'root fill="none" must carry over');
});

test('export embeds the wordmark artwork byte-for-byte, outside the artwork transform', () => {
  const doc = createDefaultDoc(reg, defs, brand);
  doc.logo.enabled = true;
  doc.global = { ...doc.global, rotation: 33, scale: 2, opacity: 0.4, posX: 10 };
  const { svg } = render(doc, reg);
  const inner = parseWordmark(SRC).inner;
  assert.ok(svg.includes(inner), 'inner markup must be unchanged');
  const wm = svg.indexOf('<g id="wordmark">');
  assert.ok(wm > svg.indexOf('<g id="artwork"'), 'wordmark comes after the artwork');
  // from the artwork group to the wordmark, every group opened is closed, plus the enclosing crop group:
  // so the wordmark sits outside both the artwork transform and the crop
  const between = svg.slice(svg.indexOf('<g id="artwork"'), wm);
  assert.equal((between.match(/<\/g>/g) || []).length, (between.match(/<g\b/g) || []).length + 1);
  assert.ok(!/<g id="wordmark">[^]*transform=/.test(svg.slice(wm).replace(parseWordmark(SRC).inner, '')));
});

test('wordmark scaling is uniform and position is the centre', () => {
  const p = parseWordmark(SRC);
  for (const frame of [{ w: 1080, h: 1080 }, { w: 1920, h: 600 }, { w: 210, h: 297 }]) {
    const m = wordmarkMarkup(p, { x: 50, y: 50, scale: 30 }, frame);
    const [x, y, w, h] = ['x', 'y', 'width', 'height'].map((a) => Number(m.match(new RegExp(` ${a}="([^"]+)"`))[1]));
    assert.ok(Math.abs(h / w - 282 / 780) < 1e-3, `aspect ${h / w}`);
    assert.ok(Math.abs(x + w / 2 - frame.w / 2) < 1e-2 && Math.abs(y + h / 2 - frame.h / 2) < 1e-2);
    assert.ok(Math.abs(w - 0.3 * frame.w) < 1e-2);
  }
  assert.deepEqual(clampPlacement({ x: -5, y: 500, scale: 0 }), { x: 0, y: 100, scale: 2 });
});

test('unsafe or malformed wordmarks are rejected, never cleaned', () => {
  const bad = {
    script: '<svg viewBox="0 0 10 10"><script>alert(1)</script></svg>',
    handler: '<svg viewBox="0 0 10 10"><path onclick="x()" d="M0 0"/></svg>',
    image: '<svg viewBox="0 0 10 10"><image href="a.png"/></svg>',
    external: '<svg viewBox="0 0 10 10"><use href="http://evil/x.svg#a"/></svg>',
    urlRef: '<svg viewBox="0 0 10 10"><path fill="url(http://x/y)" d="M0 0"/></svg>',
    style: '<svg viewBox="0 0 10 10"><style>@import url(x)</style></svg>',
    missingRef: '<svg viewBox="0 0 10 10"><use href="#nope"/></svg>',
    reserved: '<svg viewBox="0 0 10 10"><path id="artwork" d="M0 0"/></svg>',
    nested: '<svg viewBox="0 0 10 10"><svg viewBox="0 0 1 1"/></svg>',
    noBox: '<svg><path d="M0 0"/></svg>',
    empty: '',
  };
  for (const [k, v] of Object.entries(bad)) assert.equal(parseWordmark(v).ok, false, k);
});

test('document round trip keeps the wordmark; a tampered source falls back to the bundled file', () => {
  const doc = createDefaultDoc(reg, defs, brand);
  doc.logo.enabled = true;
  const back = parseDoc(serializeDoc(doc), reg, defs, brand);
  assert.ok(back.ok && back.warnings.length === 0);
  assert.equal(back.doc.logo.source, SRC);
  assert.equal(render(back.doc, reg).svg, render(doc, reg).svg);

  const evil = JSON.parse(serializeDoc(doc));
  evil.logo.source = '<svg viewBox="0 0 1 1"><script>x</script></svg>';
  const r = parseDoc(JSON.stringify(evil), reg, defs, brand);
  assert.ok(r.ok && r.warnings.some((w) => w.startsWith('logo:')));
  assert.equal(r.doc.logo.source, SRC);
  assert.ok(!render(r.doc, reg).svg.includes('<script'));
});

test('disabled or missing wordmark leaves the export clean', () => {
  const doc = createDefaultDoc(reg, defs);
  assert.ok(!render(doc, reg).svg.includes('wordmark'));
  const on = createDefaultDoc(reg, defs, brand);
  on.logo.enabled = false;
  assert.ok(!render(on, reg).svg.includes('wordmark'));
});
