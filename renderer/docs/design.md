# `@hexmap/renderer` Design Document

**Status:** Implemented (v1.3 — Phases 2.1–2.4 complete; 2.5 awaiting visual review)  
**Date:** 2026-12-13  
**Package:** `renderer/` (`@hexmap/renderer`)  
**Related:** [docs/ROADMAP.md](../../docs/ROADMAP.md), [maps/images/STYLE-REFERENCES.md](../../maps/images/STYLE-REFERENCES.md)

---

## 1. Purpose & Goals

`@hexmap/renderer` is a first-class, standalone rendering engine that turns semantic `.hexmap.yaml` documents (via `@hexmap/core` and `@hexmap/canvas`) into cartographic, stylized SVG maps—from hand-drawn watercolor and 19th-century engraved topographic maps to crisp classic operational wargame boards.

### Goals
1. **Semantic map, stylistic renderer:** `.hexmap.yaml` describes *what* exists (`forest`, `river`, `railroad`, `fortification`, `city`). Visual art direction lives in pluggable **Style Packs** with clean configuration knobs.
2. **Real-map feel with unambiguous hex gameplay:** Maps should look like a hex grid was laid *over* a real cartographic map—organic woodlines, flowing roads/rivers, region-wide tree scatter—while preserving crystal-clear hex and hexside gameplay interpretation.
3. **Standalone & reusable:** Works headlessly in Node/CLI (SVG export), in a lightweight browser playground, embedded in `editor/` (as a "Styled View" alongside the fast schematic Canvas 2D editor), or in a future browser game.
4. **Zero heavy runtime dependencies:** Pure TypeScript geometry + native SVG (filters, patterns, paths). Replaces the orphaned D3 prototype in `renderer/src/index.ts`.
5. **100% deterministic:** Seeded PRNG keyed on canonical hex/edge/feature IDs so the same map + style + seed always produces the exact same SVG.

### Non-Goals
- Interactive hit-testing, selection, or editing commands (owned by `@hexmap/canvas`).
- WebGL / 3D terrain rendering (reserved for future exploration if ever needed).

---

## 2. Architecture Overview

The renderer is a pure three-stage pipeline operating in **world space** (independent of viewport pan/zoom):

```mermaid
flowchart LR
    Model["MapModel / HexMesh\n(core + canvas)"] --> Graph["Stage 1: RenderGraph\n(Topology & Regions)"]
    Graph --> Geom["Stage 2: Organic Geometry\n(Dualistic Paths & Coherent Noise)"]
    Geom --> Style["Stage 3: StylePack SVG Emitter\n(Layered Compositing & Filters)"]
    Style --> SVG["Standalone SVG String / DOM"]
```

### Stage 1: Topological Render Graph (`render-graph.ts`)
Extracts world-space cartographic primitives from `MapModel`:
- **Hex cells:** `id`, `label`, `center`, `corners`, `baseTerrain`, `modifiers[]`, `elevation`.
- **Merged terrain regions:** For each contiguous base/modifier area terrain (e.g., `forest`, `swamp`, `water`, `fortification`), walks directed boundary half-edges where `neighbor` is outside the set to produce exact **closed outer rings and interior holes**.
- **Connected edge chains:** Groups adjacent `edge` features (e.g., `river`, `cliff`, `coastline`) into ordered vertex-to-vertex chains with junction/confluence metadata.
- **Connected hex paths:** Groups `kind: path` hex features (e.g., `road`, `railroad`; legacy `path: true`) into ordered sequences of `(hex_i, sharedEdge_i, hex_{i+1})`, including optional **border-edge terminals** (see §3.3).
- **Point features:** `kind: point` terrain becomes a `settlement` (keys ending in `city`/`town`/`village`), a setup `badge` (keys ending in `setup`), or otherwise a `landmark` (e.g. `oil_field`); vertex features (`bridge`, `tower`) become `vertex` points. For maps that declare no `kind`, the same key-name conventions pick out settlements and badges among area terrain. A later point with `modifier: false` replaces the earlier exclusive point in its hex.
- **Region label anchors:** Each region's `labelAnchor` is the center of its innermost hex (most steps from the region's edge; ties go to the hex nearest the middle) — unless a contributing feature names a hex inside it inline (`... fill 1621[Pripet Marshes]`): that label joins the region's `labels` and the first such hex anchors it.
- **Map labels:** Features with a `label` and no `terrain` (e.g. `{ at: "0203 - 0503", label: "GERMANY" }`) become `mapLabels`, with the hex centers in order when they form a single open line of hexes, or a centered position otherwise.
- **Inline atom labels (`ATOM[Label]`):** A point feature names each location after its own atom label (`at: "1804[Smolensk] 1907[Roslavl]"`), falling back to the feature `label` on its first location. Each labeled atom of a label-only feature becomes an extra map label centered on the hex, hexside midpoint or vertex.

