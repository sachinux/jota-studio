# JOTA Visual Studio — UI Architecture Plan

v0.2 · Status: **approved with defaults. Phase 1 done (2026-12-14). Phase 2 next** · Follows `docs/PLAN.md` and `docs/COLOUR.md`

Written for: the project owner, to approve before the UI rebuild starts.

---

## 0. Conflicts and constraints to settle first

| # | Conflict | Recommendation |
|---|---|---|
| U1 | Brief asks for tooltips, Help and a shortcut reference. Project `CLAUDE.md` says "No onboarding, tooltips or instructional copy in the UI." | Tooltips only on icon-only controls and to show shortcuts. No instructional prose, no tours, no empty-state teaching copy beyond a one-line state ("No saved designs"). Update `CLAUDE.md` once you confirm. |
| U2 | Brief suggests Lucide icons. Rule: ask before adding any dependency. | Option A: vendor ~40 Lucide SVGs (ISC licence, pinned in `vendor/`, no runtime code). Option B: draw 40 icons in-house. Recommend A. **Needs your approval.** |
| U3 | Brief assigns Outfit (UI) and Sora (headings). Fonts not yet downloaded or approved. | Approve downloading static TTF/WOFF2 into `assets/fonts/`. Until then the stack falls back to system-ui. |
| U4 | IA lists Dot System, Mathematical, Repetition, Typography, Colour Harmony, Extraction, Contrast, Palette Library, PNG and PDF. None exist. Brief also says "no non-functional controls". | Navigation is generated from a **feature registry**. A feature appears only when its module registers itself. Unbuilt features are hidden, not shown disabled. |
| U5 | Brief asks for Web Workers "where justified". | Not justified now: a full render is 1 to 150 ms. Revisit for PNG export and colour extraction. |
| U6 | Colour Remix and Colour Extraction are in the brief's Remix gallery. Colour Remix does not exist yet (Tier 3 in `COLOUR.md`). | Gallery ships with Geometry Remix first. Colour Remix plugs in later with no UI change. |
| U7 | Suggested theme values fail contrast (section 7). | Use the corrected values in section 7. |

---

## 1. Audit of the current UI

16 buttons, 1 panel generator, 1 canvas module. 768 lines of UI code.

| Feature | Where today | Problem |
|---|---|---|
| Engine and style choice | Left sidebar, text chips | No preview. 20 chips already, will not scale. Cannot search or favourite |
| Parameters | Right panel, accordion per `group` | Group names inconsistent (below). Advanced and common mixed. No per-section reset |
| Colour | Top of right panel | Always expanded, competes with Design controls. Swatches not clickable |
| Colour mode | Segmented control | Fine. Keep |
| Artboard | Bottom of right panel | Hidden under 6 other groups. No aspect lock, orientation or format search |
| Global transform and wordmark | Right panel groups | Two separate groups for related "placement" controls |
| Undo, Redo, Remix, Strength | Header | Remix has no variations or gallery |
| Grid, Guides, Light, Fit, 100%, Full | Header | Canvas controls living in the global header |
| New, Save, Open, Export SVG | Header | All individual buttons. No Save status, no File menu |
| Saved configurations | Left sidebar text list | No thumbnails, rename, duplicate or favourite |
| Brand assets | Left sidebar | Toggle plus two buttons. Fine for now, grows with Typography |
| Status bar | Footer | No zoom, engine, colour mode or validation state |
| Persistence | Document autosave only | No UI preferences (panel state, favourites, recents) |

**Parameter groups differ per engine** (schema, not UI, problem):

| Engine | Group names today |
|---|---|
| Geometric | Composition, Layout, Progression, Shape, Spacing, Style, Transform |
| Curves | Curve, Field, Lines, Stroke, Wave |
| Radial | Layout, Shape, Transform, `blades`, `mirrors` (lowercase) |

Fix: every descriptor gets a standard `section` (Style, Geometry, Appearance, Distribution, Transform, Advanced). A test fails if any descriptor lacks one.

---

## 2. Workspace layout

```
+--------------------------------------------------------------------------------+
| JOTA | Name ▾ saved | File ▾ | ↶ ↷ | ⌘K Search | ⚙ | ? |        [Export ▾]   |
+----+-------------+---------------------------------------+---------------------+
| ◇  | Discovery   |                                       | [Design|Colour|Art] |
| Exp| panel       |            CANVAS                     |                     |
| ▦  | (collapsible|       rulers, guides, zoom            | Contextual          |
| Eng| , thumbnails|                                       | inspector           |
| …  | + search)   |   [floating: fit · 100% · zoom %]     | (resizable)         |
+----+-------------+---------------------------------------+---------------------+
| 1080×1080 px · 100% · Geometric ▸ Modular · JOTA Brand · ✓ Valid · 0 warnings  |
+--------------------------------------------------------------------------------+
```

