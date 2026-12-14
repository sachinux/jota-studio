# JOTA Visual Studio — Engine library

Status 2026-12-14. 43 styles in 3 engines. 8 + 8 + 7 added in the expansion; the original 20 are untouched.

Every length is a percentage of the artboard short side unless noted. Lattices anchor at the artboard centre, so resizing never moves or stretches existing cells.

## How a style is built

A style is one file: `src/engines/styles/<engine>/<style>.js`, registered by one line in that folder's `index.js`.

| Field | Meaning |
|---|---|
| `id`, `label`, `defaults` | Identity and the values applied when the style is chosen |
| `uses` | Shared engine parameters the style honours. All other shared parameters are hidden for it |
| `params` | Parameters owned by the style, visible only for it. Same descriptor in two styles is shared |
| `estimate(p, frame)` | Upper-ish node count, checked before generating (refused above 400,000) |
| `generate(...)` | Returns nodes, or `{ nodes, warnings }` |

`assembleEngine` (`src/engines/style-kit.js`) merges the modules into the legacy engine. A module that lists a shared parameter overrides the legacy "only for these styles" rule but still obeys conditions on other parameters.

Shared geometry lives in `src/core/geom/`: `polygon.js` (clip, inset, simplify), `ribbon.js` (variable-width ribbons, stroked curves), `voronoi.js` (cells and exact Delaunay dual), `penrose.js` (Robinson subdivision), `radial.js` (radii, motifs, polar points).

## Geometric Grid

| Style | What it is | Own parameters |
|---|---|---|
| Truchet tiles | Square tiles with exact quarter arcs, diagonals or half squares meeting at edge midpoints | tile mix, tile type, line thickness |
| Voronoi | Cells of a jittered or triangular site lattice, clipped exactly against neighbours | jitter, lattice, gap |
| Delaunay triangulation | The exact dual of the Voronoi cells; faces or wireframe, optional vertex dots | mode, line, dots |
| Penrose tiling | P3 rhombs (or triangles) by Robinson subdivision; continuous tile size | size, tile, gap, rotation, offset |
| Diamond grid | Rhombus lattice; tiles, nested or faceted | ratio, mode, nesting, gap |
| Modular arcs | Concentric quarter arcs per tile; mirrored, rotating or hashed corners | arcs per tile, rule, lines or bands |
| Brick pattern | Running, English or Flemish bond | ratio, bond, offset, gap, rounding |
| Basket weave | Strips woven in blocks, optional stagger | strips, shift, gap, rounding |

## Linear and Curve

| Style | What it is | Own parameters |
|---|---|---|
| Interwoven lines | Antiphase sine pairs; the under strand is cut open at each crossing, alternating | crossing clearance |
| Variable-width waves | Filled ribbons on a sine centre line; width follows a second sine, capped by curvature | width modulation, frequency, shift per line |
| Stepped lines | Staircases (tread and riser), optional exact filleted corners, optional zigzag | tread, riser, steps before reversing, corner radius, slide |
| Wave interference | Sum of two plane waves at different angle and frequency | second wave frequency, direction, strength, phase |
| Contour lines | Marching squares over a deterministic analytic field (hills, three waves, cosine lattice). Crossings are refined on the true field; levels sit at fixed multiples, so they do not move on resize | field, feature size, seed, interval, offset, accuracy |
| Guilloché | Closed rosettes `z = e^(it) + e·e^(-ikt)`; a family of nested, twisted copies | rosettes across, lobes, loop depth, lines, size, inner scale, twist |
| Flowing ribbons | Ribbons that twist about a sine centre line; each half twist is one pointed lens, alternating front and back colour groups | half twists, twist shift |
| Herringbone | Planks 1 : n on the lattice `(1,1)`, `(n,-n)`, covering every cell exactly once, rotated by direction | length ratio, plank width, gap, corner radius |

## Radial Geometry

| Style | What it is | Own parameters |
|---|---|---|
| Polar grid | Rings and spokes, optional sector and minor spokes. Ring spacing: linear, equal area, logarithmic, square cells | spacing, span, minor spokes, minor weight |
| Eccentric rings | Non-concentric circles. Tangent mode: every circle touches the outermost at one point | offset rule, direction, drift, progression |
| Radial fan | Overlapping straight-sided blades hinged at the centre | span, blade width, taper, skew, end, stacking |
| Spiral burst | Archimedean, logarithmic or Fermat arms; zero turns gives rays; taper gives filled ribbons | spiral, turns |
| Segmented rings | Rings broken into arcs; count follows radius; duty, shift per ring | segments, count follows radius, duty, shift, band |
| Radial interference | Concentric families from 2 to 8 point sources on a circle | sources, distance, spacing, phase |
| Progressive radial scaling | Rings of motifs at geometric radii; motif size follows `(r / r_outer)^gain` | spacing, growth, motifs per ring, twist |

## Common vector interface

`src/core/vector.js`. Every engine result is readable as a vector model, whatever its node types.

| Item | Contract |
|---|---|
| `result.vector()` | Lazy `toVector(scene)`; built once. Also on the result of `render()` |
| Shape | `id, key, seq, group, role, kind, source, cmds, subpaths, bbox, length, fillArea, style` |
| `cmds` | Exact `M L C A Z` for every node type, including circles, rects and polygons |
| `fromVector(model)` | Writes a scene back (path nodes, hints preserved) |
| `transformScene(scene, m)` | Similarity transforms keep arcs exact; other matrices flatten arcs |
| Treatment | `{ id, params, apply(vectorModel, params) -> vectorModel }` |
| `render(doc, registry, { treatments })` | Runs treatments between engine and colour. Result is cached with the geometry, so colour changes never redo it |

No treatments are built yet. The interface is tested; offset, boolean and distort are future work.

## Library UI

One accordion per engine (native `details`, open state remembered per engine), 2-column grid of cards. Thumbnails are real pipeline output at 160 px, painted with the current palette, shown as `<img src=blob:>`. They render lazily (IntersectionObserver, 10 ms frame budget), reuse cached geometry, repaint 200 ms after a palette change, and are cached with least-recently-used eviction.

## Known limits

| Item | Note |
|---|---|
| Contour lines | Grid is capped at 360,000 cells; accuracy is reduced with a warning beyond that |
| Zigzag stepped lines | Offset is vertical, so neighbouring risers can overlap; climbing stairs offset along their normal and do not |
| Not verified by me | Inkscape, Figma and Illustrator import. Only you can verify Figma and Illustrator |
