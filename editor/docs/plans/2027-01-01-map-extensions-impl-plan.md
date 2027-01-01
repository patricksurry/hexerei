# Map Extensions Implementation Plan

**Goal:** Keep the scan reference, its calibration and the map's style in `extensions.hexerei`, as the only copy.

**Architecture:** `lib/map-extension.ts` reads the block from the YAML AST and writes it with small text edits. A hook reads it from the draft on every change, so controls never lag. The underlay and view menus edit the draft through it; the session keeps only the image and ways of looking.

**Spec:** [editor/docs/map-extensions-design.md](../map-extensions-design.md)

## Constraints

- Comments, unknown keys and formatting outside the changed values survive every write.
- Opening a map writes nothing. Nothing is written while the YAML does not parse.
- Only values that differ from the pack's defaults are written. Pixels are rounded to 0.1.
- The calibration JSON is removed entirely. TDD; `npm run hygiene` passes.

## Review Focus

1. A label with leading zeros, written unquoted (`0101:`), still names hex 0101 and not 101.
2. Another tool's keys and the user's comments in or near the block survive calibrating, nudging and clearing.
3. `extensions: {}` or a one-line `hexerei: { ... }` block can still be edited.
4. Typing in the YAML does not redraw the map for an unchanged style.
5. Loading a scan, then undoing it, does not apply one scan's anchors to another.

## Task 1: Read and write the block

Create `lib/map-extension.ts` with tests; modify `lib/diagnostics.ts` to report its problems as warnings.

    interface MapExtension { underlay?: UnderlayHint; style: StyleHint; problems: ExtensionProblem[] }
    interface UnderlayHint { image?: string; anchors: AnchorRef[] }          // no anchors, or two
    interface AnchorRef { label: string; image: Point; range?: Range }
    interface StyleHint { pack?: BuiltInStyleId; knobs: Partial<StyleKnobs> }
    readMapExtension(root: unknown): MapExtension
    writeUnderlay(source: string, underlay: UnderlayHint | undefined): string
    writeStyle(source: string, pack: BuiltInStyleId, knobs: StyleKnobs): string

Tests: round trips; creates the block in a map without one; replaces only changed values; keeps comments and unknown keys; removes emptied parents on clear; flow maps; unquoted labels; each problem ignored and reported on its line, including an anchor off the map.

## Task 2: Calibration and style from the YAML

- `lib/calibration-flow.ts`: anchors carry their label; finishing returns `anchors`, not a transform.
- `lib/calibration.ts`: drop the sidecar; add `transformFrom(anchors, centerOf)`.
- `hooks/use-map-extension.ts`: the block from the draft, the last good one while the YAML is broken, and `editable`; results keep their identity while equal.
- `hooks/use-underlay.ts`: derive the transform from the anchors; load, calibrate, nudge and clear write them. A stored scan whose name does not match `image` is treated as missing.
- `lib/session.ts`: `ScanState` is `{ image, name }`; `ViewSettings` is `{ xray, detail, compare, opacity }`.
- Menus: no calibration files; disabled while not editable; knobs disabled in X-Ray; sliders preview and write on release (the native `change` event).
- A note on the stage names a missing scan and loads it.

Tests in `app.test.tsx`: style and calibration appear in the YAML and undo; typing in the block changes the map; a slider writes once; a missing scan is named, then lines up once loaded; loading a different scan drops the anchors; clear removes the block; nothing is written on opening; X-Ray is not written; controls are disabled while the YAML is broken.

## Task 3: Docs and Chrome check

RFC example, README, both design docs; then calibrate, nudge, drag a slider, undo, save and reload in real Chrome.
