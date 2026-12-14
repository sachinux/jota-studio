# Image blend

The uploaded **Source image** can be shown as a picture and blended with the generated artwork by the browser's own blend engine.
There is no second upload: the picture is the file in Source, and its position, scale and rotation are Source placement.
Applies to an image Source (PNG, JPG, WebP). SVG and procedural sources have no blend section.

## Rule exception (deliberate, opt-in)
`CLAUDE.md` says exported SVG has no `<image>` and no blend modes. This feature needs both, so:
- Hidden by default (`visible: false`). With it off, output is byte-identical to before (a test pins it).
- Choosing a blend mode other than Normal also turns Show image on.
- When shown, the SVG gains one group `#image-layer`. All artwork stays editable vector geometry.
- Proposed wording for the Export section of CLAUDE.md (not applied, it is yours to edit):
  "No `<style>`, filters, masks, `<text>`, or blend modes, except the opt-in image blend (`docs/IMAGE-LAYER.md`)."

## Document
`doc.imageLayer = { visible, mode, opacity, order }`. Additive, schema stays 2. Old files load with defaults. The file and placement live in `doc.source`.
Controls: Show image, Blend mode (16), Opacity (slider and number), Stacking (above or below artwork), Reset blend settings.
Reset restores the four settings only. The Source file and placement are untouched.

## SVG
```
<g id="image-layer" data-role="image-layer" data-order data-blend-mode data-figma-blend-mode data-opacity
   style="mix-blend-mode:multiply" opacity="0.8">
  <defs><clipPath id="jota-image-clip">viewBox incl. bleed</clipPath></defs>
  <g clip-path="url(#jota-image-clip)"><image href=... preserveAspectRatio="none" transform="rotate(...)"/></g>
</g>
```
- Root `<svg>` gets `style="isolation:isolate"` when a non-normal mode is used.
- Above: after `#artwork-crop`. Below: after `#background`, before `#artwork-crop` (it blends with the background colour only).
- The picture is the original image, not the remixed one. The remix still shapes the artwork it blends with.
- Export `href` is a data: URL of the original bytes. Preview `href` is a blob: URL of the same bytes. Nothing is re-encoded.
- Figma enum names (`data-figma-blend-mode`) are metadata for a plugin to rebuild the layer. Figma import itself is NOT verified.

## PNG
`src/export/png.js`: the same SVG string, drawn to a canvas, `pHYs` written (dpi = 96 x scale). Caps: 16384 px per side, 120 MP.
Verified in Chromium: Normal, Multiply, Screen, Difference, Darken, Lighten, Exclusion, Hard Light match the blend formulas within 2/255. All 16 modes give distinct output.

## Limits
- Large images make a large SVG (base64 is about 1.33 x the file). JSON embedding is capped at 8 MB.
- Other viewers (Illustrator, Inkscape, Figma) may ignore `mix-blend-mode`. The panel and export notice say so.
