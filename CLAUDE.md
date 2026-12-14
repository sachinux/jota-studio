# CLAUDE.md — JOTA Visual Studio

Permanent project requirements. Full plan: `docs/PLAN.md`. Colour system: `docs/COLOUR.md`.

## What this is
Browser-based parametric visual design instrument for JOTA (food and beverage brand). A precise, extensible computational design system for real branding and production work. Not a Canva or Illustrator clone.

Reference for interaction patterns only: https://vndhrupad-tech.github.io/dotform/ (do not copy its WebGL rendering, effects or UI).

## Non-negotiables
- Every graphic is mathematically constructed. Every visual parameter is controllable.
- Output is deterministic: same config and seed give a byte-identical SVG.
- Resolution-independent. Exported SVG contains editable vector geometry only (no raster, no `<image>`).
- No generative AI, no AI or external APIs, no backend, no auth, no cloud, no paid libraries.
- No raster textures, simulated materials, photorealism or organic vector generation.
- Works standalone after deployment (static, GitHub Pages).
- Visual perfection over feature count. If an engine cannot meet the quality gate, **defer it**. Do not ship an inferior version.
- Never mark a feature complete just because it renders. It must pass its acceptance criteria in `docs/PLAN.md` section 9.

## Excluded styles (never implement, even if easy)
Organic blobs, botanical patterns, leaves and petals, branching geometry (incl. fractal trees), organic silhouettes, photorealism, liquid chrome, glass refraction, metallic textures, holographic effects, grain and noise, paper texture, risograph, woodcut, realistic engraving, distressed graphics, photographic halftones, reaction-diffusion, fluid simulation, marbling, mesh gradients, glitch, 3D particles, material and lighting simulation.

## Tech
- HTML5, CSS3, vanilla JS (ES modules), native SVG. Canvas API **only** for raster export.
- localStorage or IndexedDB for saved configs and assets.
- No React, no WebGL, no frameworks, no bundler. Vendored libraries only (opentype.js, MIT), pinned and committed in `vendor/`.
- Tests: Node built-in `node:test`, zero dependencies. DOM-dependent checks in `tests/browser.html`.
- Local dev: `python3 -m http.server` (ES modules do not load from `file://`).

## Architecture rules
- Pipeline: `params → validate → engine.generate → Scene IR → serialize → SVG string`. Preview and export use the same string.
- Layers: brand config, engine registry, geometry generators, validation, SVG rendering, UI, state and history, presets, export.
- `src/engines/`, `src/core/`, `src/colour/` (except its browser-only files) and `src/renderer/serialize.js` must not reference `document`, `window` or `localStorage`.
- Each engine is an independent module registered in `src/engines/index.js`. Adding one must not require edits elsewhere.
- Shared maths lives in `src/core/geom/`. No duplicated geometry calculations.
- Brand assets and rules (`assets/brand.json`, logos, fonts) are separate from the rendering engine.
- Positions come from `index × pitch`, never cumulative addition.
- Randomness: seeded sfc32 via `core/rng.js` only. `Math.random()` and `Date.now()` are banned in `core/` and `engines/`.
- Every engine implements `estimate()` (node count) and respects the complexity cap.
- Round numbers only in the serializer, through one `fmt()` (3 decimals).

## Brand
- Kinetic Lime `#C8F16A`, Deep Forest `#182416`, Soft Lilac `#9B83E8`. All palettes live only in `src/config/` (`jota-palettes.json`, `universal-palettes.json`), never in engines.
- Sora: headlines and display. Outfit: body and supporting.
- The JOTA wordmark is imported by the user, stored verbatim, and **never recreated, distorted, stretched or modified**. It lives in its own layer. Only position and uniform scale are allowed. No typography treatment or global transform touches it.

