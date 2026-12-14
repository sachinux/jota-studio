# JOTA Visual Studio

A browser-based, parametric design instrument for the JOTA food and beverage brand. Every graphic is built from maths, controlled by parameters, and exported as clean SVG.

- **Deterministic.** The same settings and seed give a byte-identical SVG.
- **Resolution-independent.** Exported SVG is editable vector geometry.
- **Standalone.** Static files only: vanilla JS (ES modules), no framework, no bundler, no backend, no external APIs, no runtime dependencies.
- **Not generative AI.** Everything is constructed geometry.

## What is in it

| Area | What it does |
|---|---|
| Engines | 3 engines, 43 styles: Geometric Grid (16), Linear and Curve (13), Radial Geometry (14). Every parameter comes from the engine schema, and the UI is generated from it. |
| Colour | Palette-first. 10 JOTA brand palettes and 50 universal palettes. Colour changes never alter geometry. Brand lock levels: Strict, Derived, Off. Colour maths in OKLCH. |
| Source remix | Upload a PNG, JPG, WebP or SVG and reshape any engine with it. 7 modes: mask, inverse, luminance, colour, displace, symbol (SVG only), overlay. |
| Image blend | Show the uploaded image and blend it with the artwork. 16 blend modes, opacity, above or below the artwork. Opt-in. |
| Artboards | Digital (px) and print (mm) presets or custom sizes, with bleed and a safe-margin guide. |
| Export | SVG, PNG at 1x, 2x and 4x (with physical size written to the file), and a JSON configuration that reopens the design. |

## Run it

ES modules do not load from `file://`, so serve the folder:

```bash
npm run serve        # python3 scripts/dev-server.py 8080
```

Then open http://localhost:8080. Needs Python 3 for the server and nothing else.

## Test

```bash
npm test             # node:test, no dependencies, takes a few minutes
```

## Project layout

| Path | Contents |
|---|---|
| `src/engines/` | Independent engine modules, registered in `index.js` |
| `src/core/` | Maths, geometry, units, seeded randomness, the scene format |
| `src/colour/`, `src/config/` | Colour system and palette files |
| `src/source/` | Source remix: image and SVG sampling, modes, library |
| `src/renderer/` | Pipeline, SVG serializer, image blend |
| `src/export/` | PNG export and file helpers |
| `src/controls/`, `src/ui/` | Inspector panels, toolbar, menus, themes |
| `docs/` | Plan, engines, colour system, source remix, image blend, UI plan |
| `tests/` | Node tests |

Pipeline: `params → validate → engine → scene → colour → serialize → SVG string`. The preview and the export use the same string.

## Rules the project holds to

- Engines, `core/`, `colour/` and the serializer never touch the DOM or storage, and never use `Math.random()` or `Date.now()`.
- Exported SVG uses presentation attributes only: no `<style>`, filters, masks or `<text>`.
- The one exception is the opt-in **image blend**. When it is shown, the SVG gains one group with an embedded `<image>` and `mix-blend-mode`. When it is off, the output is unchanged. Details are in [docs/IMAGE-LAYER.md](docs/IMAGE-LAYER.md).
- Uploaded SVG is parsed and sanitised, never inserted into the page. Nothing is sent over the network.
- No CMYK or press-accuracy claims. Output is 8-bit sRGB.

## Known limits

- Import into Figma, Illustrator and Inkscape is **not verified**. Blend modes in particular may not survive import. The blend settings are saved as `data-*` attributes in the SVG so a plugin could rebuild them.
- PNG blending has been checked in Chromium only.
- PDF export is not built.
- Gradients and opacity in uploaded SVG sources are flattened or ignored.

## Credits and licence

- Icons: [Lucide](https://lucide.dev), vendored in `vendor/lucide/`.
- Fonts: Sora and Outfit, under the SIL Open Font License (see `assets/fonts/`).
- The JOTA name, wordmark and brand colours belong to the brand.
- No licence has been chosen for the code yet.
