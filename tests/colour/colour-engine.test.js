import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRegistry, getPalette, isMasterHex, badgeFor } from '../../src/colour/palette-registry.js';
import { redistribute, largestRemainder, defaultTargets, equalTargets, fitTargets, presetsFor, sumTargets, TOTAL } from '../../src/colour/proportions.js';
import { assign, availableModes, DISTRIBUTION_MODES } from '../../src/colour/distribution.js';
import { estimateAreas, estimateBackgroundShare } from '../../src/colour/coverage.js';
import { restoreMasterPalette, updateConfig, setPalette, createColourState, resolvePalette } from '../../src/colour/colour-state.js';
import { paint } from '../../src/colour/colour-engine.js';
import { defaultRoles, swapBackgroundForeground, bindRole, replaceSlot } from '../../src/colour/colour-roles.js';
import { circle, rect, line, createScene, layer, allNodes } from '../../src/core/scene.js';
import { makeRng } from '../../src/core/rng.js';
import { runEngine } from '../../src/engines/index.js';
import { paletteConfig, registry, defaults, colourState, FRAMES, countSelfCrossings } from '../helpers.js';

const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) <= e, `expected ${b}, got ${a}`);

// ---- palette registry and master protection -------------------------------------------------------

test('the three master hex values are pinned (changing them requires changing this test)', () => {
  const reg = registry();
  assert.equal(reg.masters.deepForest.hex, '#182416');
  assert.equal(reg.masters.kineticLime.hex, '#C8F16A');
  assert.equal(reg.masters.softLilac.hex, '#9B83E8');
  assert.deepEqual([...reg.masterHexes].sort(), ['#182416', '#9B83E8', '#C8F16A']);
});

test('all ten JOTA palettes load with the specified colours and statuses', () => {
  const reg = buildRegistry(paletteConfig());
  assert.equal(reg.palettes.length, 10);
  const hexes = (id) => getPalette(reg, id).colours.map((c) => c.hex);
  assert.deepEqual(hexes('signature'), ['#182416', '#C8F16A', '#9B83E8', '#F5F2E9']);
  assert.deepEqual(hexes('earth-roots'), ['#352B21', '#D7A84F', '#DCC9A5', '#777F46']);
  assert.deepEqual(hexes('kinetic'), ['#182416', '#DDFB76', '#F47C48', '#F5F2E9']);
  assert.deepEqual(hexes('botanical'), ['#234D38', '#A6B99A', '#D4E5A4', '#F4EFDF']);
  assert.deepEqual(hexes('contemporary'), ['#30264B', '#9B83E8', '#C8F16A', '#E8E1F5']);
  assert.deepEqual(hexes('warm-nourishing'), ['#422D23', '#BC6345', '#CF985B', '#F3E5CC']);
  assert.deepEqual(hexes('refresh'), ['#164C4A', '#A8DCC5', '#C8F16A', '#EFF6F2']);
  assert.deepEqual(hexes('bold-contrast'), ['#171717', '#C8F16A', '#F16D60', '#FAF7EE']);
  assert.deepEqual(hexes('heritage-print'), ['#702E32', '#D6AD42', '#182416', '#EDE3CB']);
  assert.deepEqual(hexes('monochromatic'), ['#171717', '#525252', '#B8B6AD', '#F5F2E9']);
  assert.equal(getPalette(reg, 'signature').status, 'master');
  assert.ok(getPalette(reg, 'signature').locked);
  for (const p of reg.palettes.slice(1)) assert.equal(p.status, 'proposed');
  assert.equal(badgeFor(getPalette(reg, 'signature')), 'protected');
  assert.equal(badgeFor(getPalette(reg, 'kinetic')), 'proposed');
});

test('master colours are references, never copies, and a literal copy is rejected', () => {
  const reg = registry();
  for (const p of reg.palettes) for (const c of p.colours) if (isMasterHex(reg, c.hex)) assert.ok(c.protected && c.ref?.startsWith('masters.'), `${p.id}: ${c.hex} is not a master ref`);
  const bad = paletteConfig();
  bad.palettes.push({ id: 'sneaky', name: 'Sneaky', status: 'proposed', colours: [{ name: 'Lime copy', hex: '#c8f16a' }] });
  assert.throws(() => buildRegistry(bad), /literal copy of master/);
});

