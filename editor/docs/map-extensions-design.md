# Map Extensions: Underlay Calibration and Style in the YAML

**Status:** Approved 2027-01-01
**Package:** `editor/`, with an example in `rfc/`
**Related:** [file-workflow-design.md](file-workflow-design.md), [RFC Extensibility](../../rfc/src/09-extensibility.md)

## Why

Which scan a map was traced from, how the two line up, and how the map is meant to look are facts
about the map. Other people, editors and agents want them, but today they sit in one browser.

This changes the earlier rule that no editor state goes in the YAML. The new rule: **what someone
else opening the file would want goes in the file; how I am viewing it right now stays in the
browser.**

## Format

```yaml
extensions:
  hexerei:
    underlay:
      image: ../images/battle-for-moscow-map-full.jpg
      anchors:            # hex center -> [x, y] pixel on the scan
        "1701": [212, 318]
        "3010": [3071, 2190]
    style:
      pack: watercolor
      river_meander: 0.2
```

- `image`: a path relative to the YAML file, or a bare file name.
- `anchors`: exactly two hexes, by their label on this map, with pixels from the image's top left.
- `style`: `pack`, `grid`, `region_noise`, `path_relaxation`, `river_meander` and `seed`. All are
  optional, and only values that differ from the pack's defaults are written. So `seed` appears only
  when someone chose one, to make that exact rendering reproducible.
- `style.css` and `style.margin`: see [label-css-design.md](../../renderer/docs/label-css-design.md).
  The menus never write them. They apply in X-Ray too, so that names can be compared with the scan.
- Everything is optional, and other tools may ignore it. Terrain meaning never goes here.

| In the YAML | In the browser |
|---|---|
| Image path, anchors | The image itself |
| Style pack, changed knobs, seed, grid | Opacity, X-Ray, detail level |
| | Unsaved draft, file handle |

## Behavior

- **One source of truth.** Style and calibration are read from the YAML and no longer stored in the
  session. The menus edit the YAML like any other map edit: the smallest text change, one undo step,
  marked unsaved until saved. Typing in the block changes the map in the same way.
- **Nothing is written on opening.** The block appears with the first change that needs it.
- **Loading a scan** writes `image`. Browsers reveal only the file's name, so a bare name is written,
  unless the current `image` already ends in that name; then its path and anchors are kept.
  Loading a differently named scan replaces the name and removes the anchors.
- **Calibrating** writes the two anchors. Nudges move the anchors' pixels, rounded to 0.1.
- **Sliders** preview while dragged and write once on release.
- **A map whose scan is not in this browser** shows "This map's scan is NAME" with a button to load
  it. Once loaded it lines up at once. Our editor cannot follow the path itself, since a web page
  may not open neighboring files; other editors can.
- **Clear** removes the `underlay` block and the stored image.
- **X-Ray** is a way of checking a map, not of presenting it, so choosing it stays in the browser.
  The knobs are disabled while it is on.
- **Problems**, such as an anchor that is not on the map, a count other than two or an unknown pack,
  are warnings on their line, and the bad value is ignored. While the YAML does not parse, the last
  good settings stay in effect and the controls that write to it are disabled.

## Removed

The calibration JSON file: Save Calibration, Load Calibration and the code behind them.

Calibrations already stored in a browser are not converted; those scans need their two clicks again.

## Approaches

| Approach | Trade-off |
|---|---|
| **Anchors in `extensions`, written automatically (chosen)** | Readable, editable by hand or by an agent, independent of the renderer. Style changes show up in diffs. |
| The current scale, rotation and offsets | No conversion, but they are in the renderer's internal units and could silently break. |
| Written only on a "Save to Map" command | Quieter diffs, but two copies to reconcile for settings that rarely change. |

## Left out

More than two anchors (for warped scans), custom terrain-to-style mappings, and opening the image
automatically in our editor.

## Builder's calls

- The block's types and parsing live in `editor/` until a second consumer needs them.
- The RFC's `hexerei_renderer` example becomes this `hexerei` block.

## Addition during the build

Before a write is kept, it is read back. If the YAML would not parse, the values would not read back
as meant, or anything outside them would change (for example where `extensions` is a list), the text
is left alone and the status bar says so.