| Region | Contents | Notes |
|---|---|---|
| Header | Identity, inline project name, save status, File menu (New, Open, Save JSON, Duplicate), undo/redo, command search, settings, help, **Export split button** | Canvas controls leave the header |
| Nav rail (48 px) | Explore, Engines, Colour library, Library, Saved, Favourites | Icon plus label; collapses to icons only |
| Discovery panel (280 px, collapsible) | Content for the selected rail item | Collapse gives the canvas full width |
| Canvas | SVG, rulers, guides, floating zoom cluster, transparent checker | Panels never overlap it |
| Inspector (320 px, resizable 280 to 480) | Tabs **Design / Colour / Artboard** | Persist width |
| Status bar | Size and unit, zoom, engine and style, colour mode, validation, warnings | Warnings clickable to jump to the control |

Responsive: ≥1280 all regions; 960 to 1279 discovery collapses to overlay drawer; 600 to 959 rail becomes a drawer, inspector a right drawer; <600 canvas full width, controls in bottom sheets. Canvas keeps its aspect ratio at every size (a test resizes panels and compares the viewBox).

---

## 3. Feature registry (single source for nav, search, shortcuts)

```js
registerFeature({
  id: 'param.strokeWidth',        // unique, stable
  kind: 'engine|style|parameter|palette|preset|format|export|action|setting',
  label: 'Stroke width',
  keywords: ['thickness', 'line weight'],
  when: (state) => true,          // hidden when not applicable
  reveal: (ui) => {...},          // navigate: open panel, tab, section, focus control
  run: (ui) => {...},             // safe action (optional)
  shortcut: 'Mod+K',
});
```

- Engines, styles, parameters, palettes, formats and exports **register themselves** from their own schemas. Adding an engine adds its search results with no UI edit.
- Command palette = fuzzy search over the registry. Results grouped by `kind`, recents first, highlighted match, Up/Down/Enter/Escape.
- Destructive actions (delete, overwrite) are excluded from the palette.
- Rail items and the shortcut reference are generated from the same registry, so a feature cannot exist in one and not the other.

---

## 4. Information architecture mapping

| Brief section | Location | Component | Status |
|---|---|---|---|
| Explore: featured, all, recent, favourite styles | Rail ▸ Explore | Thumbnail cards, filter chips, search | Build. "Recommended combinations" = curated list in `src/config/` plus usage counts. No AI |
| Visual engines | Rail ▸ Engines | Thumbnail cards grouped by engine, grid/list toggle | 3 engines now; others register when built |
| Style presets | Rail ▸ Library ▸ Presets | Thumbnail cards plus context menu | Build, needs curated presets (none exist) |
| Brand assets | Rail ▸ Library ▸ Brand | Asset cards, wordmark controls | Exists, relocate |
| Colour library | Rail ▸ Colour | Palette cards (strip, category, favourite) | 10 JOTA palettes; Universal library not built |
| Saved designs, recents, favourites | Rail ▸ Library | Thumbnail cards plus context menu | Build |
| Design inspector | Inspector ▸ Design | Accordion sections, parameter control | Migrate |
| Colour inspector | Inspector ▸ Colour | Segmented mode, palette popover, swatches, popover picker, collapsible advanced | Migrate plus new picker |
| Artboard inspector | Inspector ▸ Artboard | Searchable grouped format combobox, W/H, unit, aspect lock, orientation segmented, Print Settings accordion | Migrate plus new |
| Export | Header split button, Export drawer | Split button (SVG default; JSON; PNG when built), drawer for options | SVG and JSON now |
| Global transform, wordmark | Inspector ▸ Design ▸ Transform and Brand section | Parameter controls | Merge |
| Canvas controls | Floating cluster on canvas, View menu | Icon buttons | Move from header |
| Remix | Inspector header (Geometry) and Colour tab (Colour) | Split buttons 1/4/8/12, gallery drawer | Geometry now |

Same-state rule: Explore card, rail item, palette popover, command palette and keyboard shortcut all call the **same action functions**, never their own copies.

---

