# JOTA Visual Studio — Source remix

Upload artwork once. Every engine and style can then be reshaped by it. Output is always editable vector geometry.

## Pipeline

`params → engine.generate → Scene IR → treatments → source remix → colour.paint → source colours → serialize`

- The remix is a pure stage on the Scene IR (`src/source/remix.js`). No engine is edited.
- Colour is handled after `paint()`. Remix tags nodes with `hints.src`; `applySourceColours` keeps that colour (Original) or snaps it to the nearest colour of the active palette in OKLab (Palette). The colour engine is untouched.
- The remix is cached with the geometry, so palette changes never redo it.
- Browser-only code is at the edges: `loader.js` (Canvas decode), `store.js` (IndexedDB), `library.js`, `controls/source-panel.js`.

## Sources

| Kind | Accepted | How it is used |
|---|---|---|
| Image | PNG, JPG, WebP (magic bytes checked), up to 20 MB, 64 MP | Decoded by the browser, reduced on a Canvas to at most 512 px (stepwise halving), sampled bilinearly |
| SVG | up to 2 MB of markup | Parsed by own XML subset parser, sanitised, rasterised from the sanitised markup for analysis, shapes kept for Symbol and Overlay |

SVG sanitising: DOCTYPE and entities rejected; script, foreignObject, image, text, use, mask, clipPath, filter, animation and event attributes dropped and counted; external references never followed; the file is never attached to the page. Gradients flatten to a single grey, opacity is ignored.

The original bytes are stored untouched in IndexedDB under a SHA-256 content id. The document holds only `{id, name, mime, w, h, bytes}` per kind. Switching Image and SVG keeps both files. JSON export embeds the original as a data URL (up to 8 MB each); import moves it back into the store.

## Modes

| Mode | Effect | Notes |
|---|---|---|
| Shape mask | Keep elements inside the source shape | Strokes are cut exactly at the edge (bisection). Intensity lets some outside elements through |
| Inverse mask | Keep elements outside | As above |
| Luminance mapping | Element size follows brightness | Fills scale about their centre. Strokes become variable-width ribbons |
| Colour mapping | Source colour paints elements | Strokes split where the colour changes; slivers from blended edges are folded away |
| Geometry displacement | Source detail pushes the geometry | Geometry (every point) or whole elements; direction follows edges or a fixed angle |
| Symbol repetition | The SVG repeats at each element or along each stroke | SVG source only. Sized by brightness |
| Overlay | The source drawn as vector shapes, below or above | Image becomes a run-merged polygon mosaic at the sampling resolution |

Parameters appear only for the modes that use them (`SOURCE_PARAMS[].visibleWhen`). Unavailable modes are disabled with the reason in the dropdown.

## Determinism and limits

- Same scene, source, settings and seed give byte-identical SVG. Randomness is `hash01(seed, 'remix', key, salt)`, never sequential.
- Remix refuses above 150,000 elements and warns. Displacement stops at 1.5 M points.
- Compare (Remixed / Original / Split) is a preview overlay on the stage. It is view state, not in the document, history or any export.

## Known limits

- Stroke elements cut at a mask edge or split by colour become polylines (curves are flattened).
- Gradients, opacity, text, masks and filters in an uploaded SVG are not reproduced.
- Image overlay is a mosaic, not a trace. A true vector trace is not built.
- Uploaded files stay in IndexedDB until pruned (newest 40 kept).
- Figma, Illustrator and Inkscape import of remixed output is not verified.
