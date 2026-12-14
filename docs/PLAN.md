# JOTA Visual Studio — Development Plan v0.3 (colour system lives in COLOUR.md)

**Status:** plan only. No application code exists. Awaiting review.

---

## 1. Reference analysis — Dotform

**Method:** live inspection of DOM, canvases and global function names in a browser. I did not audit the 92 KB inline script line by line, so internals are inferred.

| Aspect | Observed | Take for JOTA |
|---|---|---|
| Delivery | One HTML file, one 92 KB inline script, no modules | Reject. Use ES modules |
| Rendering | WebGL main canvas (1200×1200) plus 2D canvases for thumbnails | Reject. Output is raster and GPU-bound. JOTA needs native SVG |
| Code shape | Global functions: `set`, `setMany`, `changed`, `commit`, `applyState`, `remixNow`, `saveVersion`, `applyLook`, `pane*`, `ctl*` | Keep the idea of one `set` path and one `commit` path. Drop the globals |
| Layout | Floating right panel with 6 tabbed panes (Shape, Look, Light, Form, Motion, Export). Undo, redo and reset sit in the header | Keep one contextual right panel. Group by task, not by effect |
| Numeric controls | Every number is a text field paired with a slider or ruler | **Adopt.** Matches "sliders never the only input" |
| Segmented control | Grain steps XS to XL | Adopt |
| Dropdown | Render style with a live thumbnail | Adopt. SVG thumbnails are cheap and exact |
| Reset | Per-section reset icon | Adopt. Also add per-parameter reset |
| Palettes | Circular swatch presets with a reshuffle button for "Inks" | Adopt as brand-locked palette sets |
| Remix | Strength slider (4 steps) plus a reshuffle button | **Adopt.** Add parameter locks, which Dotform lacks |
| History | Snapshot-based undo and redo (`commit` / `applyState`) | Adopt. Coalesce drag edits into one entry |
| Versions | `saveVersion`, `renderVersions` | Becomes Saved Configurations |
| Timeline, 6 s loop, scrub | Animation | Reject. JOTA is static |
| Light, Form (3D), Shimmer, Noise, Dither | Material and lighting effects | Reject. All are in the brief's exclusion list |
| Source input | Image or text becomes the dot shape | Reject for v1. Raster-sourced halftones are excluded |

---

## 2. Software architecture

### Pipeline

```
 geometry params ─► validate ─► engine.generate ─► Scene (geometry + paint hints, NO colours)
                                                       │   cached by geometry hash
 colour state (COLOUR.md) ─► colour.paint(scene) ──────┘   colour changes re-run only this step
                                                       ▼
 painted scene (sRGB hex) ─► svg.serialize ─► SVG string
                                                                         ├─► workspace preview
                                                                         ├─► SVG export (same string, optional expanded pass)
                                                                         └─► PNG export (string → Image → Canvas)
```

The preview and the export use **the same serialized string**. That guarantees what you see is what you export.

### Layers

| # | Layer (from brief) | Location | May import |
|---|---|---|---|
| 1 | Brand configuration | `assets/brand.json`, `src/core/brand.js` | nothing |
| 2 | Engine registry | `src/engines/index.js` | engines |
| 3 | Geometry generators | `src/core/geom/*` (lattice, curves, arcs, poisson, matrix) | core only |
| 4 | Parameter validation | `src/core/schema.js` | core only |
| 4b | **Colour engine** (added) | `src/colour/*`, `src/config/*.json` | core only |
| 5 | SVG rendering | `src/renderer/serialize.js` | core only |
| 6 | Interface and interaction | `src/controls/*`, `src/main.js` | state, renderer |
| 7 | State and history | `src/core/state.js`, `history.js` | core only |
| 8 | Preset management | `src/presets/*` | core, state |
| 9 | Export processing | `src/export/*` | renderer, core |

**Hard rule:** `engines/`, `core/`, `colour/` (except its browser-only files, listed in COLOUR.md section 2) and `renderer/serialize.js` never touch `document`, `window` or `localStorage`. A test greps for this. That makes the whole geometry stack runnable and testable in plain Node.

### Engine contract

```js
export default {
  id: 'dots', label: 'Dot System', version: 1,
  styles: [{ id: 'hex-grid', label: 'Hexagonal dot grid', defaults: {...}, params: [...] }],
  params: [...],                       // shared across styles
  estimate(params, frame) { return nodeCount },   // checked against complexity cap BEFORE generate
  validate(params, frame) { return warnings[] },  // cross-field rules
  generate({ params, frame, rng, units }) { return Scene }   // no palette: geometry never depends on colour
}
```

