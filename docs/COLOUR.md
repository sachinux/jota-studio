> **Revision 2 (2026-12-14): palette-first.** Supersedes the three-mode model (JOTA Brand, Universal, Custom) and the brand lock levels described below.
> There is one palette library (60 palettes in 9 collections, 10 category tags) in `src/config/jota-palettes.json` and `universal-palettes.json`, merged by one registry.
> State is flat: `paletteId`, optional edited `colours`, roles, distribution, seed, channels. Switching palette replaces only the palette and what derives from it (roles, painting slots, proportions).
> Master colours stay referenced, protected and uneditable. Palettes 51 to 60 are drafted extras awaiting review. Documents saved in the old format migrate on load (schema 2).
> Sections below that describe modes, per-mode configs or brand lock levels are historical.

# JOTA Visual Studio — Colour Management System Plan v0.3

**Status:** plan only. Supersedes section 11 of `PLAN.md` v0.2.
**Input caveat:** the brief was cut off in section 20 at "Colour locking…". Everything after that point (remaining acceptance criteria) is missing. This plan applies the criteria it contains. Please resend the remainder.

---

## 1. Conflicts and resolutions

| # | Conflict | Resolution |
|---|---|---|
| C1 | Brief §15 asks for native SVG gradients. My earlier plan and `CLAUDE.md` said no gradients. Section 8 "Progressive" says "gradual progression across graphical elements" | **v1 uses flat per-element fills only** (progressive = stepped colours per element). Native linear and radial gradients are a Tier 3 option. **Decision D1** |
| C2 | Proportions are a share of *visible artwork including background*, but geometry is fixed, so background share is decided by geometry | Two scopes. **Elements** (default): proportions split the shape area only. **Artboard**: background share is geometry-determined and shown as read-only. The solver keeps the ratio among foreground targets and **reports the gap**. See §10 |
| C3 | Brand palettes live in a config file, yet users can approve, edit and remove them. A static GitHub Pages file is read-only at runtime | Shipped file is immutable at runtime. User actions are stored as an **overlay** in IndexedDB. "Export brand config" downloads an updated `jota-palettes.json` you commit. Master colours cannot be overlaid |
| C4 | "Preserve colour assignments across artboard sizes" vs global proportion solving | Hash-based and key-based modes are resize-stable. **Proportion-balanced modes are global and can shift when the element count changes.** Documented, not hidden |
| C5 | Measured coverage comes from rasterisation, which differs slightly by browser | **Assignment uses analytic (estimated) areas only**, so output stays deterministic. Measured values are display-only and never feed assignment or presets |
| C6 | "Outline only: retain supported strokes" and "never change stroke thickness" contradict my earlier global `outlineWidth` | Dropped. Outline-only keeps the engine's own strokes. It is **disabled** for fill-only engines unless the engine declares its own outline width |
| C7 | `brand-strict` (my v0.2 toggle) vs brand lock in this brief | Replaced by three lock levels: **Strict** (approved colours only), **Derived** (plus tints, shades, tones of approved colours), **Off** |
| C8 | Original brief: Canvas only for raster export. This brief adds extraction and analysis | Canvas is used for export, extraction and measurement only. Variation thumbnails use `<img src=blob:>` of the SVG, not canvas |
| C9 | Folder naming | Adopt your `src/colour/` and `src/config/`. Renamed from my `src/color/`. Tests stay in top-level `tests/colour/` (node:test) |
| C10 | "Base / Primary / Accent" (proportions) vs "Background / Primary foreground / Accent" (roles) | Base = Background, Primary = Primary foreground, Accent = Accent, with remappable bindings in the UI |

---

## 2. Architecture

### Principle
A **mode** is a triple: palette source + constraint set + remix policy. Brand, Universal and Custom share one engine. The geometry engine never sees colour.

```
engine.generate ─► Scene (geometry + hints)      cached by geometry hash
                         │
 colour state ─► roles ─► distribution ─► proportions ─► adjustments ─► gamut map ─► hex
                         └──────────────────────────────────────────────────────────┘
                                              colour.paint(scene, colourState) ─► PaintedScene ─► serialize
```

### Engine-to-colour contract (colour-agnostic hints)

| Hint | Meaning |
|---|---|
| `id` | Stable, deterministic id, e.g. `grid:r-3c5` |
| `key` | Stable logical key used for hashing. Lattices anchor at the **artboard centre**, so adding rows keeps existing keys |
| `seq` | Natural order index |
| `group?` | Cluster id (row, ring, glyph, tile) |
| `role?` | `element` (default), `secondary`, `accent`, `outline`, `shadow`, `typography`, `extra:n` |
| `kind` | `fill`, `stroke`, `both` |

The colour engine derives centroid, bounding box, estimated area and fold coordinates from geometry itself. Each engine declares `colour: { roles, groups, strokeOnly, outlineCapable }`.

### Modules (your list, mapped to files)