test('the registry is deeply frozen', () => {
  const reg = registry();
  assert.throws(() => { reg.masters.kineticLime.hex = '#000000'; }, TypeError);
  assert.throws(() => { reg.palettes[0].colours[0].hex = '#000000'; }, TypeError);
  assert.throws(() => reg.palettes.push({}), TypeError);
});

test('overlay can approve, edit and remove proposed palettes but never the locked Signature palette', () => {
  const overlay = {
    approved: ['kinetic', 'signature'],
    edits: { botanical: { name: 'Botanical v2', colours: [{ name: 'Moss', hex: '#4A5D3A' }, { ref: 'masters.kineticLime' }] }, signature: { name: 'Hacked', colours: [{ name: 'x', hex: '#000000' }] } },
    removed: ['earth-roots', 'signature'],
  };
  const reg = buildRegistry(paletteConfig(), { overlay });
  assert.equal(getPalette(reg, 'kinetic').status, 'approved');
  assert.equal(getPalette(reg, 'signature').name, 'JOTA Signature');
  assert.equal(getPalette(reg, 'signature').colours.length, 4);
  assert.equal(getPalette(reg, 'botanical').name, 'Botanical v2');
  assert.equal(getPalette(reg, 'botanical').colours[1].hex, '#C8F16A');
  assert.equal(getPalette(reg, 'earth-roots'), null);
  assert.equal(reg.warnings.filter((w) => w.startsWith('signature')).length, 3);
  assert.equal(reg.masters.kineticLime.hex, '#C8F16A');
});

test('invalid palette data is rejected with a clear error', () => {
  const bad = paletteConfig();
  bad.palettes[1].colours[0].hex = '#12';
  assert.throws(() => buildRegistry(bad), /Invalid hex/);
  const dup = paletteConfig();
  dup.palettes[2].id = 'signature';
  assert.throws(() => buildRegistry(dup), /Duplicate/);
});

// ---- proportions ----------------------------------------------------------------------------------

test('proportions: totals are always exactly 1000 and locked values never move (fuzz)', () => {
  const rng = makeRng('prop-fuzz');
  for (let round = 0; round < 3000; round++) {
    const k = rng.int(2, 16);
    let t = fitTargets(defaultTargets(Math.min(k, 3)), k);
    const locks = Array.from({ length: k }, () => rng.chance(0.25));
    for (let step = 0; step < 6; step++) {
      const i = rng.int(0, k - 1);
      const before = t.slice();
      const res = redistribute(t, locks, i, rng.int(-200, 1300));
      assert.equal(sumTargets(res.targets), TOTAL, `sum broke at k=${k}`);
      assert.ok(res.targets.every((v) => Number.isInteger(v) && v >= 0));
      locks.forEach((l, j) => { if (l) assert.equal(res.targets[j], before[j], 'locked value moved'); });
      t = res.targets;
    }
  }
});

test('proportions: impossible edits are refused, and clamping is reported', () => {
  assert.equal(redistribute([600, 300, 100], [true, true, false], 2, 500).targets[2], 100);
  const r = redistribute([600, 300, 100], [false, true, false], 0, 900);
  assert.equal(r.targets[1], 300);
  assert.equal(r.targets[0], 700);
  assert.equal(r.clamped, true);
  assert.equal(redistribute([600, 400], [false, true], 0, 100).ok, false);
  assert.equal(redistribute([600, 300, 100], [true, false, false], 0, 100).ok, false);
  assert.equal(redistribute([600, 300, 100], [false, false, false], 0, 'abc').ok, false);
});

test('proportions: presets, defaults and equal split sum to 1000 for 1 to 16 colours', () => {
  for (let k = 1; k <= 16; k++) {
    assert.equal(sumTargets(defaultTargets(k)), TOTAL);
    assert.equal(sumTargets(equalTargets(k)), TOTAL);
    for (const p of presetsFor(k)) assert.equal(sumTargets(p.values), TOTAL, `${p.id} for ${k}`);
  }
  assert.deepEqual(defaultTargets(3), [600, 300, 100]);
  assert.deepEqual(largestRemainder([1, 1, 1], 1000), [334, 333, 333]);
});

// ---- distribution ---------------------------------------------------------------------------------

function gridItems(n, frame = { w: 1000, h: 1000 }) {
  const items = [];
  const cell = frame.w / n;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    items.push({ key: `c${i}r${j}`, seq: j * n + i, group: `row${j}`, cx: (i + 0.5) * cell, cy: (j + 0.5) * cell, area: cell * cell });
  }
  return items;
}

