// Line-field basis shared by the Linear and Curve styles: a rotated frame centred on the artboard and
// the signed line offsets from the centre line (so line keys survive resizing).
import { DEG } from '../common.js';

export function basis(frame, p) {
  const S = Math.min(frame.w, frame.h);
  const th = (p.direction ?? 0) * DEG, c = Math.cos(th), s = Math.sin(th);
  const cx = frame.w / 2, cy = frame.h / 2;
  const diag = Math.hypot(frame.w, frame.h);
  return { S, th, to: (x, y) => [cx + x * c - y * s, cy + x * s + y * c], diag, cx, cy };
}

export function lineOffsets(p, spacing, extent) {
  const n = p.lineCount > 0 ? p.lineCount : 2 * Math.ceil(extent / spacing) + 1;
  const mid = (n - 1) / 2;
  return Array.from({ length: n }, (_, j) => ({ j: j - mid, o: (j - mid) * spacing }));
}

export const lineCountFor = (p, f, spacing, pad = 0) => {
  const diag = Math.hypot(f.w, f.h);
  return p.lineCount > 0 ? p.lineCount : 2 * Math.ceil((diag * 0.52 + pad) / spacing) + 1;
};

/** The shared line-field parameters most curve styles honour. */
export const LINE_USES = ['lineSpacing', 'lineCount', 'thickness', 'direction'];
