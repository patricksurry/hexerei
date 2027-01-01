# Hexerei Editor v2 — Format-Forward Map Authoring & Comparison Design

**Status:** Approved (v1.1 — `kind` enum + same-kind `modifier` semantics, CodeMirror 6, in-place `editor/`)  
**Date:** 2026-12-25  
**Package:** `editor/` (ground-up redesign, superseding the form-heavy v1 editor)  
**Related:** [docs/ROADMAP.md](../../docs/ROADMAP.md), [renderer/docs/design.md](../../renderer/docs/design.md)

---

## 1. Philosophy & Goals

The v1 editor hid `.hexmap.yaml` behind bespoke inspector forms and modals, which fought the format's biggest strength: **HexMap YAML + HexPath DSL is already compact, readable, and expressive.**

Editor v2 flips the model—inspired by **Mermaid Live**, **GeoJSON.io**, and **QGIS georeferencing**:

1. **HexMap-format-forward:** The `.hexmap.yaml` text document is a **first-class live pane** alongside the rendered map. Every visual edit directly mutates the YAML AST (preserving comments and formatting via `HexMapDocument` + `HexPath.resolve() -> modify -> serialize()`), and every YAML edit re-renders the map in ~20–45 ms.
2. **Renderer-native:** Uses `@hexmap/renderer` directly (not a separate ad-hoc Canvas 2D draw loop), so you author and inspect maps in **Watercolor**, **Topographic**, **Classic**, or a high-contrast **Wireframe / X-Ray** drafting mode.
3. **Reference image underlay & comparison:** Drop any scanned map image underneath the HexMap, lock the grid in 10 seconds with 2-point calibration, and compare side-by-side via opacity, swipe curtain, or X-Ray mode—making it effortless to trace new maps or fix extraction gaps (hanging rails, missing rivers, misaligned swamps) without a brittle CV pipeline.
4. **Strict Format vs. StylePack separation:** `.hexmap.yaml` stays 100% semantic and portable. StylePacks, live rendering knobs, and underlay image calibration live purely in editor/session state—never leaking into the map file.

---

## 2. Workspace Layout

```text
+----------------------------------------------------------------------------------+
| hexerei   File   View   Underlay       battle-for-moscow.hexmap.yaml ●            |
+--------------------------------------+-------------------------------------------+
|                                      |                                           |
|   YAML + HexPath Editor (CM6)        |        Live Interactive Map Stage         |
|   ───────────────────────────        |        (@hexmap/renderer SVG +            |
|   1  hexmap: "1.0"                   |         optional Reference Image Underlay)|
|   2  layout:                         |                                           |
|   3    orientation: pointy-left      |   [Tools: Select | Paint | Path | Edge |  |
|   ...                                |           Point | Calibrate Underlay]     |
|   42  - at: "0305 - 0406 - 0507"     |                                           |
|   43    terrain: railroad     <─────►│   (Highlighted live on map!)              |
|   ...                                |                                           |
|   [Schema & HexPath Diagnostics]     |   [Zoom / Fit / Pan]  [Hover: 2518 (E31)] |
+--------------------------------------+-------------------------------------------+
```

- **Menus and files:** see [file-workflow-design.md](file-workflow-design.md).
- **Resizable split pane:** Collapse the YAML pane when reviewing/exporting; collapse the toolbar when editing YAML directly.
- **No heavy sidebar inspector:** Terrain definitions, metadata, and features live right in the YAML pane (with collapsible YAML sections, schema validation squiggles, and inline color swatches next to hex colors).

---

## 3. Bidirectional YAML ↔ Map Interaction

### 3.1 YAML → Map (Code-First)
- **Live re-render** (debounced ~120 ms, using `buildRenderGraph` + `renderSvg` with `viewRect` culling when zoomed in).
- **Cursor-to-map highlight:** Placing the cursor inside any feature block in the YAML pane highlights that feature's resolved hexes, edges, or paths on the map overlay (and dims non-selected features on hover/toggle).
- **Inline diagnostics:** Real-time JSON Schema validation (`rfc/hexmap.schema.json`) + `HexPath` parse/resolution errors shown directly on the offending YAML line (e.g., unknown terrain key, invalid HexPath atom, disconnected rail jump, off-map hex).