### Stage 2: Organic Geometry Engine (`organic-geometry.ts`)
Transforms rigid hex topology into natural cartographic curves while enforcing **strict geometric invariants** so gameplay meaning is never lost.

### Stage 3: Pluggable Style Pack Pipeline (`style-pack.ts`, `svg-renderer.ts`)
Composites deterministic SVG layers in cartographic z-order:
1. Paper/board substrate & filters (`<defs>`)
2. Land silhouette & base clear terrain
3. Area modifier washes (e.g., fortification defense zones)
4. Organic merged terrain regions (forests, swamps, water, hills) + region-wide scatter/patterns
5. Edge features (meandering rivers, bank ripples, cliffs)
6. Hex paths (relaxed cased roads, sleeper-tied railroads, bridges at river crossings)
7. Point features & cities (building clusters, urban blocks, victory stars)
8. Configurable hex grid overlay (`full`, `ticks`, `dots`, `none`) + quiet hex coordinates
9. Modifiers / setup badges + haloed labels (cities, rivers, defense lines)
10. Map furniture (optional neatline border, title cartouche, compass rose)

---

## 3. Core Algorithms (Lessons Folded In from SVG Mocks)

### 3.1 Dualistic Path Solver (Relaxed Yet Unambiguous)

Early mocks showed that relaxing raw hex centers lets splines drift over hex vertices (creating ambiguity about which hexside a road/rail crosses). We solve this with a **graph-dual constraint rule**:

#### Hex Paths (Roads & Railroads)
A hex path $[H_0, H_1, \dots, H_k]$ crosses a known sequence of shared hexsides $[E_0, E_1, \dots, E_{k-1}]$, where each $E_i$ has vertex endpoints $(v_a, v_b)$.
1. **Anchor at hexside crossings, not just centers:** Represent each crossing point as $p_i(t_i) = \text{lerp}(v_a, v_b, t_i)$.
2. **Vertex-avoidance invariant:** Strictly clamp $t_i \in [t_{\min}, t_{\max}]$ (default $[0.22, 0.78]$, configurable per style pack). The path **never touches a vertex** and always crosses cleanly through the middle of the exact shared hexside.
3. **Relaxation:** Pin start/end anchors (city centers or map-border exit edges) and iteratively relax crossing parameters $t_i$ (plus optional interior hex control points clamped within $0.55 R$ of hex center $H_i$) toward the straight line between their neighbors.
4. **Curve fitting:** Fit a smooth quadratic/cubic B-spline through the relaxed points so long lines (e.g., *Smolensk–Vyazma–Mozhaisk–Moscow*) sweep cleanly across the map without doglegs or overshoot.

#### Edge Paths (Rivers, Cliffs, Coastlines)
The exact dual: an edge path $[E_0, E_1, \dots, E_m]$ traverses shared hex **vertices** $[V_0, V_1, \dots, V_{m+1}]$ and separates hex pairs $(A_i, B_i)$.
1. **Vertex clamping:** Relax interior vertices $V_j$ smoothly, clamped within $\le \alpha R$ (default $0.22 R$) of the true hex vertex so the river never invades a hex center.
2. **Edge-midpoint meander:** Insert a midpoint along each edge $E_i$, displaced along the normal between $A_i$ and $B_i$ by coherent low-frequency noise clamped to $\pm \beta R$ (default $0.18 R$).
3. **Flowing curve:** Fit a smooth B-spline through alternating relaxed vertices and meandered edge midpoints. Optional upstream-to-downstream stroke tapering and junction merging at confluences.