| # | Module | File | Pure, Node-testable |
|---|---|---|---|
| 1 | Colour-space conversions | `colour-spaces.js` | Yes |
| 2 | Colour validation | `colour-validation.js` | Yes |
| 3 | Gamut mapping | `gamut-mapping.js` | Yes |
| 4 | Palette registry | `palette-registry.js` | Yes |
| 5, 6 | Brand and universal config | `src/config/*.json` | Data |
| 7 | Roles | `colour-roles.js` | Yes |
| 8 | Distribution | `distribution.js` | Yes |
| 9 | Proportions | `proportions.js` | Yes |
| 10 | Harmony | `harmony.js` | Yes |
| 11 | Seeded randomisation | `seeded-random.js` | Yes |
| 12 | Extraction | `extraction.js` | Core yes, decode browser |
| 13 | Contrast | `contrast.js` | Yes |
| 14 | Presets | `presets.js` | Storage layer browser |
| 15 | Import and export | `import-export.js` | Parsers yes |
| 16 | Interface and state | `colour-state.js`, `colour-picker.js`, `colour-panel.js` | State yes, UI browser |
| + | Remix | `remix.js` | Yes |
| + | Coverage | `coverage.js` (estimate), `coverage-measure.js` (browser) | Split |
| + | Adjustments | `adjustments.js` | Yes |

### State shape

```
colour = {
  active: 'brand' | 'universal' | 'custom',
  modes: { brand: ModeConfig, universal: ModeConfig, custom: ModeConfig },   // each mode remembers its own config
  ui:    { previewPaletteId, decorative: true }
}
ModeConfig = {
  paletteId, adjustments: [...], activeColours: [slotRef ≤ 16], slotLocks: [...],
  roles: { background, foreground, secondary, accent, stroke, outline, shadow, typography },
  channels: { fill: { visible, opacity, source }, stroke: { visible, opacity, source } },
  distribution: { mode, params }, proportions: { scope, targets: [tenths], locks: [...] },
  seed, constraints, brandLock: 'strict'|'derived'|'off'  (brand mode only), transparentBackground
}
```

### Mode switching
- Switching changes only `colour.active`. Each mode's `ModeConfig` is preserved. Geometry and unrelated parameters are untouched.
- A persistent mode badge is always visible. **Restore JOTA master palette** is one click: it sets `brand.paletteId = signature` and resets brand roles to defaults. It never writes to any palette.
- Brand data is read-only. User edits create copies or overlay records.

---

## 3. JOTA palette library

### Config model (`src/config/jota-palettes.json`)

```
{ schemaVersion, masters: { deepForest, kineticLime, softLilac },      // locked, single source of truth
  shared:  { warmWhite, carbon },                                       // reused neutrals
  palettes: [ { id, name, brief, status, locked, colours: [ { ref | {name, hex}, role?, print? } ],
                defaultProportions? } ] }
status: 'master' | 'proposed' | 'approved'
```

- The three master colours are **referenced, never copied**, in every palette that uses them (Kinetic Lime appears in 4 secondary palettes, Deep Forest in 3, Soft Lilac in 1). A test asserts no palette holds a literal copy of a master hex.
- **Signature** is `status: master`, `locked: true` as a whole palette. Editing duplicates it to Custom.
- Palettes 02–10 ship as `status: proposed`. They can be approved, duplicated, edited or removed through the overlay (C3). Removing a shipped palette writes a restorable tombstone.
- **Proposed palettes are usable in Brand mode**, badged "proposed". Exports record the palette `status`. **Decision D5**.
- Optional `print` metadata per colour (CMYK, Pantone) is brand-supplied reference only.

### Overlay (IndexedDB)
`{ approved: [ids], edits: { id: palette }, removed: [ids] }`. Overlay application skips locked palettes and master refs, enforced in code and tested.

### Analysis of your ten palettes (computed during planning)

| # | Palette | Lowest WCAG pair | Min ΔE_OK | Note |
|---|---|---|---|---|
| 01 | Signature | Lime / Warm White 1.15:1 | 0.168 | Lime and Warm White differ almost only in chroma |
| 02 | Earth & Roots | Harvest Gold / Sandstone 1.35:1 | 0.108 | |
| 03 | Kinetic | Electric Lime / Warm White 1.03:1 | 0.153 | Near-identical luminance |
| 04 | Botanical | Pistachio / Cream 1.17:1 | **0.090** | Smallest swatch separation of all ten |
| 05 | Contemporary | Lime / Lavender Mist 1.02:1 | 0.197 | Near-identical luminance |
| 06 | Warm & Nourishing | Terracotta / Caramel 1.66:1 | 0.135 | |
| 07 | Refresh | Lime / Ice White 1.18:1, Mint / Lime 1.19:1 | 0.127 | |
| 08 | Bold Contrast | Lime / Ivory 1.21:1 | 0.174 | |
| 09 | Heritage Print | Oxblood / Deep Forest 1.63:1, Mustard / Parchment 1.66:1 | 0.181 | Two dark colours close in luminance |
| 10 | Monochromatic | Stone / Warm White 1.82:1 | 0.186 | |

