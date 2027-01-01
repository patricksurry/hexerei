# Editing Improvements Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Calibration that starts itself, short HexPaths for clicked features, and the everyday controls in a toolbar on the map.

**Architecture:** `HexPath.simplify()` in core shortens a path and proves the result by resolving it. The editor decides from the terrain whether separate atoms may be joined, and uses it for clicks and for a new Edit menu. `useUnderlay` says which corner of the scan to look at, and `MapStage` moves there. The compare modes go; X-Ray is the one `xray` view setting.

**Spec:** [editor/docs/editing-improvements-design.md](../editing-improvements-design.md)

## Global Constraints

- HexPath strings are built only by `resolve() -> modify segments -> serialize()`.
- A shortened path has the same atoms in the same order, type, exits and inline labels, or the text stays as it was. Save never changes the text.
- Separate atoms are joined only in runs of three or more, and never for hex path terrain or hexes without a terrain (a label may run along them).
- TDD; `npm run hygiene` passes; the new core code is checked with mutation testing.

## Review Focus

1. Clicking on a feature that uses `fill` keeps the hexes inside it. (Today it drops them.) Task 2.
2. An `at:` written as a YAML block (`at: >`) is still valid YAML after an edit. (Today it is not.) Task 2.
3. Undoing the loading of a scan while calibrating does not leave an empty stage. Task 4.
4. An image the browser cannot show ends calibration with a message, rather than an empty stage. Task 4.
5. L still toggles Labels+ right after the opacity slider was used. Task 3.

## Task 1: `HexPath.simplify`

**Files:** `core/src/hexpath/hex-path.ts`, `hex-path.test.ts`

**Produces:** `simplify(path: string, options?: { joinable?: boolean }): string`. Throws on an invalid path, as `resolve` does.

- [ ] Tests first:
  - `0101 - 0102 - 0103 - 0104` -> `0101 - 0104`; a bend keeps its corner; a chain of hexsides is shortened.
  - labelled atoms and exits are kept: `0101/N - 0101 - 0102 - 0103[X] - 0104 - 0105 - 0105/S`.
  - separate atoms: unchanged by default; with `joinable`, three in a row are joined, two are not; an existing connected path is not split.
  - returned exactly as given: `@all`, `include`/`exclude`, `close`/`fill`, relative steps, vertices, and anything with no atom to drop (`0101  0103`).
  - property: for random paths of hexes and of hexsides, `simplify` keeps `items`, `path`, `type`, `segmentExits` and `atomLabels` (and `segments` unless `joinable`), and simplifying twice changes nothing more.
- [ ] Implement. `reach(atoms, from)` is the furthest atom whose route from `from` is exactly the atoms between, stopping at a labelled one. A leg of a route is itself a shortest route, so the search ends once a route's length differs.
- [ ] Mutation test the new lines; commit `feat(core): shorten HexPaths without changing what they name`.

## Task 2: Short paths for clicks, and Simplify Paths

**Files:** `renderer/src/index.ts`, `render-graph.ts` (export `hexTerrainRole`), `editor/src/lib/yaml-mutations.ts`, `hooks/use-map-editing.ts`, new `components/edit-menu.tsx`, `components/workspace.tsx`; tests in `yaml-mutations.test.ts`, `app.test.tsx`

**Produces:** `editFeatureAt(source, model, index, atom, mode)` (the model replaces the HexPath); `simplifyPaths(source: string, model: MapModel): { source: string; count: number }`.

- [ ] Tests first: a clicked run of forest hexes is joined; separate road hexes are not, and neither are those with no terrain yet; hexsides are; Review Focus 1 and 2; `simplifyPaths` counts, keeps comments, skips `@all`, broken and block-style exceptions without harm; Simplify Paths is one undo step, reports `Simplified 2 paths` or `No paths to shorten`, and is disabled while the YAML has errors.
- [ ] Implement; commit `feat(editor): write short paths, and simplify them on request`.

## Task 3: Toolbar

**Files:** new `components/stage-toolbar.tsx`; `map-stage.tsx`, `workspace.tsx`, `underlay-menu.tsx`, `view-menu.tsx`, `lib/session.ts`, `lib/keys.ts`, `styles.css`; tests beside them

**Produces:** `MapStageProps.toolbar?: ReactNode`; `ViewSettings { xray, detail, opacity }`. `CompareMode` and the swipe curtain are removed, with their tests.

- [ ] Tests first: opacity slider only with a scan, and it works in X-Ray; the X-Ray button and the style list switch the same thing; Labels+ on the toolbar; menus no longer have them; a stored session with `compare: 'swipe'` opens in normal view; Review Focus 5.
- [ ] Implement; commit `feat(editor): put opacity, X-Ray and Labels+ on the map`.

## Task 4: Calibration starts itself

**Files:** `lib/map-geometry.ts`, `hooks/use-underlay.ts`, `map-stage.tsx`, `workspace.tsx`; tests beside them

**Produces:**

    interface ScanFocus { corner: 'top-left' | 'bottom-right'; at: Point; width: number }   // world units
    focusView(sheet: WorldRect, stage: Size, focus: ScanFocus, margin?: number): StageView
    MapStageProps.focus?: ScanFocus

- [ ] Tests first: loading starts calibration, and does not for a scan the YAML has anchors for; the map, selection, labels and toolbar are hidden and the marks are not; the view goes to the top left, then the bottom right, and is fitted at the end; panning is not undone by a redraw; the label box suggests 1701, then 3010; Escape and Cancel stop it; Review Focus 3 and 4.
- [ ] Implement; commit `feat(editor): calibrate a scan as soon as it is loaded`.

## Task 5: Docs and Chrome check

- [ ] README, `design-v2.md`, `file-workflow-design.md`, `map-extensions-design.md`.
- [ ] In real Chrome: load a scan, calibrate, trace a river and a forest, use the toolbar, simplify, undo, save, reload.
- [ ] Full tests, types, hygiene, build; final review.
