// Single owner of unit constants. Nothing else in the codebase defines 25.4, 96 or 72.

export const MM_PER_IN = 25.4;
export const PX_PER_IN = 96; // CSS reference pixel
export const PT_PER_IN = 72;

const MM_PER_UNIT = {
  mm: 1,
  cm: 10,
  in: MM_PER_IN,
  pt: MM_PER_IN / PT_PER_IN,
  px: MM_PER_IN / PX_PER_IN,
};

export const UNITS = Object.keys(MM_PER_UNIT);

export function convert(value, from, to) {
  if (!(from in MM_PER_UNIT) || !(to in MM_PER_UNIT)) throw new Error(`Unknown unit: ${from} -> ${to}`);
  return (value * MM_PER_UNIT[from]) / MM_PER_UNIT[to];
}

/** Pixels for a physical size at a given DPI. */
export function toPixels(value, unit, dpi) {
  return (convert(value, unit, 'in')) * dpi;
}

export const DIGITAL_PRESETS = [
  { id: 'square', label: 'Square 1080 x 1080', w: 1080, h: 1080, unit: 'px' },
  { id: 'portrait', label: 'Portrait 1080 x 1350', w: 1080, h: 1350, unit: 'px' },
  { id: 'story', label: 'Story 1080 x 1920', w: 1080, h: 1920, unit: 'px' },
  { id: 'landscape', label: 'Landscape 1920 x 1080', w: 1920, h: 1080, unit: 'px' },
  { id: 'banner', label: 'Website banner 1920 x 600', w: 1920, h: 600, unit: 'px' },
];

export const PRINT_PRESETS = [
  { id: 'a5', label: 'A5', w: 148, h: 210, unit: 'mm' },
  { id: 'a4', label: 'A4', w: 210, h: 297, unit: 'mm' },
  { id: 'a3', label: 'A3', w: 297, h: 420, unit: 'mm' },
  { id: 'a2', label: 'A2', w: 420, h: 594, unit: 'mm' },
  { id: 'a1', label: 'A1', w: 594, h: 841, unit: 'mm' },
  { id: 'a0', label: 'A0', w: 841, h: 1189, unit: 'mm' },
];

/**
 * The frame engines work in ("au"): px for digital artboards, mm for anything physical.
 * Print SVGs therefore carry a millimetre viewBox.
 */
export function frameFor(artboard) {
  const unit = artboard.unit === 'px' ? 'px' : 'mm';
  return {
    w: convert(artboard.w, artboard.unit, unit),
    h: convert(artboard.h, artboard.unit, unit),
    unit,
  };
}

export function shortSide(frame) {
  return Math.min(frame.w, frame.h);
}

export function longSide(frame) {
  return Math.max(frame.w, frame.h);
}

const PLACES = { px: 0, mm: 1, pt: 1, cm: 2, in: 2 };

/**
 * Artboard size as display text, for example "1080 × 1080 px". Display only: the stored numbers are never
 * rounded. Pixels show whole numbers (two places below 10 px so small sizes stay distinct); physical units
 * show the precision a person can use. Trailing zeros are dropped.
 */
export function formatDimensions({ w, h, unit }) {
  const one = (v) => {
    const places = unit === 'px' && Math.abs(v) < 10 ? 2 : (PLACES[unit] ?? 2);
    return String(Number(v.toFixed(places)));
  };
  return `${one(w)} × ${one(h)} ${unit}`;
}