**Reading:** every swatch pair is perceptually distinct (ΔE_OK ≥ 0.09, where about 0.02 is a just-noticeable difference), so none of the palettes breaks. But **Lime sits at near-white luminance** in palettes 01, 03, 05, 07 and 08. Lime against a pale neutral survives on chroma alone and **disappears in greyscale, single-ink print and photocopy**. That affects the black-only and limited-colour print modes. The palette validator will report a luminance-separation figure per palette, as information and not as a rejection.

---

## 4. Universal palette library

- File: `src/config/universal-palettes.json`. **18 categories × at least 3 palettes = at least 54 palettes.** Each has `id`, `name`, `category`, `colours: [{ name?, hex }]`. Favourite status is user state, stored in user storage, not in the file.
- Colour names are plain descriptors. None are invented where a good name does not exist.
- **Curation is partly taste.** I will draft the palettes and enforce objective checks in a test. **You review them in a generated gallery sheet before they ship. Decision D6.**

| Category | Objective check (test) |
|---|---|
| Primary, secondary | Hue spacing within tolerance of the named set |
| Monochromatic | Hue spread ≤ 8° |
| Achromatic, black and white | C ≤ 0.01 |
| Neutral | C ≤ 0.04 |
| Pastel | L ≥ 0.80, C ≤ 0.12 |
| Earth, warm, cool | Hue ranges per category |
| Muted | C ≤ 0.08 |
| Vibrant, jewel | C ≥ 0.15 (jewel: L ≤ 0.55) |
| Retro, contemporary | Reviewed by you (no objective test) |
| High contrast | L range ≥ 0.60 |
| Dark, light | Mean L ≤ 0.35 or ≥ 0.80 |
| All | 3 to 8 colours, unique hex, min pairwise ΔE_OK ≥ 0.04, valid sRGB |

- Search (name, category, hex) and category filter.
- **Preview before apply:** hover or focus on a palette strip paints a temporary colour state over the current artwork. It is not recorded in history, and `Esc` or blur reverts it. Geometry is cached, so previewing is cheap.

---

## 5. Universal colour picker

A single non-modal popover opened from any swatch.

| Area | Spec |
|---|---|
| Visual | Saturation and brightness area, hue slider, opacity slider, current and previous preview, native `<input type=color>` fallback, `EyeDropper` where supported |
| Inputs, synchronised | HEX (3, 6 and 8 digit), RGB, RGBA, HSL, HSLA, OKLCH. Invalid input is rejected inline and the last valid value is retained |
| Extras | Copy, paste, recent (last 24), favourites, transparent, reset to previous, add to palette, replace selected palette colour |
| Brand lock Strict | The popover shows approved palette colours only, plus an explicit "unlock brand restrictions" action |

**Precision (no cumulative drift):** each colour keeps its **authoritative source** (`hex`, `oklch` or `hsl` as the user entered it). Every other representation is derived from that source in one step. Conversions are never chained. A hex source gives an exact hex output. Test: **exhaustive hex → OKLCH → hex round trip over all 16,777,216 colours**, which runs in Node in seconds.

**Browser caveats:** `EyeDropper` is Chromium-only and needs a secure context (GitHub Pages and localhost qualify). It is hidden elsewhere. `navigator.clipboard.readText()` needs permission and is limited in some browsers, so paste also works by pressing Ctrl or Cmd+V in the field.

---

## 6. Custom palette builder and import / export

| Capability | Spec |
|---|---|
| Size | 1 to 16 colours |
| Edit | Add, remove, reorder (drag and keyboard controls), duplicate, rename, category, notes, per-colour lock |
| Generate | Tints, shades, tones, intermediate colours (OKLCH interpolation) |
| Utilities | Reverse, remove duplicates (ΔE_OK < 0.005), sort by hue, lightness, chroma |
| Storage | IndexedDB, local only |
| Custom constraints | `{ hue: [a,b], L: [a,b], C: [a,b], maxColours, minContrastToBackground, limitToPalette }`. Enforced on edit and remix. Brand mode is the same mechanism with `limitToPalette` |

### Import formats

| Format | Rules |
|---|---|
| HEX list | One per line, or comma / space separated. `#` optional. 3, 6 or 8 digits. Max 16, extras reported |
| JSON | `{ schemaVersion, name, category, notes, colours: [{ name?, hex }] }` |
| GPL (GIMP palette) | Header `GIMP Palette`, optional `Name:` and `Columns:`, then `R G B name` rows with integers 0 to 255 |

Validation: file size cap (256 KB), line cap, strict parsing, and a per-line error report. Nothing is evaluated or executed. Export writes the same three formats. Alpha is dropped in GPL and reported.

---

## 7. Global colour roles

| Role | Used by |
|---|---|
| Background | Artboard fill (or transparent) |
| Primary foreground | Default element colour |
| Secondary foreground | Nodes with `role: secondary` |
| Accent | Nodes with `role: accent`, accent-driven mode |
| Fill, Stroke | Channels, each with visibility and opacity |
| Outline | Nodes with `role: outline`, outline-only mode |
| Shadow | Typography offset shadows and similar |
| Typography | Text nodes |
| Additional | `extra:n` |