Adding an engine means one new file plus one line in the registry.

### Scene IR (engine output)

```
Scene = { w, h, unit, layers: [ { id, opacity, transform?, clip?, children: [Node] } ] }
Node  = circle | rect | polygon | path | line | group   (each with geometry, strokeWidth, cap, join, paint hints)
Hints = { kind: 'fill'|'stroke'|'both', seq: naturalOrderIndex, group?: id }       // never a colour
```

Engines emit raw floats. Only the serializer rounds, using one `fmt()` at 3 decimals.

### Determinism

- PRNG: sfc32 seeded from a hash of `seed:engineId:streamName`. Each engine uses named streams, so adding a random call in one place cannot shift another.
- `Math.random()` and `Date.now()` are banned in `engines/` and `core/`. A test greps for them.
- Positions come from `index × pitch`, never from cumulative addition. This avoids float drift and seams.
- Golden SVG hashes per engine, style and seed are checked in Node.

### Units and artboard

- Internal artboard unit (au): **px for digital presets, mm for print presets.** A single `units.js` owns the constants: 25.4 mm/in, 96 px/in (CSS), 72 pt/in.
- Print SVG uses `width="210mm" height="297mm" viewBox="0 0 210 297"`. Stroke widths are in mm.
- Bleed extends the exported viewBox outward. Trim size stays the artboard. Safe margin is a guide only.
- **Resize rule (no stretching):** sizes are tied to the short side or to an absolute cell size, never to width and height independently. Changing the aspect ratio reveals more or less composition. Grid engines keep cells square and derive the row count from the aspect ratio.

### Global transform order

`translate(position) → rotate(about artboard centre) → uniform scale` on the engine layer. Crop is a `clipPath` on the artboard (or the bleed box).

### Brand layer

The wordmark lives in its own `<g id="jota-wordmark">`, outside the engine layer. It accepts **position and uniform scale only**. There is no rotation, skew or stroke, and global transforms and typography treatments never reach it. The imported SVG is stored verbatim.

### State and persistence

- One immutable document: `{ schemaVersion, project, artboard, global, engine:{id, style, params}, locks, brandRefs }`.
- History is a snapshot stack. Slider drags coalesce into one entry on release.
- `localStorage`: last session and preset JSON. `IndexedDB`: logo SVG, fonts and imported SVGs (binary).

### Scripts and local running

Native `<script type="module">`. It works on GitHub Pages. It does **not** work from `file://` in Chrome, so local dev needs `python3 -m http.server`.

---

## 3. Folder structure

Your tree, plus these additions (marked `+`):

```
jota-studio/
├── index.html
├── CLAUDE.md
├── styles/studio.css
├── assets/
│   ├── logos/                  (JOTA wordmark SVG goes here)
│   ├── fonts/                  (Sora, Outfit: static TTF, OFL)
│   └── brand.json              (identity, fonts, logo, wordmark rules)
├── vendor/                     + opentype.js (MIT), pinned, committed
├── docs/                       + PLAN.md, QA checklist
├── src/
│   ├── main.js                 + bootstrap
│   ├── engines/ geometric.js curves.js radial.js dots.js mathematical.js repetition.js typography.js index.js(+)
│   ├── core/    rng, units, schema, state, history, matrix, scene, brand   (+ geom/ for shared maths)
│   ├── colour/  + 20 modules, see COLOUR.md section 2
│   ├── config/  + jota-palettes.json, universal-palettes.json, colour-defaults.json
│   ├── renderer/ serialize.js, preview.js
│   ├── controls/ param-panel, slider-input, palette, artboard, workspace (zoom/pan/guides)
│   ├── presets/ store.js, remix.js, builtin/*.json
│   └── export/  svg.js, expand.js, png.js, json.js
└── tests/       node:test unit tests + tests/browser.html
```

---

## 4. Mathematical approach per engine

**Shared geometry kit** (`core/geom`), so no engine duplicates maths:
- `fitCurve(f, df, t0, t1, tol)` builds cubic Béziers by Hermite fitting with analytic tangents. It subdivides until the midpoint error is below `tol`. Engines 02, 05 and 07 use it.
- Exact arcs use SVG `A` commands. Circles use `<circle>`.
- 2D affine matrices cover rotate, scale, reflect and skew.
- Lattice generators cover square, triangular and hexagonal.
- Bridson Poisson-disc sampling uses the seeded RNG.