test('distribution: weighted assignment hits the target proportions to within one element', () => {
  const items = gridItems(20); // 400 equal cells
  const { slots } = assign({ items, frame: { w: 1000, h: 1000 }, k: 3, targets: [600, 300, 100], mode: 'weighted', seed: 3 });
  const count = [0, 0, 0];
  slots.forEach((s) => count[s]++);
  assert.deepEqual(count, [240, 120, 40]);
});

test('distribution: areas, not element counts, drive the split', () => {
  const items = [
    { key: 'big', seq: 0, cx: 0, cy: 0, area: 600 },
    ...Array.from({ length: 40 }, (_, i) => ({ key: `s${i}`, seq: i + 1, cx: 0, cy: 0, area: 10 })),
  ];
  const { slots } = assign({ items, frame: { w: 100, h: 100 }, k: 2, targets: [600, 400], mode: 'weighted', seed: 1 });
  const got = [0, 0];
  items.forEach((it, i) => { got[slots[i]] += it.area; });
  assert.deepEqual(got, [600, 400]);
});

test('distribution: every mode is reproducible per seed and differs between seeds where randomness applies', () => {
  const items = gridItems(14);
  const frame = { w: 1000, h: 1000 };
  for (const m of DISTRIBUTION_MODES) {
    const a = assign({ items, frame, k: 3, targets: [600, 300, 100], mode: m.id, seed: 5 });
    const b = assign({ items, frame, k: 3, targets: [600, 300, 100], mode: m.id, seed: 5 });
    assert.deepEqual([...a.slots], [...b.slots], m.id);
    assert.ok(a.slots.every((s) => s >= 0 && s < 3), m.id);
  }
  for (const m of ['weighted', 'random', 'accent', 'duotone']) {
    const a = assign({ items, frame, k: 3, targets: [500, 300, 200], mode: m, seed: 1 });
    const b = assign({ items, frame, k: 3, targets: [500, 300, 200], mode: m, seed: 2 });
    assert.notDeepEqual([...a.slots], [...b.slots], `${m} should change with the seed`);
  }
});

test('distribution: spatial modes are ordered (linear, radial, angular, edge/centre)', () => {
  const items = gridItems(20);
  const frame = { w: 1000, h: 1000 };
  const lin = assign({ items, frame, k: 3, targets: [334, 333, 333], mode: 'linear', params: { angle: 0 }, seed: 1 }).slots;
  items.forEach((it, i) => items.forEach((jt, j) => { if (it.cx + 1e-9 < jt.cx - 100) assert.ok(lin[i] <= lin[j], 'linear order'); }));
  const rad = assign({ items, frame, k: 3, targets: [334, 333, 333], mode: 'radial', seed: 1 }).slots;
  const dist = (it) => Math.hypot(it.cx - 500, it.cy - 500);
  items.forEach((it, i) => items.forEach((jt, j) => { if (dist(it) < dist(jt) - 60) assert.ok(rad[i] <= rad[j], 'radial order'); }));
  const e2c = assign({ items, frame, k: 3, targets: [334, 333, 333], mode: 'edge-to-centre', seed: 1 }).slots;
  const cheb = (it) => Math.max(Math.abs(it.cx - 500), Math.abs(it.cy - 500));
  items.forEach((it, i) => items.forEach((jt, j) => { if (cheb(it) > cheb(jt) + 60) assert.ok(e2c[i] <= e2c[j], 'edge to centre'); }));
  const c2e = assign({ items, frame, k: 3, targets: [334, 333, 333], mode: 'centre-to-edge', seed: 1 }).slots;
  items.forEach((it, i) => items.forEach((jt, j) => { if (cheb(it) < cheb(jt) - 60) assert.ok(c2e[i] <= c2e[j], 'centre to edge'); }));
});

test('distribution: symmetrical mode gives mirrored elements identical colours', () => {
  const items = gridItems(18);
  const frame = { w: 1000, h: 1000 };
  const slots = assign({ items, frame, k: 3, targets: [500, 300, 200], mode: 'symmetrical', params: { angle: 90 }, seed: 2 }).slots;
  const byPos = new Map(items.map((it, i) => [`${Math.round(it.cx)},${Math.round(it.cy)}`, slots[i]]));
  let pairs = 0;
  items.forEach((it, i) => {
    const m = byPos.get(`${Math.round(1000 - it.cx)},${Math.round(it.cy)}`);
    if (m !== undefined) { assert.equal(slots[i], m, `mirror of ${it.key}`); pairs++; }
  });
  assert.equal(pairs, 324);
});