Rules:
- Any active palette colour can bind to any role the current engine supports. Unsupported roles are hidden, not greyed out with explanations.
- Fill and stroke are separate channels. Stroke defaults to "same as fill".
- Role changes touch **only** paint attributes. Dimensions, parameters, layout and stroke width are untouched. A geometry-hash test enforces this.
- **Global colour replacement** swaps one colour for another across all roles and slots, skipping locked colours.

---

## 8. Distribution engine

### Unified model
Every mode is one of two things: a **sort key plus area-weighted slicing**, or a **sequence or statistical rule**. This keeps behaviour identical across all engines.

**Slicing:** compute a key `k ∈ [0,1]` per node, apply `repeat` as `frac(k·r)` (or ping-pong), sort stably, then walk the cumulative **estimated area** and cut at the proportion boundaries.

**Transition position and sharpness:** position offsets the cut points. Sharpness 1 gives hard boundaries. Below 1, nodes inside a band around each cut choose between neighbours by `hash(seed, key)` against a linear ramp, so the soft edge is deterministic.

| Mode | Rule | Needs |
|---|---|---|
| Monochromatic | One base colour. Per-node tint, shade, tone offsets from `hash(seed, key)` within a range | none |
| Duotone / Tritone | 2 or 3 colours, area-balanced | none |
| Alternating | `slot = seq mod k`, repeat count adjustable | `seq` |
| Equal | Weighted with equal targets | none |
| Weighted | Seeded order, largest-area-first, each node takes the slot with the largest remaining deficit | none |
| Accent-driven | Dominant colour plus accent on `accentFrequency` of the **area**, chosen by seeded hash | none |
| Progressive | Slicing key from the chosen axis, colour interpolated in OKLCH between stops and quantised to N steps | none |
| Linear | Key = projection on an axis at `angle`, `scale` | none |
| Radial | Key = distance from `centre` | none |
| Angular | Key = angle around `centre` | none |
| Symmetrical | Key computed on the **folded coordinate** (distance to the axis), so mirrored nodes receive the same key and the same colour | none |
| Grouped | Colour per `group` (cluster size adjustable) | **`group` hints, at least 2 groups** |
| Edge to centre / Centre to edge | Key = normalised distance to the artboard boundary or centre | none |
| Inverted | Option A: swap background and foreground roles. Option B: reverse the sequence | none |
| Outline only | Fill removed, existing strokes kept | **stroke-bearing nodes** |
| Controlled random | `hash(seed, key)` weighted pick. Stateless, so resize-stable | none |

### Availability
A mode that cannot be meaningful is **disabled with a short reason label** (for example "no groups", "no strokes"), never silently approximated. Availability is computed from the Scene hints and the engine's `colour` declaration.

### Parameters
Direction angle, centre, scale, sequence, reversal, repeat count, transition position, transition sharpness, group size, accent frequency, seed. Each is shown only for modes that use it.

### Determinism
- Seed → `sfc32` seeded from `hash(seed, algorithmVersion, 'colour', stream)`.
- Randomness is **per-key hashing**, not sequential draws, so a node's colour does not depend on how many nodes came before it.
- Only estimated areas feed assignment (C5).

---

## 9. Colour roles by mode: palette access

| | Brand | Universal | Custom |
|---|---|---|---|
| Palettes | Master, approved, proposed | Universal library | User palettes, imports |
| Colour entry | Strict: palette colours only. Derived: plus tints, shades, tones. Off: any | Any sRGB | Per constraint set |
| Master colours | Protected | Not special | Copies only |
| Remix | Within lock level | Free | Within constraints |

---

## 10. Colour proportions

### Model
- Targets are **integers in tenths of a percent**, totalling exactly 1000. No floating-point sum errors.
- Up to 16 colours. Per-colour lock.
- **Default JOTA:** 60 / 30 / 10 (Base, Primary, Accent).
- Presets: 50/50, 70/30, 80/20, 90/10, 60/30/10, 70/20/10, 50/30/20, Equal, Custom. Presets whose count differs from the active colour count are hidden. Equal and Custom always show.

### Editing algorithm
When colour *i* changes to *v*:
1. Clamp *v* to `[0, 1000 − Σ locked others]`.
2. The remainder is shared among unlocked others **in proportion to their current values** (equally if all are zero).
3. Round with the largest-remainder method so the total is exactly 1000.

If only one colour is unlocked it cannot be edited and shows the remainder. If locks leave no valid space, the input is refused with an inline reason. Sliders and numeric inputs are both provided. Reset restores the preset.

### Scope (C2)

| Scope | Behaviour |
|---|---|
| **Elements** (default) | Targets split the shape area only. Background is outside the proportions |
| **Artboard** | Background counts. Its share is `1 − foreground coverage`, fixed by geometry and read-only. Foreground targets keep their **ratio** and are scaled into the remaining area. The UI shows the gap, for example "Target 60/30/10, achievable 45/41/14" |