| Engine | Construction |
|---|---|
| **01 Geometric Grid** | Cell centre = `origin + (i·sx, j·sy) + offset`. Hex lattice uses axial coordinates, `x = s(√3q + √3/2·r)`, `y = 3s/2·r`. Isometric = each hexagon split into 3 rhombi from the same integer lattice, so there are no gaps. Checkerboard = `(i+j) mod 2`. Bauhaus = seeded assignment from a fixed tile set (quarter circle, half circle, square, triangle) with 4 rotations. Symmetry = assign one quadrant, then reflect. |
| **02 Linear and Curve** | Parallel lines are offsets along the normal of a rotated field. Sine is `y = A·sin(2πf·x/L + φ)`, emitted as Hermite Béziers with analytic derivative. Bézier family: linearly interpolating the control points of two rail Béziers gives an exact Bézier family. Chevron = triangle wave. Crosshatch = two rotated line sets. Contours = scaled copies of a closed superellipse (exact, no marching squares). Taper and ribbons = filled polygons from the centreline plus normal offset `±w(t)/2`, with width clamped to the local radius of curvature to prevent self-intersection. Interwoven = analytic crossings with gaps cut into the under-line. |
| **03 Radial** | Rings `r_k = r_in + (r_out − r_in)·(k/n)^γ`. Polygons = vertices at `θ0 + 2πm/n`. Bursts = radial lines. Segments = annular sectors as `M … A … L … A … Z` (exact arcs). Rotational symmetry = base motif repeated every `2π/n`, with optional mirror (dihedral). |
| **04 Dot System** | Square or hex grid (row pitch `s·√3/2`, alternate rows offset `s/2`). Ring matrix: ring `k` holds `round(2πr_k/s)` dots, so spacing is even. Size field `d = lerp(dmin, dmax, ease(g(p)))`, where `g` is a linear, radial or sinusoidal scalar field. `dmax` is clamped to the pitch so dots never overlap. Stipple = Bridson Poisson-disc (min distance guaranteed). Each dot is a `<circle>`. |
| **05 Mathematical** | Archimedean `r = a + bθ`. Fermat `r = ±a√θ`. Lissajous `x = A·sin(at+δ)`, `y = B·sin(bt)`, closed over `t ∈ [0, 2π/gcd]`. Rose `r = cos(kθ)`, `k = p/q`, period `πq` if `pq` is odd, else `2πq`. Spirograph (hypotrochoid) `x = (R−r)cos t + d·cos((R−r)/r·t)`, closed at `t = 2πr/gcd(R,r)`. Guilloché = a family of trochoids with incremental phase and `d`. Moiré = two concentric or line gratings with a small offset, same colour. Fractals limited to **non-branching** sets: Sierpiński, Koch and Hilbert (L-system, depth-capped). Trees are excluded by the brief's "branching geometry" rule. |
| **06 Repetition** | `T_i = T(origin)·R(iΔθ)·S(s0 + iΔs)·T(−origin)·T(i·offset)`. Reflection about an axis at angle `α`: `[[cos2α, sin2α],[sin2α, −cos2α]]`. Modes: linear, grid, radial, mirror, nested (`n^depth` capped), alternating (even/odd transforms). Seamless tiling: the tile period is exact, and geometry crossing a tile edge is duplicated on the opposite edge. Initial lattices: p1, brick offset, half-drop. Imports are sanitised, stored as one `<symbol>` with a viewBox, and scaled uniformly only. |
| **07 Typography** | opentype.js turns glyphs into outlines. Layout = advance + tracking + kerning + line height. Outline = stroke only, with round or miter-limited joins. Repeat / stack / offset shadow = transformed copies. Flat extrusion = sweep quads per outline edge, behind the front face (same-colour overlap, so no boolean union needed). Skew = affine matrix. Circular and path text: arc-length LUT (1000+ samples, binary search), glyph rotated to the tangent, rigid glyphs. Segmented = horizontal bands via `clipPath`. |

**Complexity limits:** each engine implements `estimate()`. A soft warning at 100k nodes and a hard refusal at 400k (values to be tuned in testing).

---

## 5. Shared parameter schema

### Parameter descriptor (drives UI, validation, remix, presets, JSON import)

```js
{ key:'cols', type:'int', label:'Columns', group:'Layout',
  default:12, min:1, max:200, step:1,
  remix:{ min:6, max:32 },          // sane range for Remix, narrower than hard limits
  lockable:true, unit:null, visibleWhen:{ style:['modular','bauhaus'] } }
```

