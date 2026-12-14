// SVG path data (the `d` attribute) to absolute commands: M L C A Z. Quadratic, smooth and shorthand
// commands are converted exactly (a quadratic is an exact cubic). Arcs are kept as arcs.
// Returns { cmds, error }. Never throws on bad input.

const TOKEN = /([MmLlHhVvCcSsQqTtAaZz])|([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)/g;
const ARGS = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
const MAX_CMDS = 200000;

export function parsePathData(d) {
  if (typeof d !== 'string') return { cmds: [], error: 'No path data' };
  const toks = [];
  for (const m of d.matchAll(TOKEN)) toks.push(m[1] ?? Number(m[2]));
  const cmds = [];
  let i = 0, x = 0, y = 0, sx = 0, sy = 0, cmd = null, lastC = null, lastQ = null;
  const num = () => (typeof toks[i] === 'number' ? toks[i++] : NaN);
  // A and arc flags may be glued together ("a1 1 0 00.5.5"): the tokenizer would read "00.5" as one number.
  // Real files from design tools separate them, so a malformed flag is reported rather than guessed.
  const flag = () => { const v = num(); return v === 0 || v === 1 ? v : NaN; };

  while (i < toks.length) {
    if (cmds.length > MAX_CMDS) return { cmds: [], error: 'Path is too complex' };
    if (typeof toks[i] === 'string') cmd = toks[i++];
    else if (cmd === null) return { cmds: [], error: 'Path data must start with a command' };
    else if (cmd === 'M') cmd = 'L'; else if (cmd === 'm') cmd = 'l';
    const up = cmd.toUpperCase(), rel = cmd !== up;
    if (up === 'Z') { cmds.push(['Z']); x = sx; y = sy; lastC = lastQ = null; continue; }
    const a = [];
    for (let k = 0; k < ARGS[up]; k++) a.push(up === 'A' && (k === 3 || k === 4) ? flag() : num());
    if (a.some((v) => !Number.isFinite(v))) return { cmds: [], error: 'Malformed path data' };
    const ox = rel ? x : 0, oy = rel ? y : 0;
    switch (up) {
      case 'M': x = a[0] + ox; y = a[1] + oy; sx = x; sy = y; cmds.push(['M', x, y]); lastC = lastQ = null; break;
      case 'L': x = a[0] + ox; y = a[1] + oy; cmds.push(['L', x, y]); lastC = lastQ = null; break;
      case 'H': x = a[0] + (rel ? x : 0); cmds.push(['L', x, y]); lastC = lastQ = null; break;
      case 'V': y = a[0] + (rel ? y : 0); cmds.push(['L', x, y]); lastC = lastQ = null; break;
      case 'C': { const c = [a[0] + ox, a[1] + oy, a[2] + ox, a[3] + oy, a[4] + ox, a[5] + oy]; cmds.push(['C', ...c]); lastC = [c[2], c[3]]; lastQ = null; x = c[4]; y = c[5]; break; }
      case 'S': {
        const c1 = lastC ? [2 * x - lastC[0], 2 * y - lastC[1]] : [x, y];
        const c = [c1[0], c1[1], a[0] + ox, a[1] + oy, a[2] + ox, a[3] + oy];
        cmds.push(['C', ...c]); lastC = [c[2], c[3]]; lastQ = null; x = c[4]; y = c[5]; break;
      }
      case 'Q': { const q = [a[0] + ox, a[1] + oy], e = [a[2] + ox, a[3] + oy]; cmds.push(quad(x, y, q, e)); lastQ = q; lastC = null; x = e[0]; y = e[1]; break; }
      case 'T': {
        const q = lastQ ? [2 * x - lastQ[0], 2 * y - lastQ[1]] : [x, y], e = [a[0] + ox, a[1] + oy];
        cmds.push(quad(x, y, q, e)); lastQ = q; lastC = null; x = e[0]; y = e[1]; break;
      }
      case 'A': { x = a[5] + ox; y = a[6] + oy; cmds.push(['A', Math.abs(a[0]), Math.abs(a[1]), a[2], a[3], a[4], x, y]); lastC = lastQ = null; break; }
      default: return { cmds: [], error: `Unknown command ${cmd}` };
    }
  }
  if (cmds.length && cmds[0][0] !== 'M') return { cmds: [], error: 'Path data must start with a moveto' };
  return { cmds, error: null };
}

const quad = (x0, y0, q, e) => ['C', x0 + (2 / 3) * (q[0] - x0), y0 + (2 / 3) * (q[1] - y0), e[0] + (2 / 3) * (q[0] - e[0]), e[1] + (2 / 3) * (q[1] - e[1]), e[0], e[1]];

/** Commands to a path data string (round to 4 decimals). */
export function cmdsToData(cmds) {
  const f = (v) => String(Math.round(v * 1e4) / 1e4);
  return cmds.map((c) => c[0] + (c.length > 1 ? c.slice(1).map(f).join(' ') : '')).join('');
}