### Three bars, always labelled

| Bar | Source | Label |
|---|---|---|
| Target | What you set | **Target** |
| Estimated | Analytic area per node | **Estimated** |
| Measured | Raster probe | **Measured at N px, ± x%** |

Achievable accuracy is limited by the largest element. With few large shapes, the estimate shows the granularity gap rather than hiding it.

---

## 11. Coverage measurement

| | Estimated | Measured |
|---|---|---|
| Method | Analytic: circle πr², rectangle w·h, polygon shoelace, closed paths via flattened Béziers, strokes as length × width. Crop clip by exact polygon clipping (Sutherland–Hodgman). Background = artboard area − Σ clipped areas, clamped at 0 | Browser raster probe |
| Accounts for | Shape sizes, strokes, background (assuming no overlap), crop | Overlap, **occlusion**, clipping, strokes, background |
| Does not account for | Overlap, occlusion, transparency, cap and join area | Sub-pixel detail |
| Speed | Instant, pure maths | Asynchronous, debounced |

### Measured methods (two, shown only when relevant)
1. **Identity probe (always).** Each node is painted with a unique flat ID colour at full opacity, `crispEdges`, in z-order, clipped as exported. The pixel count per ID gives the visible area per node and per colour slot. Resolution is at most 2048 px on the long side (default 1024). No antialiasing means no blended pixels.
2. **Appearance probe (only when any element or channel has opacity < 1).** Render real colours and opacity, then classify each pixel to the nearest palette colour in OKLab. Pixels farther than ΔE_OK 0.03 from every palette colour go in a **Blended / unclassified** bucket, reported as such.

The error bound is shown as about half a pixel along every boundary, as a percentage of artboard area. **Measured results are never called exact**, and they are never stored in presets or used for assignment.

---

## 12. Adjustment engine

| Adjustment | Definition (OKLCH, then gamut mapped) |
|---|---|
| Hue shift | `h + Δ` |
| Saturation / chroma up or down | `C × k` (saturation as `C/L`-relative scale, documented) |
| Lightness, lighten, darken | `L + Δ`, clamped |
| Brightness | Linear-light scale |
| Opacity | Alpha |
| Tint | Mix toward white at constant hue |
| Shade | Mix toward black at constant hue |
| Tone | Mix toward grey at constant hue |
| Grayscale | `C = 0`, `L` preserved |
| Invert | **Lightness inversion** `L → 1 − L` at constant hue and chroma (not an RGB complement). RGB complement is an option |
| Temperature bias | Creative warm-to-cool shift: hue rotated toward a warm anchor or cool anchor, weighted by chroma, with a small chroma boost for near-neutrals. **Not** a lighting simulation |
| Contrast between selected colours | Push lightness of the selected colours apart or together about their midpoint |
| Replace, reverse | Slot operations |

- **Non-destructive:** adjustments are an ordered stack applied to the **source palette** to produce the working palette. The original is always retained and one click clears the stack.
- **Locked colours are skipped.** In Brand Strict, adjustments are disabled. In Derived, results are tagged as derived. In Off, anything is allowed.
- Every adjustment has a slider **and** a numeric input.

---

## 13. Harmony generator

Based on one or more base colours, in OKLCH, each result gamut mapped. **Wheel selection:** OKLCH (default) or HSL. RYB is not offered, because it has no standard definition.

| Harmony | Hues (base `h`, spacing `s`) |
|---|---|
| Monochromatic | `h`, varying `L` and `C` |
| Analogous | `h + k·s`, k symmetric |
| Complementary | `h`, `h + 180` |
| Split-complementary | `h`, `h + 180 ± s` |
| Triadic | `h`, `h + 120`, `h + 240` |
| Tetradic | `h`, `h + s`, `h + 180`, `h + 180 + s` (default `s = 60`) |
| Square | `h + 90k` |
| Achromatic | `C = 0`, stepped `L` |
| Neutral with accent | Neutrals at `C ≤ 0.02` and base hue, plus one accent at base chroma × intensity |

Controls: base colour, count, hue spacing, type, lightness range, chroma range, contrast preference (minimum `ΔL` between neighbours), include neutrals, accent intensity.

Coherence gate: every colour valid sRGB, minimum pairwise ΔE_OK ≥ 0.04, and lightness spread honoured. Results are editable. **They never overwrite an approved palette** and always land in Custom or Universal working copies.

---

## 14. Colour Remix

### Hard guarantees
Colour Remix writes **only** to `colour.*`. A test asserts the geometry hash, artboard, typography and every engine parameter are bit-identical before and after any remix.

### Seeds
Variation *k* uses `hash(baseSeed, algorithmVersion, 'remix', k)`. Regenerate advances the gallery seed deterministically. Identical seed, geometry configuration, colour configuration and algorithm version give identical output.

### Modes and brand behaviour