## 5. Component library

One file per component in `src/ui/components/`, plain ES module, no framework. Convention:

```js
export function Slider(props) -> { el, update(props), destroy() }
```

- `destroy()` aborts an `AbortController` that owns every listener, so removed components leave nothing behind.
- Native elements where possible (`<button>`, `<input>`, `<select>`, `<dialog>`, `popover` attribute where supported).
- States for all: default, hover, active, selected, focus-visible, disabled, error, loading.
- Selected state is never colour alone: check mark, filled indicator or outline weight.
- A living gallery `tests/components.html` renders every component in every state, in both themes. It is the visual QA page.

Components (36): Button (primary, secondary, tertiary), IconButton, SplitButton, Dropdown, Combobox (searchable, grouped), SegmentedControl, Tabs, Accordion, NumericInput, Slider, Stepper, ParameterControl, ColourSwatch, ColourPicker, Checkbox, Radio, Toggle, LockControl, Tooltip, Popover, ContextMenu, SearchField, FilterChips, ThumbnailCard, PaletteCard, Dialog, Drawer, Toast, InlineAlert, EmptyState, Spinner, ScrollPanel, ResizablePanel, Divider, and a shared focus-trap and roving-tabindex helper.

**ParameterControl** (replaces `makeField`): label, slider, editable value, unit, reset, optional lock, optional help. Keyboard: arrows = step, Shift = ×10, Alt = ×0.1, PageUp/Down = ×10, Home/End = min/max, Escape reverts a half-typed value. Scrub: drag the label horizontally. Invalid input shows an inline message and never commits.

---

## 6. Contextual inspector

Schema change (one pass, test-enforced): `group` becomes `section` from a fixed list, plus `advanced: true` for specialist controls.

| Section | Default | Reset | Lock |
|---|---|---|---|
| Style | open | yes | n/a |
| Geometry | open | yes | per parameter |
| Appearance | open | yes | per parameter |
| Distribution | open | yes | per parameter |
| Transform | collapsed | yes | per parameter |
| Advanced (coefficients, sampling, seeds) | collapsed | yes | per parameter |

Only sections that have visible parameters for the active style are rendered. Expansion state is stored in preferences per engine, not in the document.

**Engine memory:** switching style within an engine, or to another engine and back, restores that engine and style's last parameters. Stored in the document (`doc.memory["engine:style"]`) so it is undoable and survives JSON round trip.

---

## 7. Design tokens (contrast validated)

Computed with the project's own WCAG luminance function.

| Pair | Ratio | Result | Action |
|---|---|---|---|
| Light text `#202020` on `#FFFFFF` / `#F5F5F5` / `#E9E9E9` | 16.3 / 14.9 / 13.4 | Pass | Keep |
| Light secondary `#737373` on `#FFFFFF` | 4.74 | Pass | |
| Light secondary `#737373` on `#F5F5F5` | **4.35** | **Fail AA** | Use `#666666` (≈5.3 on `#F5F5F5`, ≈4.7 on `#E9E9E9`) |
| Light secondary `#737373` on `#E9E9E9` | **3.91** | **Fail AA** | Same |
| Light border `#DCDCDC` on white | **1.37** | Fails 3:1 for control boundaries | Keep `#DCDCDC` for dividers only. Control borders `#8A8A8A` (≈3.4) |
| Lime `#C8F16A` as selection on light | **1.29** | **Fail** | Selected = Deep Forest fill or 2 px forest outline plus check. Lime only as a secondary tint |
| Lilac `#9B83E8` focus ring on white / `#E9E9E9` | 3.09 / **2.54** | Partial | Light theme focus ring `#182416`, 2 px with 2 px white offset |
| White on Deep Forest `#182416` | 16.1 | Pass | Primary button |
| Deep Forest on lime | 12.5 | Pass | Lime chips with forest text |
| Dark text `#F5F5F5` on `#212121` / `#171717` / `#2B2B2B` | 14.8 / 16.4 / 13.0 | Pass | Keep |
| Dark secondary `#A3A3A3` on the three | 6.4 / 7.1 / 5.6 | Pass | Keep |
| Dark border `#383838` on `#212121` | **1.37** | Fails 3:1 for control boundaries | Dividers only. Control borders `#737373` (≈3.4) |
| Lime on dark `#212121` / `#2B2B2B` | 12.5 / 11.0 | Pass | Dark theme accent and focus ring |