Types: `number`, `int`, `angle`, `length`, `percent`, `bool`, `enum`, `color`, `text`, `seed`.

Validation: coerce, clamp, then fall back to default on NaN. Unknown keys are dropped with a warning. `engine.validate()` covers cross-field rules, such as `dmax ≤ pitch` and `n^depth ≤ cap`.

### Global parameters (every engine)

Artboard `w`, `h`, `unit`, `dpi`, `bleed`, `safe` · `transparent` · `colour` (its own block, section 11) · `posX`, `posY`, `scale`, `rotation`, `opacity` · `crop` · `align` · `seed`.

### Preset / config JSON

```json
{
  "schemaVersion": 1,
  "engine": "dots", "style": "hex-grid",
  "params": { "pitch": 24, "dmin": 2, "dmax": 20, "gradient": "linear", "angle": 35 },
  "global": { "seed": 1337, "transparent": false, "position": [0,0], "scale": 1, "rotation": 0,
              "opacity": 1, "crop": true },
  "colour": { "mode": "brand", "paletteId": "signature", "brandLock": "strict",
              "distribution": { "mode": "weighted" }, "proportions": { "scope": "elements", "targets": [600, 300, 100] },
              "roles": { "background": 0, "foreground": 1, "accent": 2 }, "slotLocks": [0],
              "seed": 1337, "algorithmVersion": 1 },
  "artboard": { "w": 1080, "h": 1350, "unit": "px", "dpi": 96, "bleed": 0, "safe": 40 },
  "locks": ["colour.palette","strokeWidth"],
  "brandRefs": { "logo": "jota-wordmark", "fonts": ["Sora","Outfit"] }
}
```

`migrate(doc)` upgrades older versions on import. Same JSON means the same SVG, byte for byte.

### Remix

For each unlocked parameter, sample inside `remix` range with a new seed. A **strength** value (0–1) lerps between the current value and the sample. Enums choose from `remixOptions`. Locked parameters are never touched. Colour parameters and individual palette slots lock the same way (section 11). The result is pushed to history as one step.

---

## 6. Rendering and export strategy

| Output | Approach |
|---|---|
| **Preview** | Serialized SVG injected into the workspace. Re-rendered via `requestAnimationFrame` coalescing. Zoom and pan are a CSS/viewBox transform on the wrapper, and the artwork is never re-generated. |
| **SVG (primary)** | Presentation attributes only (no `<style>`, classes, filters, masks, blend modes or `currentColor`). Stable IDs. Layers: `artwork`, `wordmark`, optional `guides`. Correct `width`/`height`/`viewBox` in the artboard's unit. Colours are always sRGB hex (`#rrggbb`) with per-object `fill-opacity` / `stroke-opacity`. No `oklch()` or `color()` CSS colours. v1 uses flat fills. Native gradients only if COLOUR.md decision D1 is approved. `<title>` and `<metadata>` carrying the config JSON for round-tripping. No `<image>`. |
| **SVG expanded** | A pass that removes `<use>` and `<symbol>`, bakes transforms into coordinates, and culls shapes fully outside the crop box. **Clip paths are retained** for shapes that straddle the edge. True boolean clipping of arbitrary strokes is not implemented, and I will not fake it. |
| **PNG** | SVG string → `Image` → `Canvas` → `toBlob`. 1x/2x/4x, custom pixels, or DPI × physical size. Transparent background supported. `pHYs` chunk written manually, because canvas does not embed DPI. Text must be outlined first, since SVG-as-image cannot load fonts. Output is capped at 16,384 px per side and about 100 MP, with a clear message. Larger needs the SVG. |
| **JSON** | The config above. Import validates, migrates and reports warnings. |
| **PDF** | **Deferred.** I propose a minimal own writer (paths, fills, strokes, clip, opacity, no fonts since text is outlined) after SVG and PNG pass QA. Acceptance: page size equals the artboard within 0.01 pt. There will be no CMYK or press-ready claims. `window.print()` is not used because it cannot guarantee dimensions. |

---

## 7. Technical risks and limitations

