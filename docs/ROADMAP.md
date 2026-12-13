# Hexerei Roadmap

**Last Updated:** 2026-12-12  
**Goal:** Build a portable, human-friendly wargame map format (`.hexmap.yaml`) paired with a first-class, flexible rendering engine capable of producing hand-drawn, hand-painted, and procedural map styles (not just flat geometric hexagons).

---

## Guiding Principles

1. **Format is semantic, renderer is stylistic.** `.hexmap.yaml` describes *what* is on the map (hexes, terrain, rivers, roads, elevation, labels) with only lightweight advisory `style` hints. Rich visual art direction lives in pluggable Renderer Style Packs.
2. **Renderer is a first-class package (`@hexmap/renderer`).** Rendering should work standalone (visual playground, CLI SVG/PNG export, browser games) and be consumed by `editor/`—not buried inside `editor/`.
3. **Editor is frozen for feature polish** until the rendering engine is proven; only touch `editor/` to keep it compatible with `@hexmap/core` and to wire in `@hexmap/renderer`.
4. **CV auto-import is parked.** Full computer-vision extraction from scanned maps is high-effort and brittle. `importer/` is archived as an experiment; future map digitization will favor a lightweight editor tracing workflow (background image + 3-point grid alignment).

---

## Phase 0: Cleanup & Hygiene

Clear clutter and get all automated checks green before building new features.

- [x] Archive `importer/` under `experiments/importer/` (or mark experimental in root README).
- [x] Remove legacy ESLint/Prettier configs (`.eslintrc.cjs`, `.eslintignore`, `.prettierrc.cjs`, `.prettierignore`) and unused devDependencies now that Biome is the linter/formatter.
- [x] Delete stray/stale files (`patch.md`, `temp.md`, `report/`, old monolithic `docs/hexmap-format-rfc.md`).
- [ ] Consolidate `maps/definitions/` to canonical showcase maps (`battle-for-moscow.hexmap.yaml`, `russian-campaign.hexmap.yaml`, plus a compact `kitchen-sink.hexmap.yaml` test card).
- [x] Update root `README.md` to reflect Biome, current package structure, and roadmap.
- [x] Fix all Biome errors/warnings so `npm run hygiene` and `npm test` both pass cleanly.

---

## Phase 1: Format v1.0 & Core Terrain Alignment

Lock down the RFC, JSON Schema, and `@hexmap/core` data model so the renderer builds on a stable contract.

- [x] Resolve RFC/Schema alignment in `@hexmap/core`, `@hexmap/canvas`, and `editor/`:
  - Standardize `terrain.*.path: boolean` and `terrain.*.modifier: boolean` (matching `rfc/hexmap.schema.json`) and rename `georef` → `georeference`.
  - Keep backward-compatible read fallback for legacy `properties.path: true`.
- [x] Enforce RFC terrain key validation (`^[a-z][a-z0-9_]*$`) in `@hexmap/core` (`isValidTerrainKey` + `HexMapDocument.setTerrainType`) and `editor/` Inspector.
- [x] Align canonical sample maps (`battle-for-moscow.hexmap.yaml`, `russian-campaign.hexmap.yaml`) to validate cleanly against `rfc/hexmap.schema.json`.
- [ ] Optional RFC follow-ups: review 5-value `side` enum simplification, multi-board collections, and variable-width label formats.

---

## Phase 2: Stylized Rendering Exploration & `@hexmap/renderer`

Validate how far procedural SVG (and optional Canvas 2D) can go before committing to a full architecture.

### 2A. Style Exploration & Mocks (Spike)
- [x] Curate a reference set of wargame map styles (hand-drawn ink, watercolor/parchment, classic Avalon Hill/GDW, modern Euro/tactical, woodcut/engraved) in [maps/images/STYLE-REFERENCES.md](../maps/images/STYLE-REFERENCES.md).
- [x] Build 2–3 standalone one-off SVG mocks rendering *Battle for Moscow* (or the kitchen-sink map) using procedural building blocks (e.g., `roughjs`, `simplex-noise`, `polygon-clipping`, SVG `feTurbulence`/`feDisplacementMap` filters, procedural tree/building scatter) to test visual ceiling and performance.

### 2B. `@hexmap/renderer` Architecture & Playground
- [x] Replace the orphaned D3 stub in `renderer/` with a clean, standalone `@hexmap/renderer` package + lightweight Vite playground (pick map, switch style pack, tweak seed/layers, export SVG/PNG).
- [x] **Topological Render Graph (world-space, pure TS):**
  - Dissolve adjacent hexes sharing a terrain type into merged polygons (outer rings + holes).
  - Extract connected edge chains (rivers, cliffs, coastlines) and path polylines (roads, railroads) with junction/crossing metadata.
  - Deterministic seeded PRNG keyed on canonical hex/edge/feature IDs.
- [x] **Geometric Perturbation & Procedural Primitives:**
  - Seeded noisy edges shared cleanly across neighboring hexes.
  - Smooth spline curves for roads, railroads (with sleepers), and rivers.
  - Procedural terrain fills, stamps/scatter (trees, buildings, reeds, hachures), and seamless patch clipping.
  - Subtle configurable hex grid overlay + haloed/legible coordinate and feature labels.
- [x] Ship at least 2 contrasting Style Packs (`watercolor`, `topographic` and `classic`).

---

## Phase 3: Reconnect to Editor & Future Work

- [ ] Integrate `@hexmap/renderer` into `editor/` with a Schematic / Styled view toggle and one-click SVG/PNG export.
- [ ] Terrain Library & re-theming workflow ([2026-04-11-terrain-vocab-and-library-design.md](./plans/2026-04-11-terrain-vocab-and-library-design.md)).
- [ ] (Optional) Lightweight map tracing in `editor/` (background scan + 3-point grid alignment) as a pragmatic alternative to full CV auto-import.
- [ ] (Future) Counters, game state notation, and browser gameplay/AI integration.