- **Theme and artwork are independent:** tokens set only `--ui-*` variables. The canvas surround has its own neutral. A test renders the same document under both themes and compares the SVG strings (must be identical).
- Spacing 4/8/12/16/24/32/48. Control heights 28 compact, 32 standard, 40 primary. Radius 4 to 6. Touch devices (`pointer: coarse`) raise targets to 44.
- Type: Outfit 13 for UI, 12 supporting, tabular numerals for values; Sora for the app title and panel headings only.
- `prefers-reduced-motion` disables all transitions. Default theme: follow `prefers-color-scheme`.

---

## 8. State and persistence

| Store | Contains | Storage | Undo |
|---|---|---|---|
| Document (existing `createStore`) | Artwork, colour, artboard, logo, locks, engine memory | localStorage autosave + JSON | Yes, one history |
| Preferences (new `preferences.js`) | Theme, panel visibility and widths, expanded sections per engine, favourites, recents, last export settings, view toggles | localStorage, versioned key | No |
| Session (new `ui-state.js`) | Open popovers, search text, gallery contents, hover preview | Memory | No |

- Hover preview and gallery browsing **never write to the document**. They render with an override (the pipeline already accepts `colourOverride`; geometry preview gets a matching `docOverride`). The document changes only on Apply, as one undoable step.
- Applying a preset or variation = one `store.update`, so undo restores the previous artwork.
- Slider drags keep the existing gesture coalescing. No second history.

---

## 9. Thumbnails, gallery and performance

- Thumbnails come from the real pipeline: `render()` on a 160 × 160 frame with the style's defaults and the active palette. No static images.
- Rendered lazily (IntersectionObserver), cached by `(engine, style, palette, algorithmVersion, size)`, displayed as `<img src=blob:>` per project rules.
- Budget: 20 styles, all under ~10 ms each at 160 px; verified by test with a ceiling.
- Remix gallery: N renders from deterministic seeds (`hash(baseSeed, i)`), sequential over `requestAnimationFrame` batches with a progress state. "Original" is always the first tile and a persistent Back to original control.
- Panel updates are per field (existing `sync`); full rebuild only on structural change. No whole-UI rerender on a slider tick.

---

## 10. Accessibility plan (WCAG 2.2 AA)

Semantic landmarks (`header`, `nav`, `main`, `aside`, `footer`); roving tabindex in the rail, tabs and menus; `<dialog>` for dialogs with focus return; Escape closes the top-most popover; all icon buttons have `aria-label`; thumbnail cards have text alternatives ("Modular geometry, Geometric Grid"); live region for toasts and validation; no meaning by colour alone (selection and lock use shape plus text). Checked by a scripted audit in the browser (names, roles, tab order, contrast of computed styles) plus manual keyboard walk-throughs. No third-party audit tool is added.

---

## 11. Implementation sequence

Each phase ends with: existing 92 tests green, new tests, a browser verification, and a screenshot review by you.

| Phase | Deliverable | Verification |
|---|---|---|
| 0 | Approvals (U1 to U3), feature inventory frozen | You sign off this document |
| 1 | Tokens, themes, layout shell, preferences store, resizable and collapsible panels | Theme swap leaves SVG identical; panel resize keeps canvas aspect |
| 2 | Component library plus `tests/components.html` gallery | Every component, every state, both themes, keyboard-only |
| 3 | Header (File menu, save status, export split button), nav rail, status bar, canvas controls cluster, rulers | All current header actions reachable; nothing lost |
| 4 | Schema `section` pass; Design / Colour / Artboard inspector tabs with ParameterControl; engine memory | Section-per-descriptor test; all 20 styles show only relevant controls |
| 5 | Style browser: thumbnails, search, filter, favourites, recents, grid/list, hover preview | Preview never mutates document; thumbnail time budget |
| 6 | Feature registry, command palette, shortcuts and reference | Search finds an engine, a style, a parameter, a palette, a format, an export |
| 7 | Library: presets (curated set), saved designs with thumbnails, context menus, brand assets | Apply is one undo step; rename/duplicate/delete behave |
| 8 | Colour inspector: palette popover, swatch picker (HEX, RGB, HSL, OKLCH), protected-colour indicators | Master colours cannot be edited in Brand mode; mode switch leaves geometry hash unchanged |
| 9 | Remix: split button 1/4/8/12, gallery drawer, Back to original (Geometry only until Colour Remix exists) | Locked params unchanged in every variation; document untouched while browsing |
| 10 | Artboard tab: format library, searchable combobox, aspect lock, orientation, Print Settings, raster-limit warnings | Physical size checks (A4 = 210 × 297 mm) |
| 11 | Responsive layouts, bottom sheets, accessibility audit, final workflow tests | Viewports 1440, 1024, 768, 390 |