**As built (Phase 2.2):** `solveHexPath` relaxes one control point per hex and joins the quadratic pieces *exactly at* the hexside crossings, so $t_i$ is where the control polygon meets $E_i$. Moves that would push either adjacent $t_i$ out of $[t_{\min}, t_{\max}]$ are shortened or rejected. Every piece therefore stays inside its own convex hex, and the invariant holds for the drawn curve rather than only for its control points.

**Junctions (Phase 2.3):** `HexPathOptions.pinnedHexIds` lists hexes whose center the drawn curve must pass through *exactly*. Pinning only the control point is not enough, since a quadratic bends toward its control point without touching it, which would leave a gap to a branch that ends there. `renderSvg` pins every hex visited by two or more paths, or twice by the same one (`findJunctions`), and draws track that several paths of the same terrain share only once (`withoutSharedTrack`).

### 3.2 Anti-Circle Organic Regions & Region-Wide Scatter

Early mocks revealed two visual artifacts in area terrain (like forests):
- Repeated uniform Chaikin corner-cutting on a hexagon converges to an **inscribed circle** (making single-hex woods circular and multi-hex woods look like unions of circles).
- Scattering trees per-hex leaves visible empty gutters along interior hex boundaries.

**Solution:**
1. **Coherent 2D world-space noise (fBM):** Implement a tiny, deterministic 2D Simplex/Value fBM noise function (`noise.ts`, zero external deps) evaluated at world $(x, y)$:
   - **Low-frequency octave** ($\lambda \approx 1.2 R$, amplitude $\approx 0.18 R$) breaks circular symmetry so single-hex woods become irregular ovals/kidneys and multi-hex woods form asymmetric natural lobes and coves.
   - **Medium-frequency octave** ($\lambda \approx 0.4 R$, amplitude $\approx 0.06 R$) adds organic shoreline/treeline detail.
2. **Corridor clamping:** Limit inward/outward normal displacement to a safe band around the hex boundary (e.g., $[-0.18 R, +0.14 R]$) so every terrain hex still reads unmistakably as that terrain and never visually swallows an adjacent clear hex.
3. **Terrain-specific edge profiles:** Style packs can optionally apply a **scalloped canopy** pass to forest outlines (overlapping convex crown arcs along the woodline) or stippled/feathered edges to swamps.
4. **Region-wide lattice scatter:** Generate tree/reed/stipple positions across the map bounding box on a jittered triangular lattice (independent of the game hex grid), filtered by even-odd point-in-polygon against the smoothed region boundary, with size tapering near `edgeDist` and organic clearing probability.

**As built (Phase 2.2):**
- The low-frequency octave is stretched to its full range per ring, because world noise is occasionally almost flat around a lone hex and would leave it circular.
- Noise is eased into the part of the corridor that corner cutting has left over, then averaging alternates with the hard clamp. Clamping alone produced visible kinks.
- The scatter lattice is fixed in world space with per-node randomness, so editing one region does not reshuffle the trees of another.

### 3.3 Map-Border Path Exits (Small RFC / `@hexmap/core` Extension)

