// Shared test helpers (not a test file).
import { readFileSync } from 'node:fs';
import { buildRegistry } from '../src/colour/palette-registry.js';
import { createColourState } from '../src/colour/colour-state.js';

const cfgDir = new URL('../src/config/', import.meta.url);
export const paletteConfig = () => JSON.parse(readFileSync(new URL('jota-palettes.json', cfgDir), 'utf8'));
export const defaults = () => JSON.parse(readFileSync(new URL('colour-defaults.json', cfgDir), 'utf8'));
export const universalConfig = () => JSON.parse(readFileSync(new URL('universal-palettes.json', cfgDir), 'utf8'));
export const registry = () => buildRegistry(paletteConfig(), { universal: universalConfig() });
export const colourState = () => createColourState(registry(), defaults());

export const FRAMES = {
  square: { w: 1080, h: 1080, unit: 'px' },
  portrait: { w: 1080, h: 1350, unit: 'px' },
  story: { w: 1080, h: 1920, unit: 'px' },
  landscape: { w: 1920, h: 1080, unit: 'px' },
  banner: { w: 1920, h: 192, unit: 'px' },
  a4: { w: 210, h: 297, unit: 'mm' },
  a0: { w: 841, h: 1189, unit: 'mm' },
};

/** Minimal well-formedness check for our serializer's output. Returns an array of problems. */
export function checkSvg(svg) {
  const problems = [];
  const tag = /<(\/?)([A-Za-z][\w:-]*)((?:\s+[\w:-]+="[^"<]*")*)\s*(\/?)>/g;
  const stack = [];
  let last = 0, m;
  while ((m = tag.exec(svg))) {
    const gap = svg.slice(last, m.index);
    if (/[<>]/.test(gap)) problems.push(`stray angle bracket near ${m.index}`);
    last = tag.lastIndex;
    const [, close, name, , self] = m;
    if (close) {
      if (stack.pop() !== name) problems.push(`mismatched </${name}>`);
    } else if (!self) stack.push(name);
  }
  if (/[<>]/.test(svg.slice(last))) problems.push('trailing garbage');
  if (stack.length) problems.push(`unclosed: ${stack.join(',')}`);
  if (/NaN|undefined|Infinity|\bnull\b/.test(svg)) problems.push('non-finite or undefined value');
  for (const bad of ['<style', '<image', '<text', '<filter', '<mask', '<use', 'class=', 'oklch(', 'color(']) {
    if (svg.includes(bad)) problems.push(`forbidden: ${bad}`);
  }
  if (/\d\.\d{4,}/.test(svg.replace(/matrix\([^)]*\)/g, '').replace(/opacity="[^"]*"/g, ''))) problems.push('number with more than 3 decimals');
  if (!svg.startsWith('<svg') || !svg.trimEnd().endsWith('</svg>')) problems.push('not a single svg root');
  return problems;
}

export function pointInNode(n, x, y) {
  switch (n.type) {
    case 'rect': return x >= n.x && x <= n.x + n.w && y >= n.y && y <= n.y + n.h;
    case 'circle': return Math.hypot(x - n.cx, y - n.cy) <= n.r;
    case 'polygon': {
      let inside = false;
      const p = n.points;
      for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
        if ((p[i][1] > y) !== (p[j][1] > y) && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) inside = !inside;
      }
      return inside;
    }
    case 'path': {
      let inside = false;
      for (const sp of n.sub) {
        if (!sp.closed) continue;
        const q = sp.pts;
        for (let i = 0, j = q.length - 1; i < q.length; j = i++) {
          if ((q[i][1] > y) !== (q[j][1] > y) && x < ((q[j][0] - q[i][0]) * (y - q[i][1])) / (q[j][1] - q[i][1]) + q[i][0]) inside = !inside;
        }
      }
      return inside;
    }
    default: return false;
  }
}

/** Deterministic low-discrepancy points (golden ratio), never exactly on lattice lines. */
export function samplePoints(frame, n, margin = 0) {
  const g = 0.6180339887498949, g2 = 0.7548776662466927;
  return Array.from({ length: n }, (_, i) => [
    margin + ((0.37 + (i + 1) * g2) % 1) * (frame.w - 2 * margin) + 1e-7 * i,
    margin + ((0.21 + (i + 1) * g) % 1) * (frame.h - 2 * margin) + 1.3e-7 * i,
  ]);
}

export function sceneNodes(scene) {
  return scene.layers.flatMap((l) => l.nodes);
}

export function allFinite(node) {
  const bad = [];
  const walk = (v, path) => {
    if (typeof v === 'number' && !Number.isFinite(v)) bad.push(path);
    else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`);
  };
  walk(node, node.hints?.id ?? '?');
  return bad;
}

const _cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const _hit = (s, t) => _cross(s[0], s[1], t[0]) * _cross(s[0], s[1], t[1]) < 0 && _cross(t[0], t[1], s[0]) * _cross(t[0], t[1], s[1]) < 0;

/** Proper self-crossings of a closed polyline, using a uniform grid so it stays near O(n). */
export function countSelfCrossings(pts, cell = 12) {
  const segs = pts.slice(0, -1).map((p, i) => [p, pts[i + 1]]);
  const grid = new Map();
  segs.forEach((sg, i) => {
    const x0 = Math.floor(Math.min(sg[0][0], sg[1][0]) / cell), x1 = Math.floor(Math.max(sg[0][0], sg[1][0]) / cell);
    const y0 = Math.floor(Math.min(sg[0][1], sg[1][1]) / cell), y1 = Math.floor(Math.max(sg[0][1], sg[1][1]) / cell);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
      const k = `${x},${y}`;
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push(i);
    }
  });
  const seen = new Set();
  let n = 0;
  for (const list of grid.values()) {
    for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) {
      const i = list[a], j = list[b];
      if (j - i < 2 || (i === 0 && j === segs.length - 1)) continue;
      const key = i * 1e7 + j;
      if (seen.has(key)) continue;
      seen.add(key);
      if (_hit(segs[i], segs[j])) n++;
    }
  }
  return n;
}