| Remix | Universal / Custom | Brand Strict | Brand Derived |
|---|---|---|---|
| Palette | New harmony-based or perturbed palette | Switch to another approved palette | Same, plus derived tints |
| Colour sequence | Seeded permutation (locked positions fixed) | Same | Same |
| Distribution | Pick from available modes and parameters | Same | Same |
| Proportions | Seeded vectors within bounds, total 1000 | Same | Same |
| Foreground / background | Pick pair, optional contrast gate | Pick from palette | Same |
| Accent colours | Pick from palette or harmony | From palette | Same |
| Monochromatic alternatives | Base plus tints, shades, tones | **Disabled** | Enabled |
| Light, dark, muted, vibrant, high-contrast, warm, cool | OKLCH transform of the palette | **Selection-based:** choose which approved colours and roles best match the metric | Selection plus derived |
| Harmony-based | Seeded harmony | Disabled | Enabled |

### Locks
Individual colours, whole palette, background, foreground, proportions, distribution mode, hue range, lightness range, chroma range, harmony, number of active colours. Range locks clamp generated values into the range held by the current palette.

### Variation gallery
- 1, 4, 8 or 12 variations. Geometry is generated **once**. Each variation is painted and serialised, then displayed as `<img src=blob:>`, which keeps the DOM light even with large scenes.
- Variations closer than ΔE_OK 0.03 to each other or to the original are resampled deterministically (bounded attempts).
- Side-by-side compare for 2 to 4 pinned variations. Apply, save (as a colour preset), favourite, regenerate, and return to the original (a snapshot taken when the gallery opened).

---

## 15. Colour extraction (local, deterministic)

### Inputs and safety

| Input | Handling |
|---|---|
| PNG, JPG | Decode with `createImageBitmap` (EXIF orientation respected). File cap 25 MB, pixel cap 24 MP |
| SVG | Parse with `DOMParser` as `image/svg+xml`, **never inserted into the live DOM**. Strip `script`, `foreignObject`, `on*` attributes, external `href` (anything but `#fragment`), `<image>`, `@import`, `javascript:`. Size cap 5 MB. Raster sampling renders a sanitised copy through `<img src=blob:>`, where scripts do not run and external resources are not fetched |

### Methods

| Method | Used for |
|---|---|
| **Declared** (SVG only) | Reads `fill`, `stroke`, inline style, simple `<style>` rules (tag, class, id selectors), `rgb()`, `hsl()`, named, 3/6/8-digit hex, and gradient `<stop>` colours. `currentColor` and `inherit` resolve through ancestors. Unresolved values are counted and reported. Reports usage count, labelled **Declared** |
| **Sampled** (PNG, JPG, SVG raster) | Area-average downscale to at most 256 px in JS (exact integer math, not `drawImage` scaling). 5-bit-per-channel histogram. Median cut in OKLab. Deterministic tie-breaks. Optional fixed 8-iteration k-means refinement from the median-cut centroids. Merge by ΔE_OK. Coverage is pixel share, labelled **Sampled coverage (estimated)** |

### Controls
Colour count 2 to 16, minimum perceptual separation, dominant-colour weighting (exponent on cluster weight), lightness, chroma and saturation filters, exclude transparent, exclude near-white (`L > 0.97`), exclude near-black (`L < 0.10`), merge similar, sort by prominence.

### Results
Swatch, HEX, coverage, editable selection. Save as a Custom palette or apply directly.

**Determinism limit:** the same file in the same browser gives identical results. JPEG and ICC decoding differ slightly across browsers, so cross-browser identity is not guaranteed. Embedded profiles are handled as the browser decodes them, usually converted to sRGB.

---

## 16. Contrast and accessibility

| Check | Spec |
|---|---|
| Ratio | WCAG 2.x relative-luminance contrast. Alpha is flattened over the background before measuring |
| Thresholds | Normal text AA 4.5:1, AAA 7:1. Large text (at least 24 px, or 18.66 px bold) AA 3:1, AAA 4.5:1. Non-text graphics and UI components 3:1 |
| Also shown | Lightness difference in OKLab (`ΔL`) |
| Pair comparison | Any two colours, plus a grid of the active palette |
| Suggestions | Palette colours that meet the threshold, ranked by ΔE_OK. In Derived or Off, the minimal `L` adjustment at constant hue, gamut mapped |
| Not claimed | Passing contrast does not guarantee accessibility. WCAG 2.x is known to be imprecise for some dark colours. APCA is not included |

**Contextual warnings**
- **Typography and wordmark** are always checked against their background.
- **Pattern elements** are not checked unless the artwork is marked **informational**. A `decorative` flag (**default on**) suppresses pattern warnings. The explicit contrast panel stays available regardless.
- Warnings never block.

---

## 17. Digital and print

### Digital
- Canonical output is sRGB, 8-bit hex. Opacity is exported as `fill-opacity` and `stroke-opacity`.
- Transparency is preserved. Colour assignments persist across artboard sizes for key-based modes (C4).

### Print