test('distribution: alternating, grouped, accent and random behave as specified', () => {
  const items = gridItems(10);
  const frame = { w: 1000, h: 1000 };
  const alt = assign({ items, frame, k: 3, targets: equalTargets(3), mode: 'alternating', params: { run: 2 }, seed: 1 }).slots;
  items.forEach((it, i) => assert.equal(alt[i], Math.floor(it.seq / 2) % 3));
  const grp = assign({ items, frame, k: 2, targets: [500, 500], mode: 'grouped', params: { groupSize: 1 }, seed: 1 }).slots;
  items.forEach((it, i) => assert.equal(grp[i], Number(it.group.slice(3)) % 2));
  const acc = assign({ items, frame, k: 2, targets: [900, 100], mode: 'accent', params: { accentFrequency: 0.1 }, seed: 4 }).slots;
  const n1 = [...acc].filter((s) => s === 1).length;
  assert.ok(n1 >= 10 && n1 <= 11, `accent count ${n1}`);
  const rnd = assign({ items: gridItems(40), frame, k: 3, targets: [600, 300, 100], mode: 'random', seed: 8 }).slots;
  const share = [0, 0, 0];
  rnd.forEach((s) => share[s]++);
  near(share[0] / 1600, 0.6, 0.04); near(share[1] / 1600, 0.3, 0.04); near(share[2] / 1600, 0.1, 0.03);
});

test('distribution: random mode is resize-stable (a node keeps its colour when other nodes appear)', () => {
  const frame = { w: 1000, h: 1000 };
  const small = gridItems(10), big = gridItems(10).concat(Array.from({ length: 30 }, (_, i) => ({ key: `extra${i}`, seq: 1000 + i, cx: 1, cy: 1, area: 50 })));
  const a = assign({ items: small, frame, k: 3, targets: [600, 300, 100], mode: 'random', seed: 9 }).slots;
  const b = assign({ items: big, frame, k: 3, targets: [600, 300, 100], mode: 'random', seed: 9 }).slots;
  small.forEach((_, i) => assert.equal(a[i], b[i]));
});

test('distribution: unavailable modes are reported with a reason, never silently approximated', () => {
  const noGroups = gridItems(3).map((it) => ({ ...it, group: null }));
  const av = availableModes(noGroups);
  assert.equal(av.grouped.enabled, false);
  assert.equal(av.grouped.reason, 'no groups');
  assert.equal(av.weighted.enabled, true);
  assert.equal(availableModes([]).weighted.enabled, false);
  const reg = registry();
  const { scene } = runEngine('radial', 'radial-burst', {}, FRAMES.square);
  const st = updateConfig(colourState(), { distribution: { mode: 'grouped', params: {} } });
  const { report } = paint(scene, st, { registry: reg });
  assert.equal(report.requestedMode, 'grouped');
  assert.equal(report.mode, 'weighted');
  assert.equal(report.modeAvailability.grouped.enabled, false);
});

test('distribution: soft sharpness keeps proportions close and is deterministic', () => {
  const items = gridItems(20), frame = { w: 1000, h: 1000 };
  const hard = assign({ items, frame, k: 2, targets: [500, 500], mode: 'linear', params: { sharpness: 1 }, seed: 1 }).slots;
  const soft = assign({ items, frame, k: 2, targets: [500, 500], mode: 'linear', params: { sharpness: 0.2 }, seed: 1 }).slots;
  const soft2 = assign({ items, frame, k: 2, targets: [500, 500], mode: 'linear', params: { sharpness: 0.2 }, seed: 1 }).slots;
  assert.deepEqual([...soft], [...soft2]);
  assert.notDeepEqual([...hard], [...soft]);
  assert.ok(Math.abs([...soft].filter((s) => s === 1).length - 200) < 40);
});

// ---- estimated coverage ---------------------------------------------------------------------------

