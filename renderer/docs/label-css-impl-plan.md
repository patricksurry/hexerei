# Label CSS Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan
> task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Style a map's lettering, and nudge its symbols, with real CSS from the pack and the map.

**Architecture:** `renderSvg` wraps each label and symbol in an anchored group (ours) around a classed
group (the author's) and writes one `<style>`: defaults, pack, map. What labels show at which zoom moves
from `DetailSettings` into the default rules. The editor reads `css` and `margin` from
`extensions.hexerei.style` and draws the map in a shadow root.

**Tech stack:** TypeScript, SVG, CSS, React, Vitest with jsdom. No new dependencies.

**Spec:** [label-css-design.md](label-css-design.md)

## Global constraints

- `1px` in a label's CSS is 1/100 of a hex, flat side to flat side: `√3 · hexSize / 100` world units.
- Default lettering is attributes on the author's group, never on `<text>`, where it would beat
  what CSS on the group passes down.
- Default positions are rules of exactly two classes. No `:where()`, `@layer` or `transform` attribute
  on the author's group.
- Without CSS, the maps look as they do now.
- AGENTS.md: TDD, `npm run hygiene`, no bare string constants for domain values.

## Decisions the design leaves open

- **Origin of a place:** where its symbol is drawn. Some packs set towns off the center of their hex,
  and the name should stay with its town.
- **Default positions** use a class made from the offset, `.label.at_0_38`, rather than the terrain: a
  terrain key can be in use for both hexes and corners, and an overlay's offset differs per region.
- **`hex-` class:** only where there is one hex to name. Names along a river or a line of hexes, and
  anything at a corner, have none.
- **A name shared by several features** (a river in two parts) is drawn once, with the ids and tags of all.
- **Curved names** do not take `scale: 2` on an overview, which would enlarge their curve. Their default
  font size is doubled instead.

## Review focus

- CSS containing `</style>`, `<`, `>` or `&`: shown to the CSS parser literally, never as markup.
- Ids, tags or terrain keys with spaces, quotes or non-Latin letters: a valid class, no broken markup.
- CSS being typed, with a brace still open: the map stays up, and the pack's look is unharmed.
- `margin` with the wrong number of values, or negative ones: a warning, and no margin.
- Style changes from the menus: `css` and `margin` in the YAML stay as they were.

## Tasks

### Task 1: Say in the graph which feature and hex a name belongs to

**Files:** `renderer/src/types.ts`, `renderer/src/render-graph.ts`, `renderer/src/render-graph.test.ts`

**Produces:** `interface FeatureRef { ids: string[]; tags: string[] }`;
`RenderGraph.labelOwners: Record<terrain, Record<label, FeatureRef>>`; `RenderRegion.labelHexId: string`;
`RenderMapLabel` and `RenderPointFeature` gain `ids: string[]`; `RenderMapLabel` gains `tags: string[]`
and `hexId?: string`.

- [ ] Failing tests: a river in two features with one label has both ids and the union of their tags; an
  inline atom label has its feature's id; a region's `labelHexId` is the hex of `labelAnchor`; a map
  label at a corner has no `hexId`.
- [ ] Implement, run, commit.

### Task 2: Labels and symbols that CSS can reach

**Files:** create `renderer/src/label-css.ts` and its test; modify `svg-renderer.ts`, `svg.ts`,
`render-context.ts`, `types.ts` and `svg-renderer.test.ts`

**Produces:** `classToken(prefix, name): string`, `defaultCss(offsets): string` and
`type LabelRank = 1 | 2 | 3`.

- [ ] Failing tests: the structure and classes of each kind of name and of a symbol; names hidden at each
  level, as computed by `getComputedStyle`; a CSS rule on `.label.terrain-city` and on `.terrain-city
  text` reaching the text; a symbol drawn where it was before.
- [ ] Implement. Remove `minorLabels`, `labelScale`, `waterLabels`, `regionLabels` and
  `landscapeLabelMinHexes`. Tests that read `x` and `y` of a name read its position through a helper, and
  those that count names count the visible ones.
- [ ] Compare renderings of the Moscow map before and after in all three packs. Commit.

### Task 3: The stylesheet and the margin

**Files:** create `renderer/src/stylesheet.ts` and its test; modify `types.ts`, `render-context.ts`,
`furniture.ts`, `svg-renderer.ts`, `index.ts`

**Produces:** `findForbiddenCss(css): { text: string; index: number } | undefined`, exported;
`StylePack.css?: string`; `RenderOptions.css?: string`;
`RenderOptions.margin?: readonly [top, right, bottom, left]`.

- [ ] Failing tests: each forbidden construct is found, in any case; refused CSS is left out and the rest
  of the map drawn; order is defaults, pack, map; markup in CSS stays text; the margin grows the sheet by
  hundredths of a hex and leaves the title over the map.
- [ ] Implement, run, commit.

### Task 4: Draw the map in a shadow root

**Files:** `editor/src/components/map-stage.tsx`, its test, `editor/src/app.test.tsx`, `editor/src/styles.css`

- [ ] Failing test: the map's `<style>` is inside a shadow root of `.map-svg`. Tests that look inside the
  map go through that root.
- [ ] Implement, run, commit.

### Task 5: `css` and `margin` in the YAML

**Files:** `editor/src/lib/map-extension.ts`, `diagnostics.ts`, `editor/src/components/workspace.tsx`, tests

**Produces:** `StyleHint.css?: string`, `StyleHint.margin?: SheetMargin`.

- [ ] Failing tests: both are read; bad margins and forbidden CSS are warnings, the latter on its own
  line; `writeStyle` leaves both alone; the drawn map has the CSS and the larger sheet.
- [ ] Implement, run, commit.

### Task 6: The Moscow map, and the whole

**Files:** `maps/definitions/battle-for-moscow.hexmap.yaml`, `editor/public/maps/` copy if it is one,
`renderer/docs/design.md`, `editor/docs/map-extensions-design.md`

- [ ] Put the trial's CSS and free text in the map. Compare it with the scan in Chrome, on an overview and
  close up, and check PNG and SVG export.
- [ ] Update the docs. Full suite, types, hygiene, build. Review the whole branch. Commit.
