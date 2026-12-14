import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultDoc, parseDoc, serializeDoc, changeUnit } from '../../src/presets/doc.js';
import { remixParams } from '../../src/presets/remix.js';
import { render } from '../../src/renderer/pipeline.js';
import { ENGINES, getEngine } from '../../src/engines/index.js';
import { registry, defaults, checkSvg } from '../helpers.js';

const reg = registry();
const defs = defaults();

test('every engine and style round-trips through JSON to a byte-identical SVG', () => {
  for (const eng of ENGINES) for (const st of eng.styles) {
    const doc = createDefaultDoc(reg, defs);
    doc.engine = { id: eng.id, style: st.id, params: {} };
    const a = render(doc, reg);
    const back = parseDoc(serializeDoc(doc), reg, defs);
    assert.ok(back.ok && back.warnings.length === 0, `${eng.id}/${st.id}: ${back.warnings}`);
    assert.equal(render(back.doc, reg).svg, a.svg, `${eng.id}/${st.id}`);
    checkSvg(a.svg);
  }
});

test('import never throws and reports bad fields', () => {
  assert.equal(parseDoc('not json', reg, defs).ok, false);
  assert.equal(parseDoc('{}', reg, defs).ok, false);
  assert.equal(parseDoc(JSON.stringify({ schemaVersion: 99 }), reg, defs).ok, false);
  const bad = { schemaVersion: 1, artboard: { w: -5, h: 'x', unit: 'furlong' }, engine: { id: 'nope' }, colour: { active: 'zzz', modes: { brand: { paletteId: 'missing' } } }, global: { scale: 1e9 } };
  const r = parseDoc(JSON.stringify(bad), reg, defs);
  assert.ok(r.ok && r.warnings.length >= 4, r.warnings.join('|'));
  assert.ok(render(r.doc, reg).svg);
  for (const junk of [null, 1, [], { schemaVersion: 1, colour: 5 }, { schemaVersion: 1, colour: { modes: { custom: { colours: ['red', 5] } } } }]) {
    const x = parseDoc(junk === null ? 'null' : JSON.stringify(junk), reg, defs);
    if (x.ok) assert.ok(render(x.doc, reg).svg);
  }
});

test('imported palette edits cannot inject markup and cannot change protected colours', () => {
  const doc = createDefaultDoc(reg, defs);
  doc.colour.colours = ['#112233', '"><script>x</script>', '#445566', '#778899'];
  const r = parseDoc(serializeDoc(doc), reg, defs);
  assert.ok(r.ok);
  assert.equal(r.doc.colour.colours, null, 'invalid list is dropped');
  assert.ok(!render(r.doc, reg).svg.includes('script'));
  doc.colour.colours = ['#111111', '#222222', '#333333', '#444444'];
  const ok = parseDoc(serializeDoc(doc), reg, defs).doc.colour.colours;
  assert.equal(ok[0], '#182416', 'Deep Forest is protected');
  assert.equal(ok[1], '#C8F16A', 'Kinetic Lime is protected');
  assert.equal(ok[2], '#9B83E8', 'Soft Lilac is protected');
  assert.equal(ok[3], '#444444', 'the unprotected colour is editable');
});

test('documents saved with the older three-mode colour format migrate to one palette', () => {
  const legacy = (active, extra = {}) => JSON.stringify({ schemaVersion: 1, colour: { active, modes: { brand: { paletteId: 'refresh', seed: 9, distribution: { mode: 'radial', params: {} } }, universal: { colours: ['#112233', '#445566', '#778899', '#AABBCC'], seed: 4, ...extra }, custom: {} } } });
  const brand = parseDoc(legacy('brand'), reg, defs);
  assert.ok(brand.ok);
  assert.equal(brand.doc.colour.paletteId, 'refresh');
  assert.equal(brand.doc.colour.seed, 9);
  assert.equal(brand.doc.colour.distribution.mode, 'radial');
  assert.ok(brand.warnings.some((w) => w.includes('migrated')));
  const uni = parseDoc(legacy('universal'), reg, defs);
  assert.equal(uni.doc.colour.paletteId, 'signature');
  assert.equal(uni.doc.colour.colours[3], '#AABBCC', 'the unprotected colour survives');
  assert.equal(uni.doc.colour.colours[0], '#182416', 'protected colours are restored');
  assert.ok(render(uni.doc, reg).svg.length > 100);
});

test('unit change keeps physical size', () => {
  const doc = createDefaultDoc(reg, defs);
  const mm = changeUnit(doc, 'mm');
  assert.ok(Math.abs(mm.artboard.w - (1080 * 25.4) / 96) < 1e-3);
  const px = changeUnit(mm, 'px');
  assert.ok(Math.abs(px.artboard.w - 1080) < 1e-2);
});

test('geometry cache: colour edits reuse generation, geometry edits do not', () => {
  const doc = createDefaultDoc(reg, defs);
  const cache = {};
  const a = render(doc, reg, { cache });
  const gen = cache.gen;
  const doc2 = { ...doc, colour: { ...doc.colour, active: 'custom' } };
  render(doc2, reg, { cache });
  assert.equal(cache.gen, gen);
  render({ ...doc, engine: { ...doc.engine, params: { cols: 7 } } }, reg, { cache });
  assert.notEqual(cache.gen, gen);
  assert.ok(a.svg);
});

test('remix: deterministic, in range, respects locks', () => {
  for (const eng of ENGINES) {
    const d = eng.params;
    const cur = Object.fromEntries(d.map((p) => [p.key, p.default]));
    const a = remixParams(d, cur, {}, 42, 1);
    const b = remixParams(d, cur, {}, 42, 1);
    assert.deepEqual(a, b);
    assert.notDeepEqual(a.params, remixParams(d, cur, {}, 43, 1).params);
    for (const [k, v] of Object.entries(a.params)) {
      const p = d.find((x) => x.key === k);
      if (p.min !== undefined) assert.ok(v >= p.min && v <= p.max, `${eng.id}.${k}=${v}`);
    }
    const locks = Object.fromEntries(d.map((p) => [p.key, true]));
    assert.deepEqual(remixParams(d, cur, locks, 42, 1).params, {});
    const one = d.find((p) => p.remix || p.type === 'seed');
    const partial = remixParams(d, cur, { [one.key]: true }, 42, 1);
    assert.ok(!(one.key in partial.params));
  }
});

test('remixed documents always render without refusal', () => {
  for (const eng of ENGINES) for (const st of eng.styles) for (let seed = 1; seed <= 6; seed++) {
    const doc = createDefaultDoc(reg, defs);
    const e = getEngine(eng.id);
    const cur = Object.fromEntries(e.params.map((p) => [p.key, p.default]));
    doc.engine = { id: eng.id, style: st.id, params: remixParams(e.params, cur, {}, seed, 1).params };
    const r = render(doc, reg);
    assert.ok(!r.refused && r.svg, `${eng.id}/${st.id} seed ${seed}`);
  }
});
