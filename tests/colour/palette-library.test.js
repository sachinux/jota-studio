import test from 'node:test';
import assert from 'node:assert/strict';
import { registry, defaults, colourState, FRAMES, universalConfig, paletteConfig } from '../helpers.js';
import { buildRegistry, getPalette, searchPalettes, groupByCollection, randomPalette } from '../../src/colour/palette-registry.js';
import { setPalette, setBackground, shuffleRoles, setColour, resetEdits, resolvePalette, isEdited, createColourState } from '../../src/colour/colour-state.js';
import { paint } from '../../src/colour/colour-engine.js';
import { runEngine } from '../../src/engines/index.js';
import { fromHex, toOklch } from '../../src/colour/colour-model.js';
import { createPreferences } from '../../src/ui/state/preferences.js';

// The specification: the 50 palettes exactly as briefed (number, name, four colours).
const SPEC = `
1|JOTA Signature|182416 C8F16A 9B83E8 F5F2E9
2|Earth & Roots|352B21 D7A84F DCC9A5 777F46
3|Kinetic|182416 DDFB76 F47C48 F5F2E9
4|Botanical|234D38 A6B99A D4E5A4 F4EFDF
5|Contemporary|30264B 9B83E8 C8F16A E8E1F5
6|Warm & Nourishing|422D23 BC6345 CF985B F3E5CC
7|Refresh|164C4A A8DCC5 C8F16A EFF6F2
8|Bold Contrast|171717 C8F16A F16D60 FAF7EE
9|Heritage Print|702E32 D6AD42 182416 EDE3CB
10|JOTA Monochrome|171717 525252 B8B6AD F5F2E9
11|Desert Clay|633D2E BF795A D9B99B F2E5D5
12|Olive Grove|343E28 808B51 BAC49A E8E5D5
13|Sand Dune|80644B C3A47B E2CDA8 FAF0DD
14|Forest Floor|25382B 53734D A4AD83 D6C5A3
15|Burnt Earth|492C24 A34F35 D99D61 F0D9B5
16|Lavender Milk|75658F B8A5D6 E0CFEF FAF4F0
17|Peach Bloom|A76D70 F4B5A5 F9D8C2 FFF4E6
18|Powder Blue|48698C 9DBFE2 CDDFF0 F2F5F9
19|Pistachio Cream|71845B B9CC92 E0E8B9 FAF5E4
20|Pastel Confetti|B8C9E5 E9BDD0 DCE7B5 F5ECDD
21|Electric Pop|202020 EFFF45 FF4F91 7557FF
22|Cobalt Punch|1738B5 F4D738 F7F4E9 161A28
23|Tangerine|391B13 FF7138 FFCF56 FFF1D5
24|Acid Studio|252525 CFFF04 B05CFF F5F5F5
25|Primary Play|E53935 F5C842 2954D1 F6F4EA
26|Urban Lilac|24222B AA92D8 D9D7E1 F7F7F2
27|Digital Olive|252B24 ADB968 E1E7D4 B7A0D1
28|Modern Editorial|222222 D7CBB7 A84636 F6F3EC
29|Nordic Modern|293C43 72989F E4BCA3 F1F1E9
30|Studio Contrast|171717 F0EBDC E75D50 5376BD
31|Seventies|65452C D88939 B4A24D F3DEB3
32|Retro Diner|AD3C45 77B9B2 F4D2A8 FFF5E6
33|Vintage Sports|223E56 D76A42 C6AD63 EFE4CB
34|Old Cinema|502C38 C59054 62847A E8DCC1
35|Memphis|E97891 7256B3 F1CD55 52B5AD
36|Ocean Depth|173B57 397C91 A8DCC5 EFF6F2
37|Arctic|293D59 8AB9D6 D1E8F0 F7FCFF
38|Coastal|255C68 73B7B7 D5DCC1 F6F0DF
39|Midnight Blue|152238 4066A3 8CAAD7 E4EAF5
40|Cool Mint|20483E 56A78F B4E3D2 F0F9F5
41|Emerald Gold|123E32 287C59 C9A45D F0E6D2
42|Royal Amethyst|30203F 754D9A C5AEDB E9DFCC
43|Ruby Velvet|491C2B A63D55 D8A36C F5E6D8
44|Sapphire|172A49 345C96 C7A76B E7EAF1
45|Imperial Jade|173C37 438D7D B1C5A2 EAD7AA
46|Pure Monochrome|111111 555555 AAAAAA FFFFFF
47|Warm Minimal|332F2B 8B8175 C6BDAF F5F1EA
48|Stone|3C403E 797F7A B8BDB5 EDEFE9
49|Ink & Paper|151515 454545 D6CFC0 F8F5EB
50|Soft Charcoal|212121 606060 B6B3AD F2F0EB
`.trim().split('\n').map((l) => { const [n, name, cols] = l.split('|'); return { n: Number(n), name, colours: cols.split(' ').map((c) => `#${c}`) }; });