Real wargame roads and railroads frequently exit the map across a specific border hexside (e.g., *Battle for Moscow*'s rails exiting west of `1702`, `1705`, `1710` and east of `3002`, `3003`, `3004`, `3006`). Using off-map hex coordinates (like `1602` or `-0101` on `0101`-based maps) is error-prone and can require negative indices.

**Proposed HexPath Extension (Edge-Terminated Hex Paths):**
Allow an optional **edge atom** as the first and/or last atom of a hex path segment:
```yaml
# Explicit form (recommended default — unambiguous even on shared interior edges):
- at: "1702/NW - 1702 - 1801 - 1902 - 2002 - 2102 - 2201"
  terrain: railroad
- at: "2703 - 2803 - 2903 - 3003 - 3003/NE"
  terrain: railroad

# Short form (allowed when unambiguous — e.g. 1702/NW implies starting at 1702's NW edge and entering 1702):
- at: "1702/NW - 1801 - ... - 3003/NE"
  terrain: railroad
```
- **Semantics:**
  - The explicit form (`1702/NW - 1702 - ...`) is the canonical default because every edge has two names from opposite sides.
  - The shorter form (`1702/NW - 1801`) is also accepted when unambiguous (specifically when the hex referenced in the edge atom `1702` is itself the terminal hex adjacent to `1801`, or its opposite side is off-map/`VOID`).
  - The path's geometry type remains `'hex'` (the interior atoms are hexes).
  - `HexPathResult` gains optional per-segment endpoint metadata (`segmentExits?: { startEdge?: string; endEdge?: string }[]`) so existing consumers reading `items` / `segments` are 100% unaffected.
  - `@hexmap/renderer` anchors the path start/end directly at the midpoint of that boundary edge (optionally extending slightly to the map neatline).

---

## 4. Style Pack / Plugin System, Terrain Mapping, Culling & LOD

A `StylePack` is a typed, composable plugin configuration so designers can:
1. Pick a built-in pack (`watercolor`, `topographic`, `classic`),
2. Customize knobs via `createStylePack(base, overrides)`,
3. Map any map's custom terrain vocabulary onto the style pack's visual recipes via `terrainMap` (with automatic fallback to the map's advisory `terrain.*.style` colors/strokes when unmapped), and
4. Optionally supply bitmap texture patches (`texture: { href, scale, opacity }`) or custom SVG layer hooks.

### 4.1 Terrain-to-Style Binding
Maps use arbitrary domain keys (`pine_woods`, `autobahn`, `major_river`, `german_setup`). Style packs define semantic visual recipes (`forest`, `road`, `railroad`, `river`, `fortification`, `city`, `major_city`, `badge_cross`, `badge_star`, etc.).
- `RenderOptions.terrainMap?: Record<string, string>` maps map terrain keys → style pack recipe keys (e.g., `{ pine_woods: 'forest', autobahn: 'road' }`).
- Style packs also declare `terrainAliases?: Record<string, string>` for common synonyms.
- Lookup order: `options.terrainMap[key]` → `stylePack.terrain[key]` → `stylePack.terrainAliases[key]` → fallback recipe derived from the map's own `TerrainTypeDef.style`.

- `terrainMap` and `terrainAliases` are both resolved against the pack, so `terrainMap` may also name an alias. A target that the pack does not know is ignored.
- Terrain with neither a recipe nor an advisory style is drawn in neutral grey, so that it is never silently lost.
- `RenderGraph` carries the map's title, credits, bearing and advisory `terrainStyles`, so a prebuilt graph renders exactly like its `MapModel`.

### 4.2 Bitmap Texture Patch Hook
`TerrainVisualRecipe` supports an optional bitmap texture fill:
```typescript
export interface TerrainTexture {
  href: string;       // URL or data URI (e.g. from terrain/patches/woods.jpg)
  scale?: number;     // pattern tile size in world units
  opacity?: number;   // 0..1 blend over base wash
}
```
When present, the SVG emitter defines a `<pattern>` with an `<image>` tile and clips it cleanly to the organic merged region polygon. Default built-in packs remain 100% self-contained vector SVG with zero external asset loading.

### 4.3 Viewport Culling (`viewRect`) & Intelligent Level-of-Detail (LOD)
Large maps (e.g., *The Russian Campaign* at 43×32 hexes, or small-screen/interactive consumers) should not have to emit every off-screen tree or unreadable 2px hex label:
- **`viewRect` (World/Map Coordinates):** `RenderOptions.viewRect?: { minX: number; minY: number; maxX: number; maxY: number }` specifies the visible region in world/map coordinates (decoupled from screen DPI/CSS transforms). `RenderGraph` is built once per map edit; `renderSvg` culls hexes, regions, scatter points, paths, and labels against `viewRect` (expanded by a small bleed margin so strokes/filters at edges never pop).
- **Intelligent LOD (`detail` / `renderedHexPx`):**
  - `detail?: 'auto' | 'overview' | 'operational' | 'tactical'` (default `'auto'`).
  - When `'auto'`, derived from `renderedHexPx` (approximate on-screen hex radius in pixels, defaulting to `hexSize`):
    - **`overview` (`< 16px`):** Omit hex coordinates, individual tree/building scatter, railroad sleepers, and minor badges; keep organic terrain washes, major rivers/rails, and major city labels.
    - **`operational` (`16–38px`):** Reduced scatter density, clean coordinates, full rivers/rails, all city labels.
    - **`tactical` (`>= 38px`):** Full scatter density, scalloped woodlines, railroad sleepers, river bank ripples, setup badges, all labels and map furniture.

**As built (Phase 2.3):**

| Layer | `overview` | `operational` | `tactical` |
|---|---|---|---|
| Washes, rivers, roads, rails, grid, title, compass | ✓ | ✓ | ✓ |
| City symbols | ✓ (plain dots instead of buildings) | ✓ | ✓ |
| City labels | major and victory cities, enlarged | all | all |
| Hex coordinates, river names | – | ✓ | ✓ |
| Scatter | – | 60%, a subset of the full scatter | ✓ |
| Scalloped woodlines, sleepers, `fine` strokes (bank ripples, glints) | – | – | ✓ |
| Setup badges, names of defense lines and other overlays | – | – | ✓ |
| Names of seas, marshes, mountains, forests | regions of 12+ hexes, enlarged | all | all |
| Map labels (label-only features) | ✓ (enlarged) | ✓ | ✓ |
| Landmarks (e.g. oil derricks) | ✓ (named only if `victory`/`objective`) | ✓ | ✓ |

- **Per-layer breakpoints (Phase 3.3):** with `detail: 'auto'`, `StylePack.minHexPx` (`LayerBreakpoints`) lets a pack switch individual layers on from their own on-screen hex radius, like CSS breakpoints, instead of only at the three preset boundaries. Each field defaults to where its preset level begins, so packs without it render exactly as in the table:

  | Field | Default | Layers |
  |---|---|---|
  | `coords` | 16 | Hex coordinates |
  | `scatter` | 16 | Scatter (60% below 38 px, full from 38 px) |
  | `sleepers` | 38 | Sleepers, bank ripples, scalloped woodlines (`fine`) |
  | `badges` | 38 | Setup badges |

  Names do not depend on these: default CSS rules on the map's `zoom-` class enlarge or hide them, and a pack or map can override those. See [label-css-design.md](label-css-design.md). An explicit `'overview' | 'operational' | 'tactical'` ignores `minHexPx` and forces that preset.
- Maps do not say which rivers and railroads are major, so the overview keeps all of them.
- Seas and lakes (terrain bound to the pack's `water` recipe) are named in italic `waterLabelColor` with wide tracking; other landscapes in muted italic. Map labels follow a smoothed `<textPath>` through their line of hexes, always lettered left to right.
- A recipe's `connectsTo` (e.g. `river: { connectsTo: ['water'] }` in the built-in packs) runs a line traced hex by hex on to the shore of an adjacent area of those recipes when the line ends beside one without an explicit `startEdge`/`endEdge`. With several such neighbors, it takes the one most nearly straight ahead.
- The bleed margin around `viewRect` is 1.5 × `hexSize`. Culling only leaves things out: everything that remains is identical to the full map, so panning is seamless.

The interfaces below are abridged; `renderer/src/types.ts` is authoritative, in particular for the fields of `TerrainVisualRecipe`.

```typescript
export interface WorldRect {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export type DetailLevel = 'auto' | 'overview' | 'operational' | 'tactical';

export interface RenderOptions {
  hexSize?: number;
  seed?: number;
  terrainMap?: Record<string, string>;
  viewRect?: WorldRect;
  detail?: DetailLevel;
  renderedHexPx?: number;
  css?: string;                    // the map's own, after the pack's
  margin?: SheetMargin;            // top, right, bottom, left, in hundredths of a hex
}

export interface StylePack {
  id: string;
  name: string;
  seed?: number;

  substrate: {
    background: string;
    landFill: string;
    landStroke?: string;
    paperGrainOpacity?: number;    // 0..1 SVG feTurbulence grain
    vignette?: boolean;
    neatline?: 'none' | 'single' | 'double';
  };

  geometry: {
    regionNoiseLowAmp: number;     // fraction of hexSize (e.g. 0.16)
    regionNoiseMedAmp: number;     // fraction of hexSize (e.g. 0.05)
    regionSmoothing: number;       // Chaikin passes (1..2)
    hexPathRelaxation: number;     // 0 = rigid centers, 1 = full hexside-clamped relaxation
    hexPathEdgeMargin: number;     // vertex avoidance clamp t in [m, 1-m], default 0.22
    riverRelaxation: number;       // 0..1 vertex relaxation
    riverMeanderAmp: number;       // fraction of hexSize (e.g. 0.16)
    hexPathMeanderAmp?: number;    // fraction of hexSize (e.g. 0.09), default 0
    pointJitter?: number;          // fraction of hexSize (e.g. 0.1), default 0, at most 0.2
    pinSettlements?: boolean;      // run roads and rails exactly through settlements, default true
  };

  terrain: Record<string, TerrainVisualRecipe>; // colors, fill style, scatter density, optional texture
  terrainAliases?: Record<string, string>;

  grid: {
    mode: 'full' | 'ticks' | 'dots' | 'none';
    stroke: string;
    strokeWidth: number;
    opacity: number;
    showCoords: boolean;
    coordFont: string;
    coordOpacity: number;
  };

  typography: {
    titleFont: string;
    labelFont: string;
    labelHaloColor: string;
    labelHaloWidth: number;
  };

  furniture: {
    showTitle: boolean;
    showCompass: boolean;
    titleStyle?: 'cartouche' | 'banner';
    accentColor: string;           // victory stars and compass needle
  };

  /** Optional plugin hooks for injecting custom SVG <defs> or custom layer markup. */
  plugins?: StylePackPlugin[];
}
```

### Initial Built-In Style Packs
1. **`watercolor`** — Hand-Drawn Watercolor & Ink (parchment grain, pigment-bleed `feDisplacementMap`, scalloped organic woodlines, sunlit/shadowed region-wide tree canopies, 3-layer meandering rivers, sleeper-tied ink railroads, subtle sepia hex grid).
2. **`topographic`** — 19th-Century Engraved Topographic / Woodcut (double-neatline ivory stock, cross-hatched + stippled forests with woodcut conifers, engraved rivers with bank ripples, surveyor roads & tick-marked rails, corner-tick hex grid).
3. **`classic`** — Classic Operational Wargame (clean buff/olive palette, crisp high-legibility cased roads & alternating-dash rails, clear fortification bands, bold sans-serif haloed labels, crisp hex grid & `XXYY` coordinates).

---

## 5. Package Structure & Public API

Replace the old D3 stub in `renderer/` with a clean, zero-D3 TypeScript package:

```text
renderer/
├── docs/
│   └── design.md                  # This document
├── src/
│   ├── index.ts                   # Public API exports
│   ├── types.ts                   # RenderGraph, StylePack, RenderOptions
│   ├── prng.ts                    # FNV-1a hash + Mulberry32 PRNG
│   ├── noise.ts                   # Deterministic 2D value/simplex fBM noise
│   ├── polygon.ts                 # Ring area, bounds, containment & distance
│   ├── render-graph.ts            # Stage 1: MapModel -> RenderGraph
│   ├── organic-geometry.ts        # Stage 2: Dualistic paths, anti-circle regions, scatter
│   ├── svg-renderer.ts            # Stage 3: composites the layers into an SVG string
│   ├── render-context.ts          # Detail levels, sheet layout, culling
│   ├── terrain-binding.ts         # Terrain key -> recipe lookup
│   ├── path-topology.ts           # Junctions and shared track
│   ├── label-placement.ts         # River names along curves
│   ├── label-css.ts               # Classes, unit and default rules of names and symbols
│   ├── stylesheet.ts              # CSS of pack and map, and what it may not contain
│   ├── furniture.ts               # Neatline, title, compass
│   ├── glyphs.ts                  # Trees, peaks, buildings, badges, compass rose
│   ├── svg-defs.ts                # Filters, gradients, patterns
│   ├── svg.ts                     # Escaped SVG element builder
│   ├── own-value.ts               # Safe lookup of user-supplied keys
│   ├── style-packs/
│   │   ├── aliases.ts             # Terrain synonyms shared by the packs
│   │   ├── watercolor.ts
│   │   ├── topographic.ts
│   │   ├── classic.ts
│   │   └── index.ts
│   └── *.test.ts                  # Co-located Vitest unit & invariant tests
└── demo/
    ├── main.ts, index.html        # Vite playground: `npm run demo -w renderer`
    └── playground.ts              # Settings -> style pack
```

### Public API (`@hexmap/renderer`)
```typescript
export function buildRenderGraph(model: MapModel, options?: { hexSize?: number }): RenderGraph;
export function renderSvg(source: MapModel | RenderGraph, style?: StylePack | string, options?: RenderOptions): string;
export function createStylePack(base: StylePack | string, overrides: DeepPartial<StylePack>): StylePack;
export { STYLE_PACKS, watercolorStyle, topographicStyle, classicStyle };
```

---

## 6. Phased TDD Implementation Plan

### Phase 2.1: Core Edge-Terminal Extension & Renderer Scaffold — ✅ Done
- **Core / RFC (TDD):** Support optional leading/trailing edge atoms on hex paths (`1702/NW - 1702 - ... - 3003/NE`) in `core/src/hexpath/hex-path.ts`, update `battle-for-moscow.hexmap.yaml` with real border rail exits, and document in `rfc/src/06-hexpath.md`.
- **Renderer cleanup:** Remove obsolete `renderer/.eslintrc.cjs`, `renderer/.eslintignore`, `renderer/package-lock.json`, and `d3` dependency; add `@hexmap/canvas` workspace dependency.
- **Stage 1 (`render-graph.ts`):** Unit tests for half-edge region merging (single hex, multi-hex, holes), river edge chaining, hex path extraction with border exits, and modifier/setup extraction.

### Phase 2.2: Organic Geometry & Invariant Tests — ✅ Done
- **`prng.ts` & `noise.ts`:** Determinism and range/continuity unit tests.
- **`organic-geometry.ts` (TDD with geometric invariant tests):**
  - *Dualistic Hex Path Invariant:* Every relaxed crossing point lies on its shared hexside with $t \in [0.22, 0.78]$ and minimum distance $> 0.20 R$ from all hex vertices.
  - *Dualistic River Invariant:* Every relaxed river vertex stays within $\le 0.25 R$ of its original vertex.
  - *Anti-Circle Region Invariant:* Single-hex and multi-hex regions have non-constant radial variance (not circular) while staying within the clamped boundary corridor.
  - *Region Scatter Invariant:* Scatter points cross interior hex boundaries smoothly and all points lie inside the smoothed region polygon.

### Phase 2.3: SVG Emitter & 3 Built-In Style Packs — ✅ Done
- Implement `svg-renderer.ts` and the 3 built-in style packs (`watercolor`, `topographic`, `classic`) + `createStylePack()` deep-merge helper.
- Add structural SVG tests (valid XML, deterministic output for same seed, presence of expected layers, border exit clipping).

### Phase 2.4: Interactive Playground (`renderer/demo/`) — ✅ Done
- Lightweight Vite app: switch between canonical maps (`battle-for-moscow.hexmap.yaml`, `russian-campaign.hexmap.yaml`), switch Style Packs, tweak live knobs (noise amplitude, path relaxation, grid mode/opacity, seed), and export SVG or PNG in one click.

---

## 7. Decisions Resolved

1. **Border-exit syntax:** Explicit form (`1702/NW - 1702 - 1801 ...`) is the canonical default; shorter form (`1702/NW - 1801 ...`) is also supported when unambiguous.
2. **Bitmap texture patches:** Supported as an optional `texture` field on `TerrainVisualRecipe` inside Style Packs; built-in packs remain 100% self-contained procedural SVG by default.
3. **Viewport culling & LOD:** `viewRect` in world/map coordinates + intelligent `detail` (`auto | overview | operational | tactical`) driven by `renderedHexPx`.
4. **Scope:** Build `@hexmap/renderer` + standalone playground first (Phases 2.1–2.4), then integrate into `editor/` in Phase 3.

---

## 8. Phase 2.5: Visual Polish (Post-Preview Review) — Implemented, Awaiting Visual Review

Feedback from reviewing the first `Battle for Moscow` renders:

1. **Jittered point centers + occupied-hex path anchoring:** Deterministically jitter settlement/fort/point-feature centers slightly off the exact geometric hex center, and route hex paths (roads, railroads) through that jittered center whenever a hex contains a settlement/point feature (not just at rail junctions).
2. **Per-hex / per-edge parameter variation:** Modulate meander and path relaxation amplitudes per hex/edge (seeded noise around the style pack's base value) to break up symmetric, overly uniform curves.
3. **Softer, style-authentic region & river edges:** Reduce conspicuous hard dark outlines—especially in `watercolor`, try either no outline, a slightly more opaque pigment-pooling edge in the same hue as the fill, or a very light ink contour that the watercolor wash bleeds outside of.
4. **Expressive fortification boundaries:** Replace plain dashed grey blobs with a more cartographic treatment (e.g., randomized castellated / crenellated trench perimeter or earthwork hachure ticks).
5. **More distinct terrain texture fills:** Increase contrast and pattern diversity between terrain fills so each terrain reads unmistakably at a glance.

**As built:**

1. **Anchors.** `jitterPoint` moves a settlement by 50–100% of `geometry.pointJitter` (at most 0.2 R), keyed on `(seed, locationId)`; upward moves are halved to stay clear of the coordinates. `RenderContext.points` holds the resulting positions, while the `RenderGraph` stays independent of style. `HexPathOptions.pinnedAnchors` takes exact points by hex ID and overrides `pinnedHexIds`, which still pins hex centers.
   - Setup badges and vertex features are not jittered. A badge sharing a hex with a settlement moves along with it.
   - Rail junctions without a settlement stay pinned at the exact hex center.
   - Waterways traced hex by hex are not drawn to settlements, because towns lie beside rivers.
   - `pinSettlements: false` releases through lines, except at junctions.
2. **Variation.** Each hex, edge and vertex scales its relaxation and meander by a seeded factor in [0.55, 1.45]. The result is capped at the knob's documented limit, so all invariants hold as before. Pinned hexes keep their full freedom, which they need to pass the anchor smoothly. Relaxation has nothing to vary on a run that is straight already, so hex paths gained a meander of their own (`geometry.hexPathMeanderAmp`, `HexPathOptions.meander`, default 0).
3. **Edges.** Watercolor areas have no `stroke`; two translucent `under` strokes in the hue of the fill imitate pooled pigment. `bleed` now applies to all strokes of a line, so the washes of a river shift together. The other packs use thinner outlines with `strokeOpacity`.
4. **Fortifications.** `outline: 'smooth' | 'scalloped' | 'castellated'` replaces `scalloped` in `TerrainVisualRecipe`; `RegionOptions` accepts both. Merlons vary in width and height, with an occasional bastion, and stay within the same corridor as other outlines. They carry meaning, so they are drawn at every level of detail.
5. **Patterns.** Added `canopy`, `waves`, `contours`, `hachures` and `stipple`, and redrew `marsh` as tufts of reeds. In every pack, each landscape terrain has a pattern and fill of its own. `patternStroke` sets the ink of a pattern independently of the outline.
