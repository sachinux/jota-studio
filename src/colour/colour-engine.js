// colour.paint(): the ONLY step that resolves colour. Pure function of (scene, colourState).
// It never mutates or regenerates geometry; painted nodes share the original geometry fields.

import { allNodes, nodeCentroid } from '../core/scene.js';
import { estimateAreas, estimateBackgroundShare } from './coverage.js';
import { assign, availableModes } from './distribution.js';
import { resolvePalette } from './colour-state.js';
import { NODE_ROLE_TO_BINDING } from './colour-roles.js';
import { fromHex, toOklch, fromOklch } from './colour-model.js';
import { fitTargets } from './proportions.js';

function colourAt(palette, slot) {
  const c = palette[slot] ?? palette[0];
  return c.hex;
}

/** Apply a monochromatic tint/shade offset in OKLCH (lightness only, chroma and hue preserved). */
function varyLightness(hex, v) {
  if (!v) return hex;
  const o = toOklch(fromHex(hex));
  const L = Math.min(0.98, Math.max(0.05, o.L + v * 0.25));
  return fromOklch(L, o.C, o.h).hex;
}

export function buildItems(nodes, areas) {
  return nodes.map((n, i) => {
    const [cx, cy] = nodeCentroid(n);
    return { key: n.hints.key ?? n.hints.id ?? String(i), seq: n.hints.seq ?? i, group: n.hints.group, cx, cy, area: areas[i] };
  });
}

export function paint(scene, state, { registry }) {
  const cfg = state;
  const palette = resolvePalette(state, registry);
  const nodes = allNodes(scene);
  const frame = { w: scene.w, h: scene.h };
  const areas = estimateAreas(nodes, frame);
  const items = buildItems(nodes, areas);

  // active colour list (reversal reverses colours together with their proportions)
  let active = cfg.activeSlots.filter((s) => s < palette.length);
  if (!active.length) active = [0];
  let targets = fitTargets(cfg.targets, active.length);
  if (cfg.reverse) { active = active.slice().reverse(); targets = targets.slice().reverse(); }

  const modes = availableModes(items);
  const wanted = cfg.distribution.mode;
  const mode = modes[wanted]?.enabled ? wanted : 'weighted';

  const { slots, variation } = assign({
    items, frame, k: active.length, targets, mode, params: cfg.distribution.params, seed: cfg.seed,
  });

  const roleHex = (role) => {
    const slot = cfg.roles[role];
    return slot === null || slot === undefined ? null : colourAt(palette, slot);
  };

  let outlineCount = 0;
  const perSlotArea = new Float64Array(active.length);
  const painted = nodes.map((n, i) => {
    let hex = colourAt(palette, active[slots[i]]);
    const binding = NODE_ROLE_TO_BINDING[n.hints.role];
    if (binding) hex = roleHex(binding) ?? hex;
    else if (mode === 'monochromatic') hex = varyLightness(hex, variation[i]);
    perSlotArea[slots[i]] += areas[i];

    const alpha = 1;
    const fillCh = cfg.channels.fill, strokeCh = cfg.channels.stroke;
    const sw = n.style.strokeWidth;
    let fill = null, stroke = null;

    if (n.hints.kind === 'stroke') {
      if (strokeCh.visible) stroke = { hex, opacity: alpha * strokeCh.opacity };
    } else if (cfg.outlineOnly && sw > 0) {
      outlineCount++;
      if (strokeCh.visible) stroke = { hex, opacity: alpha * strokeCh.opacity };
    } else {
      if (fillCh.visible) fill = { hex, opacity: alpha * fillCh.opacity };
      if (n.hints.kind === 'both' && sw > 0 && strokeCh.visible && strokeCh.source !== 'none') {
        const sh = strokeCh.source === 'same' ? hex : (roleHex(strokeCh.source.replace('role:', '')) ?? hex);
        stroke = { hex: sh, opacity: alpha * strokeCh.opacity };
      }
    }
    return { ...n, paint: { fill, stroke } };
  });

  const layers = [];
  let cursor = 0;
  for (const l of scene.layers) {
    layers.push({ id: l.id, nodes: painted.slice(cursor, cursor + l.nodes.length) });
    cursor += l.nodes.length;
  }

  const totalArea = perSlotArea.reduce((a, b) => a + b, 0);
  const bgShare = estimateBackgroundShare(areas, frame);
  const bgHex = cfg.transparentBackground ? null : roleHex('background');

  return {
    painted: { w: scene.w, h: scene.h, unit: scene.unit, layers, background: bgHex },
    report: {
      mode, requestedMode: wanted, modeAvailability: modes,
      outlineOnlyApplied: cfg.outlineOnly && outlineCount > 0,
      outlineOnlyAvailable: nodes.some((n) => n.hints.kind !== 'stroke' && n.style.strokeWidth > 0),
      estimated: {
        label: 'Estimated',
        elementShares: Array.from(perSlotArea, (a) => (totalArea > 0 ? a / totalArea : 0)),
        activeHex: active.map((s) => colourAt(palette, s)),
        backgroundShare: bgShare,
      },
    },
  };
}
