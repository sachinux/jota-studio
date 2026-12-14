// PathBuilder: records structured path commands (rounded only at serialisation) plus a flattened
// polyline per subpath, used for area, centroid and bounding-box estimates.

const TAU = Math.PI * 2;
const CUBIC_STEPS = 24;
const ARC_STEP = (2 * Math.PI) / 180; // 2 degrees

export class PathBuilder {
  constructor() {
    this.cmds = [];
    this.sub = []; // flattened subpaths: { pts: [[x,y],...], closed }
    this.cur = null;
    this.start = null;
  }

  moveTo(x, y) {
    this.cmds.push(['M', x, y]);
    this.sub.push({ pts: [[x, y]], closed: false });
    this.cur = [x, y];
    this.start = [x, y];
    return this;
  }

  lineTo(x, y) {
    if (!this.cur) return this.moveTo(x, y);
    this.cmds.push(['L', x, y]);
    this._last().pts.push([x, y]);
    this.cur = [x, y];
    return this;
  }

  cubicTo(x1, y1, x2, y2, x, y) {
    const [x0, y0] = this.cur;
    this.cmds.push(['C', x1, y1, x2, y2, x, y]);
    const pts = this._last().pts;
    for (let i = 1; i <= CUBIC_STEPS; i++) {
      const t = i / CUBIC_STEPS, u = 1 - t;
      pts.push([
        u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x,
        u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y,
      ]);
    }
    this.cur = [x, y];
    return this;
  }

  /**
   * Exact circular arc around (cx, cy) from angle a0 to a1 (radians, y axis down).
   * Emitted as SVG `A` commands of at most 90 degrees each. Joins the current point with a line
   * if the pen is elsewhere.
   */
  arc(cx, cy, r, a0, a1) {
    const sx = cx + r * Math.cos(a0), sy = cy + r * Math.sin(a0);
    if (!this.cur) this.moveTo(sx, sy);
    else if (Math.hypot(this.cur[0] - sx, this.cur[1] - sy) > 1e-9) this.lineTo(sx, sy);
    const total = a1 - a0;
    if (Math.abs(total) < 1e-12) return this;
    const sweep = total > 0 ? 1 : 0;
    const n = Math.max(1, Math.ceil(Math.abs(total) / (Math.PI / 2) - 1e-9));
    const pts = this._last().pts;
    for (let i = 1; i <= n; i++) {
      const a = a0 + (total * i) / n;
      const x = cx + r * Math.cos(a), y = cy + r * Math.sin(a);
      this.cmds.push(['A', r, r, 0, 0, sweep, x, y]);
      const sub = Math.max(1, Math.ceil(Math.abs(total / n) / ARC_STEP));
      for (let k = 1; k <= sub; k++) {
        const aa = a0 + (total * (i - 1)) / n + ((total / n) * k) / sub;
        pts.push([cx + r * Math.cos(aa), cy + r * Math.sin(aa)]);
      }
      this.cur = [x, y];
    }
    return this;
  }

  close() {
    this.cmds.push(['Z']);
    const s = this._last();
    s.closed = true;
    this.cur = this.start;
    return this;
  }

  _last() {
    return this.sub[this.sub.length - 1];
  }

  get empty() {
    return this.cmds.length === 0;
  }
}

/** Signed shoelace area of one closed polyline. */
export function shoelace(pts) {
  let a = 0;
  for (let i = 0, n = pts.length; i < n; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % n];
    a += x0 * y1 - x1 * y0;
  }
  return a / 2;
}

export function polylineLength(pts, closed = false) {
  let len = 0;
  for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  if (closed && pts.length > 1) len += Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]);
  return len;
}

export const TWO_PI = TAU;