Workflow tests (not isolated components): create design → browse styles → apply → tune → lock → remix → pick palette → change artboard → export SVG; and reload and restore.

**Effort, candidly:** phases 1 to 4 are the foundation (about a week of focused work); the whole brief is about three weeks. Phases 5 to 7 give the biggest visible change. Dependencies on unbuilt features (Colour Remix, Universal library, PNG, extra engines) are isolated behind the registry so they can land later without UI rework.

---

## 11a. Progress

| Phase | State | Notes |
|---|---|---|
| 0 | Done | U1 to U10 approved with the stated defaults |
| 1 | Done | Tokens, light and dark themes (contrast-tested from the real CSS), 5-region grid, preferences store, resizable and collapsible panels with keyboard-operable splitters, icon pipeline (65 Lucide icons, build-time validated), Outfit and Sora fonts (OFL). Canvas controls moved from header onto the canvas |
| 1b | Done | Visual aesthetics pass: radius table, warm light and soft charcoal dark themes, elevation 1 to 3, floating workspace with `--gap`, compact density preference, motion tokens, full component skin, `design-system.html` showcase (light and dark side by side, real engine thumbnails). QA: 1440, 1280, 1920 (dark and light), 820 and 390 widths. 106 tests pass |
| 1c | Done | Palette-first colour: searchable gallery popover (collections, category chips, favourites, recents, live hover preview, Random), shuffle roles, any swatch as background, Edit Palette popover, popover component. Mode control removed |
| 1d | Done | Engine expansion: 23 new styles (8 geometric, 8 linear and curve, 7 radial), style-module protocol, engine library as accordions with lazy real-output thumbnails (palette-aware), common vector interface with treatment hook. See `docs/ENGINES.md` |
| 1e | Done | Source remix: Image or SVG uploads reshape any engine (7 modes), Source panel above the engine controls, compare view, originals in IndexedDB. See `docs/SOURCE-REMIX.md` |
| 1f | Done | Toolbar refined: 64 px sticky bar, project menu (New, Open, Save, Save as, Rename) beside the name with rounded dimensions below it, icon undo and redo, Remix and Reset, one Export menu (SVG, JSON), grouped settings, theme and panel toggles; Remix strength moved to the inspector; reusable menu and prompt dialog components |
| 1g | Done | Image blend: the uploaded Source image can be shown and blended with the artwork (16 blend modes, opacity, above or below, Reset blend settings). Position, scale and rotation come from Source placement, no second upload. Opt-in exception to the no-`<image>` and no-blend export rule. PNG export 1x, 2x, 4x with pHYs and size caps. See `docs/IMAGE-LAYER.md` |
| 2 to 11 | Not started | |

Aesthetics deviations from the brief (deliberate, contrast-tested): `--ui-control-line` added because the brief border tokens are under 3:1 for control boundaries; tertiary text only on decorative glyphs; no secondary text on the canvas surround; selection is forest marker plus weight, never lime alone (1.29:1 on white).

Narrow screens (interim, full pass is Phase 11): below 1024px side panels are overlay drawers with per-session state (one open at a time, Escape closes); header wraps; below 641px the rail is hidden and header groups flow as one wrapped row. Known gap: on mobile the Engines and Library panes are reached only through the left-panel toggle, and Undo and Redo can wrap onto separate rows.

Phase 1 deviations from the plan: header is not yet restructured (Phase 3); rail has Engines and Library only (other items register when built); interim control styles live in `components.css` until Phase 2 replaces them.

## 12. Decisions needed

| # | Decision | Default if you say "go" |
|---|---|---|
| U1 | Tooltips policy | Icon-only controls and shortcuts only |
| U2 | Icons | Vendor ~40 Lucide SVGs (ISC) |
| U3 | Download Outfit and Sora | Yes, WOFF2 into `assets/fonts/` |
| U4 | Unbuilt features | Hidden until built |
| U7 | Corrected theme values (section 7) | Use corrected |
| U8 | Default theme | Follow system setting, dark if unknown |
| U9 | Presets | I draft ~12 curated presets from existing styles for your review (needs your taste, not mine) |
| U10 | Engine memory location | Inside the document |