## Colour system (independent of all engines; full spec in `docs/COLOUR.md`)
- Engines emit paint hints (`id`, `key`, `seq`, `group`, `role`, `kind`), never colours, and never import `src/colour/`. `generate()` receives no palette. Lattices anchor at the artboard centre so keys survive resizing.
- Colour changes (palette, mode, role, distribution, proportions, adjustments, Remix) never regenerate or alter geometry. A test compares geometry hashes.
- Three modes (JOTA Brand, Universal, Custom) share one engine. Mode = palette source + constraints + remix policy. Each mode keeps its own config. Switching changes only `colour.active`.
- Brand lock levels: Strict (approved colours only, default), Derived (plus tints, shades, tones), Off.
- Master colours (Deep Forest `#182416`, Kinetic Lime `#C8F16A`, Soft Lilac `#9B83E8`) are referenced, never copied, locked and deep-frozen. A test pins the hex values. Shipped palette files are immutable at runtime. User changes are an IndexedDB overlay. Approved brand colours are never overwritten.
- Colour maths in OKLCH with CSS Color 4 gamut mapping. Each colour keeps an authoritative source (hex, oklch or hsl). Conversions are never chained. Output is 8-bit sRGB hex.
- Distribution = sort key plus area-weighted slicing. Randomness is per-key hashing (`hash(seed, algorithmVersion, key)`), not sequential draws. Assignment uses **estimated** areas only. Measured coverage is display-only.
- Proportions are integer tenths totalling 1000. Always label **Target**, **Estimated**, **Measured at N px**. Never claim exact.
- Outline-only keeps existing strokes and never changes stroke width. Modes that cannot be meaningful are disabled with a reason, never approximated.
- Canvas is for export, extraction and measurement only. Thumbnails use `<img src=blob:>`.
- SVG colours are `#rrggbb` plus `fill-opacity` and `stroke-opacity`. No `oklch()` or `color()`. Gradients only if approved (D1).
- No CMYK conversion and no CMYK or press-accuracy claims. Print saturation warnings are heuristics and labelled so.
- Uploaded SVG: parse with `DOMParser`, never insert into the live DOM, strip scripts and external references. No network during extraction.
- WCAG 2.x contrast warns and never blocks. Pattern artwork is decorative by default.

## Units and artboards
- Artboard unit: px (digital) or mm (print). Constants in `core/units.js` only: 25.4 mm/in, 96 px/in, 72 pt/in.
- Print SVG: `width`/`height` in mm with a matching mm viewBox.
- Resizing the artboard must never stretch the artwork. Grids keep square cells and derive rows from the aspect ratio.
- Bleed extends the exported viewBox. Safe margin is a guide only.

## Parameters and UI
- All parameters come from engine schemas. The UI is generated from them.
- Every number has a slider **and** an editable numeric input. Sliders are never the only input.
- Per-parameter lock and reset. Segmented controls, toggles, dropdowns and colour selectors as specified in the brief.
- Remix works within each parameter's `remix` range and never alters locked parameters.
- No onboarding, tooltips or instructional copy in the UI.
- Desktop-first, professional workspace. Interface polish never outranks output quality.

## Export
- SVG is primary: presentation attributes only, stable IDs, logical groups, no `<style>`, filters, masks, blend modes, `<image>` or `<text>` (text is outlined).
- Expanded export resolves `<use>` and transforms. Clip paths are retained. Never claim boolean clipping.
- PNG: 1x, 2x, 4x, custom, or DPI from physical size. Transparent supported. Write `pHYs`. Enforce size caps.
- JSON includes `schemaVersion`. Import validates, migrates and reports.
- PDF is deferred. Never claim RGB browser output is CMYK or press-ready.

## Quality gate (before any engine is called complete)
Mathematical correctness, smooth geometry, no unintended intersections, no gaps in repeats, correct proportions, stable at extreme values, seed determinism, correct across aspect ratios, accurate physical dimensions, valid SVG, imports into Inkscape (and Figma and Illustrator, verified by the user), performs with complex compositions.

## Code style
- No apostrophes inside single-quoted JS strings. Use template literals or `’`.
- Do not claim to have verified Illustrator or Figma import. Only the user can.
- Ask before adding any dependency.