const reg = registry(), d = defaults();

test('library: at least 60 palettes, all four colours, unique ids', () => {
  assert.ok(reg.palettes.length >= 60, `${reg.palettes.length} palettes`);
  assert.equal(new Set(reg.palettes.map((p) => p.id)).size, reg.palettes.length);
  for (const p of reg.palettes) assert.equal(p.colours.length, 4, p.id);
});

test('library: the 50 briefed palettes match the specification exactly, by number, name and colour', () => {
  assert.equal(SPEC.length, 50);
  for (const s of SPEC) {
    const p = reg.palettes.find((x) => x.number === s.n);
    assert.ok(p, `palette ${s.n}`);
    assert.equal(p.name, s.name, `name ${s.n}`);
    assert.deepEqual(p.colours.map((c) => c.hex), s.colours, s.name);
  }
});

test('library: JOTA Signature is first, the default and protected', () => {
  assert.equal(reg.palettes[0].id, 'signature');
  assert.equal(d.defaultPaletteId, 'signature');
  assert.equal(colourState().paletteId, 'signature');
  assert.equal(getPalette(reg, 'signature').locked, true);
});

test('library: every palette has a collection and category; every collection and category is used', () => {
  assert.equal(reg.collections.length, 9);
  assert.deepEqual(reg.tags.map((t) => t.id), ['earthy', 'pastel', 'vibrant', 'neutral', 'retro', 'contemporary', 'warm', 'cool', 'jewel', 'monochromatic']);
  for (const p of reg.palettes) { assert.ok(p.collection, p.id); assert.ok(p.tags.length >= 1, p.id); }
  for (const c of reg.collections) assert.ok(reg.palettes.filter((p) => p.collection === c.id).length >= 5, c.id);
  for (const t of reg.tags) assert.ok(reg.palettes.filter((p) => p.tags.includes(t.id)).length >= 5, t.id);
  assert.equal(groupByCollection(reg).flatMap((g) => g.palettes).length, reg.palettes.length);
});

test('library: master colours appear only as protected references, never as a literal copy', () => {
  const masters = new Set(reg.masterHexes);
  const uni = universalConfig().palettes.flatMap((p) => p.colours.map((c) => c.toUpperCase()));
  for (const h of uni) assert.ok(!masters.has(h), `universal palette contains master ${h}`);
  const bad = { ...universalConfig(), palettes: [{ id: 'x', name: 'X', collection: 'jota', tags: [], status: 'proposed', colours: ['#C8F16A', '#000000', '#111111', '#222222'] }] };
  assert.throws(() => buildRegistry(paletteConfig(), { universal: bad }), /master/);
  assert.throws(() => buildRegistry(paletteConfig(), { universal: { ...universalConfig(), palettes: [{ id: 'y', name: 'Y', collection: 'nope', colours: ['#000000'] }] } }), /collection/);
});

test('search: by name, collection, category, hex and number; every word must match', () => {
  const names = (q, o) => searchPalettes(reg, q, o).map((p) => p.name);
  assert.deepEqual(names('memphis'), ['Memphis']);
  assert.ok(names('JEWEL').includes('Sapphire'));
  assert.ok(names('retro').includes('Seventies'));
  assert.ok(names('#c8f16a').includes('Bold Contrast') && names('C8F16A').includes('Refresh'));
  assert.ok(names('premium').includes('Imperial Jade'), 'collection name');
  assert.equal(names('retro memphis').length, 1);
  assert.equal(searchPalettes(reg, '').length, reg.palettes.length);
  assert.equal(searchPalettes(reg, 'zzzz').length, 0);
  assert.ok(searchPalettes(reg, '', { tag: 'cool' }).every((p) => p.tags.includes('cool')));
});

test('random palette: never the current one, pure given its random source', () => {
  for (let i = 0; i < 40; i++) assert.notEqual(randomPalette(reg, 'signature', () => i / 40).id, 'signature');
  assert.equal(randomPalette(reg, 'x', () => 0).id, reg.palettes[0].id);
  assert.equal(randomPalette(reg, 'x', () => 0.999999).id, reg.palettes.at(-1).id);
});

test('palette switching assigns background, primary, secondary and accent in palette order, automatically', () => {
  for (const p of reg.palettes) {
    const st = setPalette(colourState(), reg, d, p.id);
    assert.deepEqual([st.roles.background, st.roles.foreground, st.roles.secondary, st.roles.accent], [0, 1, 2, 3], p.id);
    assert.deepEqual(st.activeSlots, [1, 2, 3], p.id);
    assert.equal(st.colours, null);
  }
});

test('any swatch can become the background; the others paint the elements', () => {
  let st = colourState();
  for (let i = 0; i < 4; i++) {
    const s = setBackground(st, reg, i);
    assert.equal(s.roles.background, i);
    assert.ok(!s.activeSlots.includes(i));
    assert.equal(new Set([i, ...s.activeSlots]).size, 4);
    assert.equal(s.targets.reduce((a, b) => a + b, 0), 1000);
  }
  assert.equal(setBackground(st, reg, 9), st);
  assert.equal(setBackground(st, reg, 0), st);
});