| # | Risk | Impact | Mitigation |
|---|---|---|---|
| 1 | Illustrator and Inkscape interpret px and mm viewBoxes differently (72 vs 96 dpi) | Wrong size on import | mm viewBox for print. Inkscape CLI smoke test if installed. **Illustrator and Figma need manual verification by you.** I cannot test them |
| 2 | Anti-aliasing seams between adjacent filled shapes | Hairline gaps in tessellations | Shared-vertex maths removes real gaps. Viewer seams are cosmetic. Test them. Add optional same-colour hairline overlap |
| 3 | No boolean clipping | Expanded export keeps clipPaths | Stated plainly in the UI. Culling reduces file size |
| 4 | opentype.js and variable fonts or GPOS kerning | Wrong weights or spacing | Bundle **static** TTF instances. Verify kerning on both fonts before Engine 07 is called done |
| 5 | Big PNG and canvas limits | Failed print exports | Caps plus messages. Use SVG for large format. Tiled PNG is a later option |
| 6 | SVG DOM weight (50k+ circles) | Slow preview | Node caps via `estimate()`. No preview level-of-detail, because the preview must equal the export |
| 7 | `Math.sin/cos` last-digit differences across browsers | Byte-differences between browsers | 3-dp rounding. Golden hashes in Node. Cross-browser parity tested with a 1e-6 tolerance, not a hash |
| 8 | Imported SVG is untrusted | Script injection, unsupported features | Sanitise: strip `script`, `on*`, `foreignObject`, external `href`, `<image>`, `<text>`, CSS. Reject with a message |
| 9 | Tapered stroke outlines self-intersect at tight curvature | Visual artefacts | Clamp width to the radius of curvature. Test extremes |
| 10 | `file://` blocks ES modules | App will not open by double-click | GitHub Pages is fine. Local needs a static server |
| 11 | Missing brand inputs (neutrals, wordmark rules, SVG) | Cannot finalise brand layer | Open decisions below |
| 12 | Three-day scope against the quality gate | Shaky engines shipped | See section 8 |
| 13 | Colour system scale and its own risks (14 items) | Overruns the three-day window | See COLOUR.md sections 21 and 22 |

---

## 8. Three-day implementation priorities

**Candid estimate (revised for the colour system):** the colour system alone is about 8 to 10 working days at your quality bar (COLOUR.md section 22). With the seven engines, the whole product is roughly **3 to 4 weeks**. The three-day window can hold the foundation, colour Tiers 0 and 1, and about **3 to 4 engines** passing the gate. The brief allows deferral, so I recommend deferring over shipping shaky work.

**Colour Tier 0 (paint hints and `colour.paint()`) goes in on Day 1 regardless.** Retrofitting it later means rewriting every engine.

### Day 1 — Foundation
1. `core`: rng, units, matrix, scene IR, schema and validation, state and history. Tests first.
2. `renderer/serialize` and preview, with golden-hash test harness.
3. Workspace shell: toolbar, left rail, canvas with zoom, pan, artboard, grid and guides, right panel generated from schema.
4. `brand.json` loader. **Colour Tier 0** (COLOUR.md section 22): colour spaces, gamut mapping, palette registry with `jota-palettes.json`, `colour.paint()`, paint hints, geometry-independence and master-protection tests.
5. **Engine 03 Radial** (simplest, proves the pipeline), then **Engine 01 Grid**, then **Engine 02** core styles (parallel, sine, Bézier, chevron, crosshatch).

*Gate:* 3 engines pass QA, and determinism and unit tests are green.

### Day 2 — Capabilities
1. **Engine 04 Dots** (high value, low risk).
2. **Engine 05** core: Archimedean, Fermat, Lissajous, rose, spirograph, moiré. Guilloché and Sierpiński / Koch / Hilbert if time allows.
3. **Colour Tier 1:** mode switching with per-mode memory, palette selector with preview, basic distribution modes, picker, basic contrast, colour presets. Global controls: position, scale, rotation, opacity, crop, seed.
4. Presets, saved configurations, Remix with locks.
5. **Engine 06** with generated primitives (grid, radial, mirror, alternating).

*Gate:* 5 engines pass QA. Remix is deterministic and lock-respecting.

### Day 3 — Production
1. SVG export, then expanded export, then JSON import and export, then PNG with `pHYs`.
2. Artboard presets, unit conversion, bleed, safe margins, print guides.
3. Local persistence with IndexedDB assets. Colour Tiers 2 and 3 are follow-on phases (COLOUR.md section 22).
4. Validation pass: extreme values, aspect ratios, SVG import into Inkscape.
5. Interface polish, GitHub Pages deploy config.

