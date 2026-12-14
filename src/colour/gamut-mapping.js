// sRGB gamut mapping, CSS Color Module 4 method:
// keep lightness and hue, binary-search chroma downward until the colour is inside sRGB or its
// OKLab distance to the clipped colour is below the just-noticeable difference, then clip.

import { linearToOklab, oklabToLinear, oklchToLinear, linearToHex, oklabToOklch } from './colour-spaces.js';

export const JND = 0.02;
export const EPSILON = 0.0001;
const IN_GAMUT_TOL = 1e-6;

export function linearInGamut(r, g, b, tol = IN_GAMUT_TOL) {
  return r >= -tol && r <= 1 + tol && g >= -tol && g <= 1 + tol && b >= -tol && b <= 1 + tol;
}

export function oklchInGamut(L, C, h) {
  const [r, g, b] = oklchToLinear(L, C, h);
  return linearInGamut(r, g, b);
}

function clip01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function deltaEOK(lab1, lab2) {
  return Math.hypot(lab1[0] - lab2[0], lab1[1] - lab2[1], lab1[2] - lab2[2]);
}

/**
 * @returns {{L,C,h, linear:[r,g,b], mapped:boolean}} a colour guaranteed inside sRGB
 */
export function gamutMapOklch(L, C, h) {
  if (L >= 1) return { L: 1, C: 0, h, linear: [1, 1, 1], mapped: true };
  if (L <= 0) return { L: 0, C: 0, h, linear: [0, 0, 0], mapped: true };
  if (C < 0) C = 0;

  const direct = oklchToLinear(L, C, h);
  if (linearInGamut(direct[0], direct[1], direct[2])) {
    return { L, C, h, linear: direct.map(clip01), mapped: false };
  }

  const labOf = (lin) => linearToOklab(lin[0], lin[1], lin[2]);
  const clipOf = (lin) => [clip01(lin[0]), clip01(lin[1]), clip01(lin[2])];

  let clipped = clipOf(direct);
  const e0 = deltaEOK(labOf(clipped), [L, C * Math.cos((h * Math.PI) / 180), C * Math.sin((h * Math.PI) / 180)]);
  if (e0 < JND) return { L, C, h, linear: clipped, mapped: true };

  let min = 0, max = C, minInGamut = true;
  while (max - min > EPSILON) {
    const chroma = (min + max) / 2;
    const lin = oklchToLinear(L, chroma, h);
    if (minInGamut && linearInGamut(lin[0], lin[1], lin[2])) {
      min = chroma;
      continue;
    }
    clipped = clipOf(lin);
    const lab = labOf(clipped);
    const cur = [L, chroma * Math.cos((h * Math.PI) / 180), chroma * Math.sin((h * Math.PI) / 180)];
    const E = deltaEOK(lab, cur);
    if (E < JND) {
      if (JND - E < EPSILON) return { L, C: chroma, h, linear: clipped, mapped: true };
      minInGamut = false;
      min = chroma;
    } else {
      max = chroma;
    }
  }
  const [, Cf, hf] = oklabToOklch(...labOf(clipped));
  return { L, C: Cf, h: Cf < 1e-6 ? h : hf, linear: clipped, mapped: true };
}

/** OKLCH -> in-gamut sRGB hex. */
export function oklchToHex(L, C, h) {
  const m = gamutMapOklch(L, C, h);
  return linearToHex(m.linear[0], m.linear[1], m.linear[2]);
}

export { oklabToLinear };
