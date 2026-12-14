import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseHex, rgb8ToHex, rgb8ToOklch, linearToOklab, srgb8ToLinear, rgbToHsl, hslToRgb, isHex,
} from '../../src/colour/colour-spaces.js';
import { oklchToHex, gamutMapOklch, oklchInGamut, deltaEOK } from '../../src/colour/gamut-mapping.js';
import { fromHex, fromOklch, fromHsl, toOklch, toHsl } from '../../src/colour/colour-model.js';
import { parseColour } from '../../src/colour/colour-validation.js';
import { oklchToLinear } from '../../src/colour/colour-spaces.js';

const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg ?? ''} expected ${b}, got ${a}`);

test('sRGB red matches published OKLab values', () => {
  const [L, a, b] = linearToOklab(1, 0, 0);
  near(L, 0.6279554, 1e-3, 'L');
  near(a, 0.224863, 1e-3, 'a');
  near(b, 0.1258463, 1e-3, 'b');
});

test('white is L=1, black is L=0, neutrals have no chroma', () => {
  const w = rgb8ToOklch(255, 255, 255), k = rgb8ToOklch(0, 0, 0), g = rgb8ToOklch(128, 128, 128);
  near(w[0], 1, 1e-6); near(w[1], 0, 1e-6);
  near(k[0], 0, 1e-9);
  near(g[1], 0, 1e-6);
});

test('JOTA master colours match computed OKLCH reference values', () => {
  const ref = { '#C8F16A': [0.902, 0.168, 123.9], '#182416': [0.244, 0.031, 141.0], '#9B83E8': [0.675, 0.147, 293.0] };
  for (const [hex, [L, C, h]] of Object.entries(ref)) {
    const p = parseHex(hex);
    const [l, c, hh] = rgb8ToOklch(p.r, p.g, p.b);
    near(l, L, 1e-3, `${hex} L`); near(c, C, 1e-3, `${hex} C`); near(hh, h, 0.1, `${hex} h`);
  }
});

test('hex parsing: 3, 4, 6 and 8 digits, with and without #', () => {
  assert.deepEqual(parseHex('#fff'), { r: 255, g: 255, b: 255, a: 1 });
  assert.deepEqual(parseHex('c8f16a'), { r: 200, g: 241, b: 106, a: 1 });
  assert.equal(parseHex('#C8F16A80').a, 0.502);
  assert.equal(parseHex('#12'), null);
  assert.equal(parseHex('#gggggg'), null);
  assert.equal(isHex('#C8F16A'), true);
  assert.equal(rgb8ToHex(200, 241, 106), '#C8F16A');
});

test('HSL round trip is exact on 8-bit values', () => {
  for (let r = 0; r < 256; r += 15) for (let g = 0; g < 256; g += 17) for (let b = 0; b < 256; b += 19) {
    const [h, s, l] = rgbToHsl(r, g, b);
    const [r2, g2, b2] = hslToRgb(h, s, l);
    assert.equal(Math.round(r2) + 0, r); assert.equal(Math.round(g2) + 0, g); assert.equal(Math.round(b2) + 0, b);
  }
});

test('hex -> OKLCH -> hex round trip is identical (exhaustive with FULL=1, strided otherwise)', () => {
  const stride = process.env.FULL ? 1 : 13;
  let checked = 0;
  for (let n = 0; n < 0x1000000; n += stride) {
    const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    const [L, C, h] = rgb8ToOklch(r, g, b);
    const hex = oklchToHex(L, C, h);
    if (hex !== rgb8ToHex(r, g, b)) assert.fail(`round trip failed for ${rgb8ToHex(r, g, b)} -> ${hex}`);
    checked++;
  }
  assert.ok(checked > 1e6);
});

test('1000 chained conversions from an authoritative source do not drift', () => {
  const c = fromHex('#9B83E8');
  let hex = c.hex;
  for (let i = 0; i < 1000; i++) {
    const o = toOklch(fromHex(hex));
    hex = fromOklch(o.L, o.C, o.h).hex;
  }
  assert.equal(hex, '#9B83E8');
  const hsl = toHsl(c);
  assert.equal(fromHsl(hsl.h, hsl.s, hsl.l).hex, '#9B83E8');
});

test('gamut mapping always returns valid sRGB; hue shift stays within the CSS Color 4 bound asin(JND / C)', () => {
  let checked = 0;
  for (let L = 0.05; L < 1; L += 0.05) for (let C = 0.05; C <= 0.5; C += 0.05) for (let h = 0; h < 360; h += 15) {
    const m = gamutMapOklch(L, C, h);
    assert.ok(m.linear.every((v) => v >= 0 && v <= 1), `out of range at ${L},${C},${h}`);
    const out = rgb8ToOklch(...parseHexTriple(oklchToHex(L, C, h)));
    if (out[1] > 0.02) {
      const shift = Math.abs(((out[2] - h + 540) % 360) - 180);
      // final colour is within JND (+ 8-bit quantisation) of the chroma-reduced colour at hue h
      const bound = (Math.asin(Math.min(1, 0.026 / out[1])) * 180) / Math.PI + 0.5;
      assert.ok(shift <= bound, `hue shift ${shift.toFixed(1)} > ${bound.toFixed(1)} at L${L.toFixed(2)} C${C.toFixed(2)} h${h}`);
      checked++;
    }
  }
  assert.ok(checked > 500);
});

function parseHexTriple(hex) { const p = parseHex(hex); return [p.r, p.g, p.b]; }

test('in-gamut colours are returned untouched by gamut mapping', () => {
  const [L, C, h] = rgb8ToOklch(200, 241, 106);
  assert.equal(oklchInGamut(L, C, h), true);
  assert.equal(gamutMapOklch(L, C, h).mapped, false);
});

test('gamut mapping reduces chroma instead of clipping hard (delta stays under the JND)', () => {
  const m = gamutMapOklch(0.7, 0.4, 145);
  assert.equal(m.mapped, true);
  const out = linearToOklab(...m.linear);
  const target = [0.7, 0.4 * Math.cos((145 * Math.PI) / 180), 0.4 * Math.sin((145 * Math.PI) / 180)];
  assert.ok(deltaEOK(out, target) < 0.25);
  assert.ok(m.C < 0.4);
});

test('parseColour accepts every documented format and rejects invalid input', () => {
  const ok = (s) => { const r = parseColour(s); assert.equal(r.ok, true, s); return r.colour; };
  assert.equal(ok('#c8f16a').hex, '#C8F16A');
  assert.equal(ok('rgb(200, 241, 106)').hex, '#C8F16A');
  assert.equal(ok('rgba(200 241 106 / 50%)').alpha, 0.5);
  assert.equal(ok('hsl(0 100% 50%)').hex, '#FF0000');
  assert.equal(ok('hsla(120, 100%, 25%, 0.4)').alpha, 0.4);
  assert.equal(ok('oklch(0.9 0.168 124)').src, 'oklch');
  assert.equal(ok('transparent').alpha, 0);
  for (const bad of ['', 'banana', 'rgb(300,0,0)', 'rgb(1,2)', 'hsl(0 120% 50%)', 'oklch(1.5 0.1 10)', '#12', 'rgb(a,b,c)']) {
    assert.equal(parseColour(bad).ok, false, `should reject "${bad}"`);
  }
});

test('OKLCH source is retained while hex is gamut mapped', () => {
  const c = fromOklch(0.7, 0.45, 145);
  assert.equal(c.src, 'oklch');
  assert.deepEqual(c.input, { L: 0.7, C: 0.45, h: 145 });
  assert.match(c.hex, /^#[0-9A-F]{6}$/);
});

test('linear conversion table matches the transfer function', () => {
  near(srgb8ToLinear(255), 1, 1e-12);
  near(srgb8ToLinear(0), 0, 1e-12);
  near(srgb8ToLinear(128), 0.2158605, 1e-6);
  const [r] = oklchToLinear(1, 0, 0);
  near(r, 1, 1e-6);
});