### Cut line (defer first, in this order)
1. PDF
2. Measured (raster) colour distribution. Keep the estimated one
3. Engine 07 beyond outline, offset shadow, repeat and circular
4. Engine 06 SVG import (keep generated primitives)
5. Engine 05 fractals and guilloché
6. Engine 02 interwoven and ribbons

---

## 9. Acceptance criteria

| Feature | Passes when |
|---|---|
| Determinism | Same JSON gives a byte-identical SVG in Node, 100 repeated runs. No `Math.random`, `Date.now` or DOM access in `core/` or `engines/` |
| Units | A4 = 210 × 297 mm = 793.70 × 1122.52 px. Round-trip px, mm, cm, in is exact to 1e-9. Bleed viewBox is correct |
| Aspect ratios | 1:1, 4:5, 9:16, 16:9, A-series and 10:1 banner: no stretched shapes, no empty edges |
| Validation | NaN, negative, huge and missing values never crash. Each is clamped with a warning |
| Complexity | Extreme values hit the `estimate()` cap with a message, never a frozen tab |
| 01 Grid | No gaps or overlaps in tessellations (vertex coordinates identical between neighbours). Symmetry exact. All 8 styles |
| 02 Curves | Curve error against the analytic function is at most `tol`. No kinks at segment joins (tangent continuity). Tapers do not self-intersect within limits |
| 03 Radial | Arcs close exactly. Segment gaps are angularly even. N-fold symmetry holds to 1e-6 |
| 04 Dots | Every dot is a `<circle>`. No overlap when `dmax ≤ pitch`. Stipple minimum distance holds. Seed-stable |
| 05 Math | Closed curves close. Rose period and spirograph closure follow the formulas. Sampled points match the equation to 1e-6 before Béziers |
| 06 Repetition | Imported asset proportions are unchanged (uniform scale only). Tile edges match. Nested count is capped |
| 07 Typography | Exported SVG contains paths and no `<text>`. Kerning present. Wordmark layer is byte-unchanged by any treatment |
| Global controls | Resizing the artboard never distorts the artwork. Crop on or off is visible in export. Transparent background exports no background rect |
| Remix | Locked parameters are bit-identical after remix. Same seed and same strength give the same result. Values stay inside `remix` ranges |
| Presets | Save, load and delete work. A preset round-trips to an identical SVG. Old schema versions migrate |
| SVG export | Well-formed. No `<image>`, `<text>`, `<style>`, filter or mask. Correct viewBox and size. Opens in Inkscape with correct dimensions. **Opens in Figma and Illustrator (manual check by you)** |
| PNG export | Pixel size equals the request. Transparent alpha is preserved. `pHYs` DPI correct. Oversize requests are refused with a message |
| JSON | Export then import then export is identical. Bad files produce a readable report |
| Workspace | Zoom and pan are smooth. Every number has a text input next to its slider. Lock and reset work per parameter. Undo and redo cover all edits |
| Colour system | Every criterion in `docs/COLOUR.md` section 20 |
| Deploy | Static build works on GitHub Pages with no network calls after load |

---

## 10. CLAUDE.md

Written to `/Users/C5383855/jota-studio/CLAUDE.md`.

---

## 11. Colour management system

Full specification: [COLOUR.md](COLOUR.md). It supersedes the v0.2 section that was here.

What the rest of this plan assumes:
- Engines emit paint hints and never colours. `generate()` receives no palette.
- Colour changes never regenerate geometry.
- Three modes (JOTA Brand, Universal, Custom) share one engine in `src/colour/`. Palettes live in `src/config/`.
- Colour assignment uses analytic areas only, so output stays deterministic.

---

## Open decisions (need your input before Day 1)

| # | Question | My default |
|---|---|---|
| 1 | Which colour pairings are allowed together? | Palettes are supplied in COLOUR.md section 3. Pairings are not restricted |
| 2 | Wordmark rules (clear space, minimum size, approved colourways) and the SVG itself? | Position and uniform scale only. No rotation |
| 3 | PDF export deferred? | Yes |
| 4 | OK to download Sora and Outfit static TTFs (OFL) and opentype.js (MIT) and commit them under `assets/fonts` and `vendor/`? | Yes |
| 5 | Fractals limited to non-branching sets (Sierpiński, Koch, Hilbert)? | Yes |
| 6 | Create the project at `/Users/C5383855/jota-studio/`? | Yes |
| 7 | CMYK or Pantone references for the master colours, shown as reference only? | Optional, only if you supply them |
| 8 | Colour decisions D1 to D11 | See `docs/COLOUR.md` section 23 | |
