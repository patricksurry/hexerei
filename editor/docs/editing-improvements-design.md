# Editing Improvements: Calibration, Shorter Paths, Toolbar

**Status:** Approved 2027-01-01
**Package:** `editor/`, with path shortening in `core/`
**Related:** [map-extensions-design.md](map-extensions-design.md), [RFC HexPath](../../rfc/src/06-hexpath.md)

## Why

Tracing Battle for Moscow over its scan works, but three things get in the way: calibration has to be
found and started by hand, with the map in front of the scan; clicked features become long lists of
hexes and hexsides; and the controls used all the time while tracing are inside menus.

## Calibration

- Loading a scan starts calibration at once, unless the YAML already has anchors for that scan.
- While calibrating, only the scan is shown: no map, selection or coordinate labels. The marks for
  the chosen spots stay.
- The view moves to the scan's top left corner, showing about a third of its width. Once the first
  hex is confirmed it moves to the bottom right. Panning and zooming work throughout.
- The label box suggests the map's hex nearest that corner, selected so that typing replaces it. It is
  only a suggestion: scans are often cropped (this one cuts through 1701), and any two hexes that are
  far apart will do.
- When done, the map returns over the scan and the whole map is fitted. Cancel, or Escape, does the
  same and leaves the scan uncalibrated. **Calibrate (2-point)** in the menu starts it again.

## Shorter paths

`2804/NE 2803/S 2704/NE ...` (9 hexsides) becomes `2804/NE - 2601/NE`. In a trial on Battle for
Moscow the lists shrank from 805 to 490 characters.

- The result must resolve to the same atoms in the same order, with the same type, exits and inline
  labels. This is checked by resolving it; otherwise the text stays as it was.
- A connected path drops each waypoint that the route passes through anyway.
- Separate atoms are joined only in runs of three or more, and only where that cannot change the
  drawing. Separate hexes of a road or railroad are never joined, as that would connect them.
- Atoms are not reordered, and `fill` is not introduced.
- Hexsides too far apart for the route search (somewhere past 8 columns) are an error, shown as a
  problem. The far end used to be dropped without a word.

It is applied in two places:

1. An edit made by clicking on the map writes the short form of that one feature.
2. **Simplify Paths**, in a new **Edit** menu, does every feature as one undo step and reports how many
   changed. It skips paths that use `@` references, `include`, `exclude`, `close`, `fill` or relative
   steps, since those already say what the author meant.

Save never changes the text.

## Toolbar

A small bar at the bottom of the map, beside the zoom buttons:

    [ Scan ----o---- Map ]  [X-Ray]  [Labels+]            [+] [-] [Fit]

- The opacity slider appears only when there is a scan, and also works in X-Ray.
- X-Ray becomes one setting. Today it is both a style and a compare mode; the toolbar button and the
  style list will switch the same thing.
- The swipe curtain is removed, and with it the compare modes. Opacity and Labels+ move here from the
  menus. Nudges, Calibrate and Clear stay in the Underlay menu.
- A stored session that was in swipe mode opens in normal view.

## Approaches considered

| Approach | Verdict |
| --- | --- |
| Shorten on Save | Rewrites lines the author did not touch, just as they are written to disk. |
| Shorten on request only | Clicking would keep producing long lists. |
| **Shorten what is clicked, plus a command (chosen)** | Changes only what was asked for. |

## Not now

- Label styles, which get their own design next.
- Finding hexes in the scan automatically.

## Input for the label design

Decided: real CSS, in units of 1/100 of a hex's flat-to-flat width, measured from the hex center. Style
packs carry a stylesheet, and `extensions.hexerei.style.css` adds to it. Selectors are a feature's `id`,
its tags, its terrain and `.hex-1804`.

The test is to match these labels on the Battle for Moscow scan:

| Label | On the scan |
| --- | --- |
| Smolensk, Roslavl, Bryansk, Orel, Kaluga, Tula | Bold sans serif, starting to the right of the city |
| Tula; Kaluga | The same, nudged up; nudged down |
| Mozhaisk | To the right and well below |
| Ryazan | Ends to the left of the city, below it |
| Rzhev, Vyazma | Centered above the city |
| MOSCOW | Larger, in capitals |
| Vyazma, Mozhaisk and Moscow Defense Lines | Light italic, reading bottom to top, left of the column's center |
| "Battle for MOSCOW", copyright | Free text reading bottom to top, left of the map, in two sizes |
| "FIRE & MOVEMENT" | Free text, heavy italic, across several hexes |

Free text can be a feature with an `id`, a `label` and a hex to anchor it, and no terrain; the format
already allows this. Text outside the grid is moved there from its anchor hex.