| Capability | Spec |
|---|---|
| Limited-colour presets | 1, 2 and 3 colour, monochromatic, black-only, white-only, custom limited. Implemented as constraint presets that restrict the active colours to the chosen inks plus substrate |
| Black-only | All foreground becomes `#000000`. **Decision D8** (vs the palette's darkest colour, for example Carbon `#171717`) |
| Warnings | Highly saturated colours, very light or low-contrast combinations, transparent artwork for physical substrates, combinations needing physical proofing |

**Saturation warning is a heuristic**, not a gamut test. Without an ICC profile there is no way to know the real CMYK gamut. It flags OKLCH chroma above a configurable threshold (default 0.20) and says so.

**Never done:** no RGB-to-CMYK conversion, no CMYK accuracy claim, no claim that RGB reproduces identically across displays, printers, inks or substrates. Colour separation, spot colours and prepress are external work.

### SVG
Editable fills and strokes, valid `#rrggbb` syntax, preserved opacity, no raster effects. Gradients depend on **D1**.

---

## 18. Colour presets

```json
{
  "schemaVersion": 1, "algorithmVersion": 1,
  "id": "cp_01", "name": "Signature 60/30/10", "favourite": false,
  "mode": "brand", "paletteId": "signature", "brandLock": "strict",
  "colours": ["#182416", "#C8F16A", "#9B83E8"],
  "roles": { "background": 0, "foreground": 1, "accent": 2 },
  "distribution": { "mode": "weighted", "params": {} },
  "proportions": { "scope": "elements", "targets": [600, 300, 100], "locks": [] },
  "slotLocks": [0], "lockedParameters": ["proportions"], "seed": 1337
}
```

- Operations: save, rename, duplicate, edit, delete, favourite, import, export (JSON), restore.
- A preset applies to any generator. Roles or modes the engine does not support are skipped, and the result lists what was skipped.
- Stored in IndexedDB. Import validates and migrates.

---

## 19. Interface

**Primary panel (in this order):** mode selector with active-mode badge, palette selector with strips, active swatches, background and foreground, fill and stroke, distribution mode, proportions with live bar, locks, Colour Remix, save preset.

**Advanced panel (progressive disclosure, collapsed by default):** picker, adjustments, harmony, extraction, contrast, palette management, import and export.

| Rule | Spec |
|---|---|
| Palettes | Horizontal swatch strips with name and values. Status badges: **protected** (lock), **approved**, **proposed**, **experimental** (Universal, Custom) |
| Feedback | Immediate repaint. Numeric input beside every slider |
| Keyboard | Full operation without a pointer, including reorder. Visible focus |
| Locks | Icon plus state, never colour alone |
| Reset | Contextual, per control and per section |
| History | Colour edits are undoable. Palette previews are not |
| Not allowed | Modal dialogs, decorative animation, onboarding or help copy |

---

## 20. Acceptance criteria

*Section 20 of the brief was truncated. These cover the visible text plus the requirements elsewhere in the brief.*

| Area | Passes when |
|---|---|
| Colour spaces | Exhaustive hex → OKLCH → hex round trip is identical for all 16,777,216 colours. sRGB red gives OKLab (0.6280, 0.2249, 0.1258) to 1e-3. HSL and RGB conversions match reference values |
| Drift | 1000 chained conversions from an authoritative source change the output by 0 LSB |
| Gamut mapping | Out-of-gamut input always returns valid sRGB. The result is within ΔE_OK 0.02 of the chroma-reduced colour at the original hue, so the hue shift is bounded by asin(0.02 / C): under 6° for C ≥ 0.2, larger at low chroma. (The earlier "< 2°" target is unreachable with the CSS Color 4 method.) |
| Export colour | SVG `#rrggbb` equals the selected sRGB colour byte for byte. Opacity exact to 3 decimals |
| Geometry independence | Palette switching, role changes, mode switching, adjustments and Remix leave the geometry hash identical and do not call the generator |
| Mode switching | Each mode keeps its own configuration. Round trip Brand → Universal → Brand restores it exactly. Unrelated parameters and styles are unchanged |
| Master palette | Three master hexes pinned by a test. Never written by overlay or UI. One-click restore works from any state |
| Brand lock | Strict never yields a colour outside approved palettes, across 10,000 seeded remixes. Derived yields only tints, shades, tones of approved colours |
| Proportions | Targets always total 1000. Locked values never move. Impossible edits are refused. 16-colour edits keep the total exact |
| Distribution | All listed modes are reproducible per seed. Unavailable modes are disabled with a reason. Symmetric mode gives mirrored nodes identical colours. Key-based modes keep colours of unchanged keys when the artboard grows |
| Coverage | Estimated within (largest node area ÷ total) of target. Measured is labelled with resolution and error. The three bars are visually distinct |
| Reproducibility | Same seed, geometry, colour configuration and algorithm version give identical colour assignment. Saved presets restore exactly |
| Harmony | All outputs valid sRGB, min ΔE_OK ≥ 0.04, hue relations match the formulas to 1e-6 before gamut mapping |
| Extraction | Fixed test images give fixed palettes. SVG sanitiser strips every listed vector in a fixture suite. No network requests during extraction |
| Contrast | Ratios match published values (black on white 21:1, `#777777` on white about 4.48:1). Thresholds match WCAG text categories. Decorative flag suppresses pattern warnings only |
| Import and export | HEX, JSON and GPL round trip. Malformed files produce a readable report and change nothing |
| Palettes | All JOTA and universal palettes pass schema and objective checks. No literal master hex outside refs |
| UI | Every control keyboard operable. No modal. Every slider has a numeric input. Lock states distinguishable without colour |

---

## 21. Risks

| # | Risk | Mitigation |
|---|---|---|
| 1 | OKLCH interpolation between Lime (h 123.9°) and Lilac (h 293.0°), 169° apart, sweeps through about 208°, a cyan-teal not in the brand | Brand Strict restricts to palette stops. Derived tags results. Hue-path option |
| 2 | Lime sits at near-white luminance in 5 palettes, so it vanishes in greyscale and single-ink print | Luminance-separation report per palette. Print-mode warning |
| 3 | Scope: 16 modules, 3 modes, 10 + at least 54 palettes, picker, harmony, gallery, extraction | Tiers in §22. Quality gate per tier |
| 4 | Universal palette quality is partly taste | Objective tests plus your review sheet before shipping |
| 5 | Proportions unreachable with fixed geometry | Scope model, achievable-share display, gap reporting |
| 6 | Measured coverage differs by browser | Display-only. Assignment uses estimated area |
| 7 | `EyeDropper`, clipboard read and some picker features are browser-limited | Feature detection, graceful hide, text-field paste |
| 8 | Untrusted SVG and image input | Sanitiser plus fixtures. No live-DOM insertion. No network |
| 9 | Overlay model adds a second source of truth for brand palettes | One loader merges file plus overlay. Export-to-file path. Master refs excluded from overlay |
| 10 | Resize stability only holds for key-based modes | Documented in UI as "global" vs "stable" mode tags |
| 11 | 12-variation gallery on heavy scenes | `<img>` thumbnails, lazy batches, bounded resample attempts |
| 12 | WCAG 2.x limitations | Stated in the panel. Warn only |
| 13 | Print heuristics mistaken for gamut testing | Labelled as indicative. No CMYK values computed |
| 14 | Extraction differs slightly across browsers | Same-browser determinism stated |

---

## 22. Tiers and schedule

| Tier | Contents | My effort estimate |
|---|---|---|
| **0 — Foundation** | `colour-spaces`, `gamut-mapping`, `colour-validation`, `seeded-random`, palette registry, `jota-palettes.json`, roles, `colour.paint()`, paint hints in the Scene, geometry-independence test, master protection test | about 1.5 days |
| **1 — Core use** | Mode switching with per-mode memory and restore, palette selector with hover preview, monochrome / duo / tri / alternating / equal / weighted / accent / controlled random / inverted / outline, picker with all numeric inputs, basic contrast, colour presets, SVG colour export | about 2.5 days |
| **2 — Control** | Spatial modes, proportions UI with locks and estimated coverage, universal library (after your review), custom builder, import and export, adjustments, harmony | about 3 days |
| **3 — Breadth** | Colour Remix with gallery, extraction, measured coverage, print warnings and limited-colour presets, eyedropper and clipboard extras, gradients if D1 approves | about 3 days |

**Honest read (my estimate):** the colour system alone is roughly **8 to 10 working days** at the quality bar in your brief. With the seven engines, the whole product is about **3 to 4 weeks**, not three days.

**Recommended order:** build Tier 0 on Day 1 with the first engines, because paint hints are painful to retrofit. Ship Tier 1 inside the original three-day window. Treat Tiers 2 and 3 as follow-on phases, each gated by its own acceptance table.

---

## 23. Decisions needed

| # | Question | My default |
|---|---|---|
| D1 | Native SVG gradients: include a "continuous gradient" option for linear and radial progressive modes? | **No in v1.** Flat fills only. Tier 3 if approved |
| D2 | Is Warm White also protected, or only the three named master colours? | Signature palette locked as a whole, masters by ref. Warm White protected inside Signature, free in copies |
| D3 | Proposed palettes usable in Brand mode before approval? | Yes, badged "proposed" |
| D4 | Default brand lock level | Strict |
| D5 | Should exports record palette status (master, approved, proposed)? | Yes, in SVG metadata and JSON |
| D6 | OK for me to draft the universal palettes and send you a review sheet before they ship? | Yes |
| D7 | Overlay model plus "export brand config" instead of editing the shipped file at runtime? | Yes |
| D8 | Black-only print: pure `#000000` or the palette's darkest colour? | `#000000` |
| D9 | Default scope for proportions: Elements or Artboard? | Elements |
| D10 | Contextual contrast: pattern warnings off unless marked informational? | Yes (decorative default on) |
| D11 | Please resend the cut-off end of section 20 | Needed |