test('shuffle: deterministic, always changes the arrangement, keeps background distinct from primary, never edits colours', () => {
  const a = shuffleRoles(colourState(), reg), b = shuffleRoles(colourState(), reg);
  assert.deepEqual(a, b, 'same input, same result');
  assert.notDeepEqual(a.roles, colourState().roles);
  assert.equal(a.shuffle, 1);
  for (const p of reg.palettes) {
    let st = setPalette(colourState(), reg, d, p.id);
    const L = resolvePalette(st, reg).map((c) => toOklch(fromHex(c.hex)).L);
    const spread = Math.max(...L) - Math.min(...L);
    for (let i = 0; i < 6; i++) {
      const next = shuffleRoles(st, reg);
      assert.notDeepEqual(next.roles, st.roles, `${p.id} step ${i}`);
      assert.equal(new Set([next.roles.background, ...next.activeSlots]).size, 4);
      assert.deepEqual(resolvePalette(next, reg).map((c) => c.hex), resolvePalette(st, reg).map((c) => c.hex));
      if (spread >= 0.4) assert.ok(Math.abs(L[next.roles.background] - L[next.roles.foreground]) >= 0.2, `${p.id}: background too close to primary`);
      st = next;
    }
  }
});

test('edit palette: unprotected colours editable, protected ones never, reset restores the shipped palette', () => {
  let st = colourState();
  assert.equal(setColour(st, reg, 0, '#000000'), st, 'Deep Forest is protected');
  assert.equal(setColour(st, reg, 1, '#000000'), st, 'Kinetic Lime is protected');
  assert.equal(setColour(st, reg, 3, 'red'), st, 'invalid hex rejected');
  st = setColour(st, reg, 3, '#abcdef');
  assert.equal(resolvePalette(st, reg)[3].hex, '#ABCDEF');
  assert.ok(isEdited(st, reg));
  assert.equal(setColour(st, reg, 3, '#F5F2E9').colours, null, 'editing back to the original clears the edit');
  assert.equal(resetEdits(st).colours, null);
  assert.equal(setPalette(st, reg, d, 'refresh').colours, null, 'switching palette drops edits');
  const earth = setColour(setPalette(colourState(), reg, d, 'earth-roots'), reg, 0, '#101010');
  assert.equal(resolvePalette(earth, reg)[0].hex, '#101010', 'non-master palettes are fully editable');
});

test('every palette paints every engine style: valid hex output, background resolved, no geometry change', () => {
  const styles = [['geometric', 'modular'], ['curves', 'sine'], ['radial', 'ripples']];
  for (const [eid, sid] of styles) {
    const { scene } = runEngine(eid, sid, {}, FRAMES.square);
    for (const p of reg.palettes) {
      const { painted, report } = paint(scene, setPalette(colourState(), reg, d, p.id), { registry: reg });
      assert.match(painted.background, /^#[0-9A-F]{6}$/, p.id);
      assert.equal(painted.background, p.colours[0].hex, `${p.id} background is the first colour`);
      const used = new Set(painted.layers.flatMap((l) => l.nodes).flatMap((n) => [n.paint.fill?.hex, n.paint.stroke?.hex]).filter(Boolean));
      for (const h of used) assert.ok(p.colours.some((c) => c.hex === h), `${p.id}: ${h} is not in the palette`);
      assert.ok(report.estimated.activeHex.length === 3);
    }
  }
});

test('favourites and recents: stored in preferences, never in the document', () => {
  const store = new Map();
  const prefs = createPreferences({ getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) });
  prefs.toggleFavourite('palettes', 'memphis');
  prefs.toggleFavourite('palettes', 'stone');
  assert.deepEqual(prefs.get().favourites.palettes, ['stone', 'memphis']);
  assert.ok(prefs.isFavourite('palettes', 'memphis'));
  prefs.toggleFavourite('palettes', 'memphis');
  assert.ok(!prefs.isFavourite('palettes', 'memphis'));
  for (const id of ['a', 'b', 'c', 'a', 'd', 'e', 'f', 'g', 'h', 'i', 'j']) prefs.pushRecent('palettes', id);
  const r = prefs.get().recents.palettes;
  assert.equal(r[0], 'j'); assert.equal(r.length, 8); assert.equal(new Set(r).size, 8);
  prefs.toggleFavourite('nonsense', 'x'); prefs.pushRecent('nonsense', 'x');
  const again = createPreferences({ getItem: (k) => store.get(k) ?? null, setItem() {} });
  assert.deepEqual(again.get().favourites.palettes, ['stone'], 'survives a reload');
  assert.ok(!JSON.stringify(createColourState(reg, d)).includes('favourite'));
});