### 3.2 Map → YAML (Direct Manipulation)
Every visual tool operates on the **currently active feature** (or creates a new feature block at the cursor/end of `features:`) and writes canonical HexPath strings via `HexMapDocument`:

| Tool | Map Action | YAML Result |
|---|---|---|
| **Select / Inspect** | Click any hex, edge, path, or city | Lists contributing features; jumps YAML cursor to the clicked feature's `at:` line |
| **Paint Hexes** | Click or drag across hexes (`Alt`-click to remove) | Adds/removes hex atoms in the active feature's `at:` HexPath (deduplicated, canonicalized) |
| **Trace Hex Path** | Click sequence of hexes (or border exit `1702/NW`) for roads/rails | Builds/extends connected `A - B - C` segments in `at:` (with live ghost preview) |
| **Trace Edge Path** | Click sequence of hexsides for rivers/borders/cliffs | Builds/extends connected `A/N - B/NE` edge chains in `at:` |
| **Place Point / Label** | Click a hex to place a city, oil field, setup badge, or region label | Inserts a feature entry `{ at: "2518", terrain: major_city, label: "Moscow" }` |

- **Undo / Redo (`Cmd+Z` / `Cmd+Shift+Z`):** Unified history via the YAML document state (CodeMirror's native history + structured AST edits stay 100% in sync—zero dual-state drift!).

---

## 4. Reference Image Underlay & Visual Comparison

Designed specifically for **tracing new maps** and **auditing/fixing VLM-extracted maps** (like *The Russian Campaign*):

### 4.1 Loading & Persistence
- Drag-and-drop (or file picker) any local `.jpg`/`.png`/`.webp` scan onto the map stage.
- Stored purely in browser session / IndexedDB (one record per open map; see [file-workflow-design.md](file-workflow-design.md))—**never written into `.hexmap.yaml`**.
- Optional export/import of a tiny sidecar calibration JSON (`{ imageName, scale, offsetX, offsetY, rotationDeg }`) if the user wants to share/keep calibration alongside a scan.

### 4.2 Two-Point Interactive Grid Calibration
No manual pixel math required:
1. Click **Calibrate Underlay**.
2. Click the center of **Hex A** on the scan (e.g., Berlin `0305`) and type/confirm its HexMap label `0305`.
3. Click the center of a far-away **Hex B** on the scan (e.g., Astrakhan `2942`) and type/confirm `2942`.
4. The editor solves exact `(scale, offsetX, offsetY, rotation)` from those two pairs, locking the rendered HexMap SVG directly onto the scan! Fine-tune nudges (`±1 px`, `±0.1°`) available if a physical scan is slightly skewed.

### 4.3 Comparison Modes
1. **Opacity Blend:** Slider `0%–100%` for the rendered SVG over the underlay scan.
2. **Swipe Curtain:** Draggable vertical (or horizontal) split line—original scan on the left, rendered HexMap on the right.
3. **X-Ray / Audit Mode:** Renders the HexMap with transparent clear-terrain fill, crisp hex grid, bold high-contrast rails/rivers/terrain outlines, and **automatic visual flags** for common extraction bugs:
   - *Dangling rail/river endpoints* (paths ending mid-map without meeting a city, another path, water, or a border exit)
   - *Unlabeled settlements* or *unmapped terrain keys*

---

## 5. StylePack Bar & Export (Decoupled from `.hexmap.yaml`)

- **Style switcher:** `Watercolor & Ink`, `19th-C Topographic`, `Classic Operational`, `X-Ray / Audit`.
- **Live knobs drawer (collapsible):** Detail/LOD (`auto | overview | operational | tactical`), Seed, Grid mode & opacity, Region noise, Path relaxation, River meander—powered directly by `createStylePack()`.
- **Terrain-to-Style mapper (optional drawer):** When a map defines custom terrain keys (e.g., `oil_field`, `polder`, `pine_woods`), bind them to a StylePack recipe (`terrainMap`) for previewing/exporting—saved in a separate `.hexmap.style.json` preset if desired, never polluting `.hexmap.yaml`.
- **One-click exports:** `.hexmap.yaml` (clean semantic map), `.svg` (vector), `.png` (high-DPI raster).

---

## 6. Format vs. StylePack Boundary — Warranted Small Refinements

Auditing the TRC5 render surfaced **three clean semantic gaps** that are worth addressing *without* leaking renderer/StylePack concepts into `.hexmap.yaml`:

### 6.1 Semantic Terrain Kind & Same-Kind Modifier Semantics
**Problem:** Right now `render-graph.ts` guesses whether a hex modifier is a point symbol vs. an area overlay by regex-matching its key name (`/(^|_)(city|town|village)$/`, `/(^|_)setup$/`). Because `oil_field` didn't match either regex, Ploesti and Grozny rendered as solid black hex area blobs!

**Approved format refinement:**
In `TerrainTypeDef` (RFC & `@hexmap/core`), replace the `path?: boolean` flag with a clean 3-way semantic enum **`kind?: 'area' | 'path' | 'point'`** (default `'area'`), keeping `terrain:` scoped by addressable geometry (`hex`, `edge`, `vertex`):
- **`area`** (default): fills the hex and merges across neighbors (`clear`, `forest`, `swamp`, `water`, `mountain`, `fortification`).
- **`path`**: connects consecutive hexes as a linear route (`road`, `railroad`, hex-based `river`).
- **`point`**: point-of-interest symbol located within a hex (`city`, `major_city`, `oil_field`, `german_setup`, `soviet_setup`).

**Smart `modifier` default & same-kind replacement:**
- `modifier?: boolean` defaults to **`false` for `area`** and **`true` for `path` and `point`** (eliminating repetitive `modifier: true` boilerplate).
- Within each `kind` (`area`, `path`, `point`):
  - `modifier: false` is **mutually exclusive within its `kind`** (last one wins) without wiping out other kinds or stacked modifiers.
  - `modifier: true` **stacks** alongside everything else.
- Implementations maintain a backward-compatible read fallback for legacy `path: true` / `properties.path: true` on older YAML files.

The **format** says *what kind of spatial entity* it is (`kind: point`); the **StylePack** decides *how to draw it* (building cluster, derrick glyph, red star, cross, or fallback dot).

### 6.2 Region & Label-Only Features (No Format Change Needed — Renderer Support Only)
**Problem:** Seas (`Baltic Sea`, `Black Sea`), marshes (`Pripet Marshes`), mountain ranges (`Carpathians`), and country names (`GERMANY`) had no labels on the TRC5 render.

**Solution:** `.hexmap.yaml` *already* allows `label:` on any area feature (`terrain: water, label: "Baltic Sea"`) and on terrain-less label-only features (`- at: "0203 - 0503", label: "GERMANY"`). We just need `@hexmap/renderer` to:
- Render region labels at the visual interior center (pole of inaccessibility) of any named area region (`water`, `swamp`, `mountain`, `forest`, etc.).
- Render label-only path features as curved cartographic typography along the path (great for country names & mountain ranges!).

### 6.3 River-to-Water Connections & Hanging Paths (Renderer Polish)
- In `@hexmap/renderer`, when a `river` hex path ends adjacent to a `water` hex (sea/lake), smoothly extend its terminal segment to the shared coastline edge so rivers flow cleanly *into* lakes/seas instead of stopping short at the adjacent land hex center.
- Keep `terrain.*.style` purely optional & advisory in `.hexmap.yaml` (fallback only). Keep all StylePack properties (`bleed`, `paperGrain`, `patterns`, `fonts`, `meander`) strictly outside `.hexmap.yaml`.

---

## 7. Phased TDD Implementation Plan

### Phase 3.1: Small Format & Renderer Refinements ✅
- Add `kind?: 'area' | 'path' | 'point'` (with the smart `modifier` default, see §6.1) to `TerrainTypeDef` in `rfc/hexmap.schema.json`, `rfc/src/04-data-model.md`, `@hexmap/core` (`TerrainKind`, `resolveTerrainKind`, `isTerrainModifier`), and `@hexmap/canvas` (backward-compatible with legacy `path: true` and the key-name fallback for maps without `kind`).
- Add region/area labels + label-only curved text + river-to-water mouth extension (`connectsTo`) in `@hexmap/renderer`.
- Add `oil_field` (derrick glyph) recipe to built-in StylePacks.
- **As built:** `kind: point` terrain that is neither a settlement nor a badge renders as a new `landmark` point kind. Same-kind replacement for `modifier: false` is implemented for areas and points; for paths it is documented in the RFC but the renderer still draws every path.

### Phase 3.2: Editor v2 Core Shell (Split YAML ↔ Live Renderer) ✅
- Replace `editor/` UI with clean split-pane layout: CodeMirror 6 YAML editor + live `@hexmap/renderer` SVG stage (pan/zoom, `viewRect` culling, style switcher, live knobs, SVG/PNG/YAML export).
- Wire live schema + `HexPath` diagnostics and bidirectional cursor ↔ map highlighting.
- **As built:**
  - `src/lib/diagnostics.ts` checks YAML syntax (at the parser's exact position), required fields (`hexmap`, `layout`, `layout.orientation`, `layout.all`), terrain keys (`isValidTerrainKey`), each feature's `at:` HexPath (errors on the `at:` value; off-map hexes are warnings), and unknown terrain for the geometry the path resolves to. It is hand-written rather than driven by `rfc/hexmap.schema.json`; schema-driven validation remains open.
  - A broken feature does not blank the map: its `at:` is emptied before `MapModel.load()`, so it draws nothing but keeps its index (and no `console.warn` noise). While the YAML is too broken to load, the last good map stays on screen.
  - `featureLineRanges` links both ways: the cursor's feature is highlighted on the map in highlighter yellow; clicking a hex jumps the cursor to the `at:` line of the last non-`@all` feature naming that hex.
  - The stage renders the whole sheet and pans/zooms it with a CSS transform; `viewRect` culling is not used yet. With detail `auto`, the zoom (debounced) sets `renderedHexPx`.
  - Knobs: region noise, path relaxation, river meander, seed, and grid mode; switching style resets them to that style's defaults.

### Phase 3.4 progress (underlay & comparison, built alongside 3.2)
- Done: load a scan (file picker or drop anywhere on the window), two-point calibration (`src/lib/calibration.ts`, `calibration-flow.ts`) with fine-tune nudges about the map center, sidecar JSON save/load (`{ imageName, scale, offsetX, offsetY, rotationDeg }`), and Opacity / Swipe / X-Ray compare modes.
- Done: the `X-Ray / Audit` style (classic pack with transparent clear terrain and paper, a bold full grid, bolder opaque lines) and its audit layer (`src/lib/audit.ts`): rings on dangling hex-path and hexside-path ends (no settlement, other path, water, map edge or hexside exit), and on unnamed settlements.
- Done: the scan and its calibration persist in IndexedDB ([file-workflow-design.md](file-workflow-design.md)).
- Open: flags for unmapped terrain keys in the audit layer (they already show as YAML warnings).

### Phase 3.3: Direct-Manipulation Tools (Map → YAML AST) ✅
- Implement Select, Paint Hexes, Trace Hex Path, Trace Edge Path, and Place Point tools that mutate `HexMapDocument` cleanly via `HexPath.resolve() -> modify -> serialize()`.
- **As built:** modifier clicks rather than a tool palette; any geometry (hex, hexside, vertex) works with every gesture.
  - **Edits** (`src/lib/yaml-mutations.ts`, pure): with a feature selected, `Cmd/Ctrl`-click toggles the clicked atom in its `at:`, `Shift`-click extends the last segment to it (`A - B`), `Alt`-click removes it (splitting a path; outer `startEdge`/`endEdge` exits are kept). With nothing selected, `Cmd/Ctrl`-click — or the **+ New Feature** button, with an empty `at:` — appends `- at: "…"` with a blank `terrain:` to `features:` (creating the list if need be), puts the cursor at the end of `terrain:` and opens completion. The YAML AST locates the `at:` scalar and HexPath builds its new value, but the edit is applied as the **smallest text replacement** (just that scalar, written double-quoted), because a full `Document.toString()` does not round-trip our maps byte for byte. Comments and layout elsewhere are untouched and CodeMirror's undo sees one small change; the editor also applies external updates as a minimal diff so the cursor stays put.
  - Re-serializing an `at:` canonicalizes it: space-separated atoms become `, `-separated, shortest-path runs (`A - D`) are written out hex by hex, and `fill` regions expand to their hexes. The `@all` base is never edited.
  - Clicks snap to the selected feature's own geometry once it has atoms (nearest hexside or vertex, wherever in the hex the click lands); otherwise canvas `hitTest` decides (vertex within 0.25, hexside within 0.3 hex radii, else hex).
  - **Selection** (`src/lib/map-geometry.ts`, `src/hooks/use-map-editing.ts`): plain clicks ignore `@all`, pick hexside/vertex features near an edge or corner (falling back to the hex when none is there), and cycle through all features at the same atom, topmost first, with a `1/9: railroad · … · major_city` pill whose names jump to each. A click on a bare hex or beside the map, or `Escape`, clears the selection; moving the YAML cursor selects again. The status bar names the atom under the pointer (`Hex 2703`, `Hexside 2109/N`, `Vertex 0303.2`).
  - Hexsides on the map border come back from canvas `hitTest` as `…|VOID|dir` IDs, while HexPath (and so `MapModel`'s feature index) names them by both cubes; the editor normalizes hit hexsides through `idToAtom → resolve`.
  - **Selection contrast:** a double halo (near-black casing under a rose `#e11d48` core) replaces the yellow highlight; vertices get ringed dots.
  - **Labels+ (`L`):** bold coordinate pills drawn in the stage overlay, never in the rendered or exported SVG.
  - **Completion** (`src/lib/yaml-completion.ts`): feature `terrain:` → the document's terrain keys for the geometry the feature's `at:` resolves to (all geometries while it does not), with `name · kind` details; `kind:` under `terrain:` → `TERRAIN_KINDS`; `orientation:` under `layout:` → `Hex.ORIENTATIONS` (both new const tuples in `@hexmap/core`); a `- at: "" / terrain:` snippet on a list item in `features:`.
  - **Calibration wording:** "Step 1/2: Click any clearly labeled hex near one corner of the scan" → "Step 2/2: Click a second labeled hex near the opposite corner".
  - **Renderer:** per-layer `StylePack.minHexPx` breakpoints for `detail: 'auto'` (see [renderer design](../../renderer/docs/design.md)).
  - Open: drag-painting, a live ghost preview while tracing, and point/label placement with a label prompt.

### Phase 3.4: Reference Image Underlay & Audit Mode
- Drag-and-drop scan loader + IndexedDB persistence.
- 2-point interactive grid calibrator (`Hex A` + `Hex B` → exact affine transform).
- Opacity slider, Swipe curtain comparator, and X-Ray / Audit mode (highlighting dangling paths and unlabeled settlements).

---

## 8. Decisions Resolved

1. **Terrain `kind` & `modifier`:** Approved 3-way `kind?: 'area' | 'path' | 'point'` (default `'area'`) with smart `modifier` default (`false` for `area`, `true` for `path`/`point`) and **same-kind replacement** semantics for `modifier: false`.
2. **River/path coastal connections:** Explicit via edge-terminated hex paths (`2941 - 2941/SE`) in `.hexmap.yaml`, plus optional `connectsTo` convenience in StylePacks (no extra terrain schema needed).
3. **In-place `editor/` replacement:** Replace v1 UI cleanly inside `editor/` (git history preserves v1).
4. **YAML editor:** CodeMirror 6.
