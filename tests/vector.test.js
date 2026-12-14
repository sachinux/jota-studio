import test from 'node:test';
import assert from 'node:assert/strict';
import { ENGINES, runEngine } from '../src/engines/index.js';
import { toVector, fromVector, transformScene, applyTreatments, shapeCommands, VECTOR_VERSION } from '../src/core/vector.js';
import { geometrySignature } from '../src/core/scene.js';
import { render } from '../src/renderer/pipeline.js';
import { createDefaultDoc } from '../src/presets/doc.js';
import { FRAMES, registry, defaults, sceneNodes } from './helpers.js';

const frame = FRAMES.square;
const all = ENGINES.flatMap((e) => e.styles.map((s) => [e.id, s.id]));

test('every style of every engine is readable through the vector interface', () => {
  assert.ok(all.length >= 43);
  for (const [eid, sid] of all) {
    const r = runEngine(eid, sid, {}, frame);
    const v = r.vector();
    assert.equal(v.version, VECTOR_VERSION);
    assert.equal(v.shapeCount, sceneNodes(r.scene).length, `${eid}/${sid}`);
    for (const s of v.layers.flatMap((l) => l.shapes)) {
      assert.ok(s.cmds.length >= 2 && s.cmds[0][0] === 'M', `${eid}/${sid} ${s.id}`);
      assert.ok(Object.values(s.bbox).every(Number.isFinite), `${eid}/${sid} bbox`);
      assert.ok(Number.isFinite(s.length) && Number.isFinite(s.fillArea));
      assert.ok(s.id && s.key !== undefined && s.kind, `${eid}/${sid} hints carried`);
    }
    assert.equal(r.vector(), v, 'built once');
  }
});

test('round trip keeps the hints and the exact commands of every shape', () => {
  for (const [eid, sid] of all) {
    const r = runEngine(eid, sid, {}, frame);
    const back = fromVector(r.vector());
    const a = sceneNodes(r.scene), b = sceneNodes(back);
    assert.equal(a.length, b.length);
    a.forEach((n, i) => {
      assert.deepEqual(b[i].hints, n.hints, `${eid}/${sid}`);
      assert.deepEqual(b[i].cmds, shapeCommands(n), `${eid}/${sid} ${n.hints.id}`);
    });
  }
});

test('reading a scene never mutates it', () => {
  const r = runEngine('curves', 'guilloche', {}, frame);
  const before = geometrySignature(r.scene);
  toVector(r.scene); transformScene(r.scene, [1, 0, 0, 1, 10, 10]); applyTreatments(r.scene, [{ id: 'noop', apply: (d) => d }]);
  assert.equal(geometrySignature(r.scene), before);
});

test('translate then translate back is an identity on the commands', () => {
  for (const [eid, sid] of [['geometric', 'truchet'], ['radial', 'spiral-burst'], ['curves', 'herringbone']]) {
    const r = runEngine(eid, sid, {}, frame);
    const there = transformScene(r.scene, [1, 0, 0, 1, 37.5, -12.25]), back = transformScene(there, [1, 0, 0, 1, -37.5, 12.25]);
    const a = sceneNodes(r.scene), b = sceneNodes(back);
    a.forEach((n, i) => {
      const ca = shapeCommands(n), cb = b[i].cmds;
      assert.equal(ca.length, cb.length);
      ca.forEach((c, j) => c.forEach((v, k) => { if (typeof v === 'number') assert.ok(Math.abs(v - cb[j][k]) < 1e-9, `${eid}/${sid}`); }));
    });
  }
});

test('similarity transforms keep arcs exact: radius scales, nothing is flattened', () => {
  const r = runEngine('geometric', 'modular-arcs', {}, frame);
  const t = transformScene(r.scene, [0.5, 0, 0, 0.5, 0, 0]);
  const a = sceneNodes(r.scene).flatMap((n) => n.cmds.filter((c) => c[0] === 'A')), b = sceneNodes(t).flatMap((n) => n.cmds.filter((c) => c[0] === 'A'));
  assert.ok(a.length > 10 && a.length === b.length);
  a.forEach((c, i) => assert.ok(Math.abs(b[i][1] - c[1] / 2) < 1e-9));
});

test('a treatment runs between engine and colour and its geometry is what gets painted and exported', () => {
  const reg = registry(), doc = createDefaultDoc(reg, defaults());
  doc.engine = { id: 'radial', style: 'polar-grid', params: {} };
  const plain = render(doc, reg), cache = {};
  const shift = { id: 'shift', params: { dx: 25 }, apply: (v, p) => { for (const l of v.layers) for (const s of l.shapes) { s.cmds = s.cmds.map((c) => c.map((x, i) => (c[0] !== 'A' && typeof x === 'number' && i % 2 === 1 ? x + p.dx : x))); } return v; } };
  const moved = render(doc, reg, { treatments: [shift], cache });
  assert.notEqual(plain.svg, moved.svg);
  assert.equal(moved.nodeCount, plain.nodeCount);
  assert.ok(moved.vector().layers[0].shapes.length === plain.nodeCount);
  const again = render(doc, reg, { treatments: [shift], cache });
  assert.equal(again.svg, moved.svg);
  assert.equal(render(doc, reg, { treatments: [] }).svg, plain.svg, 'no treatments is the identity');
});

test('a treatment that returns something else is rejected clearly', () => {
  const r = runEngine('radial', 'polar-grid', {}, frame);
  assert.throws(() => applyTreatments(r.scene, [{ id: 'bad', apply: () => null }]), /bad/);
});