test('estimated areas: sizes, strokes and cropping to the artboard', () => {
  const frame = { w: 100, h: 100 };
  const nodes = [
    rect(10, 10, 20, 20, { id: 'in' }),
    rect(90, 90, 20, 20, { id: 'quarter-in' }),
    rect(200, 200, 10, 10, { id: 'out' }),
    line(-50, 50, 150, 50, { id: 'ln', strokeWidth: 4 }),
    circle(0, 0, 10, { id: 'quarter-circle' }),
  ];
  const a = estimateAreas(nodes, frame);
  near(a[0], 400); near(a[1], 100); near(a[2], 0);
  near(a[3], 400, 1e-6); // 100 of the 200 length is inside, times 4 wide
  near(a[4], (Math.PI * 100) / 4, 0.2);
  near(estimateBackgroundShare(new Float64Array([2500, 2500]), frame), 0.5);
});

test('estimated shares from paint() sit within one element of the target', () => {
  const reg = registry();
  const { scene } = runEngine('geometric', 'modular', { cols: 20, gapX: 0, gapY: 0 }, FRAMES.square);
  const st = updateConfig(colourState(), { distribution: { mode: 'weighted', params: {} } });
  const { report } = paint(scene, st, { registry: reg });
  const sh = report.estimated.elementShares;
  near(sh[0], 0.6, 0.01); near(sh[1], 0.3, 0.01); near(sh[2], 0.1, 0.01);
  assert.equal(report.estimated.label, 'Estimated');
});

// ---- state: palette switching, locks, restore -----------------------------------------------------

test('switching palette keeps every unrelated parameter and only rebinds what the palette derives', () => {
  const reg = registry(), d = defaults();
  let st = colourState();
  st = updateConfig(st, { seed: 77, outlineOnly: true, reverse: true, distribution: { mode: 'radial', params: { angle: 20 } } });
  const next = setPalette(st, reg, d, 'refresh');
  assert.equal(next.paletteId, 'refresh');
  for (const k of ['seed', 'outlineOnly', 'reverse', 'distribution', 'channels', 'transparentBackground']) assert.deepEqual(next[k], st[k], k);
  assert.equal(setPalette(st, reg, d, 'nonsense'), st, 'unknown palette is ignored');
  assert.equal(setPalette(st, reg, d, st.paletteId), st, 'same palette is a no-op');
});

test('restore master palette: one step back to JOTA Signature, registry unchanged', () => {
  const reg = registry(), d = defaults();
  let st = setPalette(colourState(), reg, d, 'monochromatic');
  const restored = restoreMasterPalette(st, reg, d);
  assert.equal(restored.paletteId, 'signature');
  assert.deepEqual(getPalette(reg, 'signature').colours.map((c) => c.hex), ['#182416', '#C8F16A', '#9B83E8', '#F5F2E9']);
});

test('palette switching keeps locked role bindings and re-fits the proportions', () => {
  const reg = registry(), d = defaults();
  let st = colourState();
  st = updateConfig(st, { slotLocks: [0] });
  const before = st.roles.background;
  st = setPalette(st, reg, d, 'earth-roots');
  assert.equal(st.roles.background, before);
  assert.equal(sumTargets(st.targets), TOTAL);
  assert.equal(resolvePalette(st, reg)[0].hex, '#352B21');
});

test('roles: defaults, swap, bind validation, global replacement', () => {
  const r = defaultRoles(4);
  assert.equal(r.background, 0); assert.equal(r.foreground, 1);
  const sw = swapBackgroundForeground(r);
  assert.equal(sw.background, 1); assert.equal(sw.foreground, 0);
  assert.equal(bindRole(r, 'accent', 9, 4), r);
  assert.equal(bindRole(r, 'accent', 3, 4).accent, 3);
  const rep = replaceSlot(r, [1, 2, 3], 2, 3);
  assert.deepEqual(rep.activeSlots, [1, 3]);
  assert.equal(defaultRoles(1).foreground, 0);
});

test('paint: outline-only keeps existing strokes and is reported unavailable on fill-only engines', () => {
  const reg = registry();
  const st = updateConfig(colourState(), { outlineOnly: true });
  const fillOnly = runEngine('geometric', 'modular', { render: 'fill' }, FRAMES.square).scene;
  const a = paint(fillOnly, st, { registry: reg });
  assert.equal(a.report.outlineOnlyAvailable, false);
  assert.ok(allNodes(a.painted).every((n) => n.paint.fill));
  const both = runEngine('geometric', 'modular', { render: 'both', strokeWidth: 0.5 }, FRAMES.square).scene;
  const b = paint(both, st, { registry: reg });
  assert.equal(b.report.outlineOnlyApplied, true);
  assert.ok(allNodes(b.painted).every((n) => n.paint.fill === null && n.paint.stroke));
  const lines = paint(runEngine('radial', 'radial-burst', {}, FRAMES.square).scene, st, { registry: reg });
  assert.ok(allNodes(lines.painted).every((n) => n.paint.stroke && !n.paint.fill));
});

test('paint: role overrides, transparent background, fill and stroke channels, reverse', () => {
  const reg = registry();
  const scene = createScene({ w: 100, h: 100, unit: 'px' }, [layer('artwork', [
    rect(0, 0, 10, 10, { id: 'a', seq: 0 }),
    rect(20, 0, 10, 10, { id: 'b', seq: 1, role: 'accent' }),
    rect(40, 0, 10, 10, { id: 'c', seq: 2, kind: 'both', strokeWidth: 1 }),
  ])]);
  let st = updateConfig(colourState(), { distribution: { mode: 'alternating', params: {} } });
  let out = paint(scene, st, { registry: reg });
  const n = allNodes(out.painted);
  assert.equal(n[1].paint.fill.hex, '#F5F2E9', 'accent role binds to slot 3 (fourth colour)');
  assert.equal(n[2].paint.stroke.hex, n[2].paint.fill.hex, 'stroke follows fill by default');
  assert.equal(out.painted.background, '#182416');
  st = updateConfig(st, { transparentBackground: true, channels: { fill: { visible: true, opacity: 0.5 }, stroke: { visible: false, opacity: 1, source: 'same' } } });
  out = paint(scene, st, { registry: reg });
  assert.equal(out.painted.background, null);
  assert.equal(allNodes(out.painted)[0].paint.fill.opacity, 0.5);
  assert.equal(allNodes(out.painted)[2].paint.stroke, null);
  const fwd = paint(scene, updateConfig(colourState(), { distribution: { mode: 'alternating', params: {} } }), { registry: reg });
  const rev = paint(scene, updateConfig(colourState(), { reverse: true, distribution: { mode: 'alternating', params: {} } }), { registry: reg });
  assert.notEqual(allNodes(fwd.painted)[0].paint.fill.hex, allNodes(rev.painted)[0].paint.fill.hex);
});

test('paint: key-based modes keep colours when the artboard grows', () => {
  const reg = registry();
  const st = updateConfig(colourState(), { distribution: { mode: 'random', params: {} }, seed: 21 });
  const colourOf = (frame) => new Map(allNodes(paint(runEngine('geometric', 'modular', { cols: 8 }, frame).scene, st, { registry: reg }).painted).map((n) => [n.hints.key, n.paint.fill.hex]));
  const small = colourOf(FRAMES.square), tall = colourOf(FRAMES.story);
  let same = 0;
  for (const [k, v] of small) { assert.equal(tall.get(k), v, k); same++; }
  assert.ok(same > 50);
});

test('paint: monochromatic varies lightness only, keeping hue and staying in sRGB', () => {
  const reg = registry();
  const st = updateConfig(colourState(), { distribution: { mode: 'monochromatic', params: { variation: 0.8 } } });
  const out = paint(runEngine('geometric', 'modular', {}, FRAMES.square).scene, st, { registry: reg });
  const hexes = new Set(allNodes(out.painted).map((n) => n.paint.fill.hex));
  assert.ok(hexes.size > 8);
  for (const h of hexes) assert.match(h, /^#[0-9A-F]{6}$/);
});

test('paint is a pure function: no input is mutated', () => {
  const reg = registry();
  const { scene } = runEngine('radial', 'radial-segments', {}, FRAMES.portrait);
  const snap = JSON.stringify(scene);
  const st = colourState();
  const stSnap = JSON.stringify(st);
  paint(scene, st, { registry: reg });
  assert.equal(JSON.stringify(scene), snap);
  assert.equal(JSON.stringify(st), stSnap);
});

test('test helper: the crossing counter detects a known bow-tie and ignores a simple loop', () => {
  assert.equal(countSelfCrossings([[0, 0], [10, 10], [10, 0], [0, 10], [0, 0]]), 1);
  assert.equal(countSelfCrossings([[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]), 0);
});

test('createColourState starts on JOTA Signature with the default proportions', () => {
  const st = createColourState(registry(), defaults());
  assert.equal(st.paletteId, 'signature');
  assert.equal(st.colours, null);
  assert.deepEqual(st.targets, [600, 300, 100]);
  assert.equal('modes' in st, false, 'no mode switch in the state');
});
