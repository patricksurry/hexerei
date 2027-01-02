# Styling labels with CSS

**Status:** Draft, for approval. Follows
[editing-improvements-design.md](../../editor/docs/editing-improvements-design.md#input-for-the-label-design).

## Goal

Make a map's lettering match its original, with real CSS and no language of our own. The test is the
Battle for Moscow scan: names beside their cities with a few nudged, defense lines reading upward in
italic, and free text such as the title.

## What it looks like

```yaml
extensions:
  hexerei:
    style:
      pack: classic
      margin: [0, 0, 0, 150]        # room for text left of the map: top, right, bottom, left
      css: |
        .terrain-city      { font-weight: 700; text-anchor: start; transform: translate(16px, 22px) }
        .terrain-major_city { text-transform: uppercase; text-anchor: start; transform: translate(34px, -3px) }
        .hex-2201, .hex-2203 { text-anchor: middle; transform: translate(0, -14px) }
        .hex-3005          { text-anchor: end; transform: translate(-12px, 26px) }
        .terrain-fortification { font-style: italic; text-anchor: end; transform: translate(6px, -250px) rotate(-90deg) }
        #map-title         { font: 700 76px Helvetica; text-anchor: start; transform: translate(-88px, 40px) rotate(-90deg) }
features:
  - { id: map-title, at: "1710", label: MOSCOW }   # free text: a label with no terrain
```

These values come from a trial in Chrome, which put nearly every label within a few hundredths of a
hex of the scan.

## How it works

**Units and origin.** Each label is drawn at its hex center, in a group scaled so that `1px` is 1/100
of a hex, flat side to flat side. So `translate(50px, 0)` moves half a hex, whatever the zoom.
A name along a river starts from the spot and angle the renderer chose for it. A name that bends along
a line of hexes keeps its curve; CSS changes its lettering.

**Selectors.**

| Selector | Matches |
| --- | --- |
| `.label` | Every label |
| `.place`, `.area`, `.river`, `.text` | Cities and landmarks; forests, seas and defense lines; rivers; free text |
| `.terrain-city` | By terrain key |
| `.tag-objective` | By tag |
| `.hex-1804` | By the hex it is anchored to. Punctuation becomes `-`, as in `.hex-03-04` |
| `#smolensk` | By the feature's `id`. With several inline labels, all of them |

**Order.** Built-in defaults, then the pack's `css`, then the map's. Later rules win as in any
stylesheet. Default positions are CSS too, so one `transform` replaces them. Without any CSS the maps
look as they do now.

**Overview zoom.** Labels are drawn twice as large there. The whole label is scaled, offset included,
so it stays clear of its city.

**Free text.** A feature with a label, a hex and no terrain, as the format already allows. `margin`
makes the sheet larger, in the same units, so text beside the map is not cut off.

## Safety

- The editor draws the map in a shadow root, so a map's CSS cannot restyle the editor, nor the reverse.
- A stylesheet may not load anything. `@import`, `@font-face`, `url()`, `image-set()` and backslash
  escapes are refused, with a message on that line, and the map is drawn without its CSS.
- Fonts are those on the reader's computer, so give fallbacks.

## Exports

- PNG uses the browser, and the trial came out right.
- SVG carries the stylesheet. Browsers draw it as the editor does. `rsvg-convert` also does, but only
  if labels have no `transform` attribute, which is why defaults are CSS. Inkscape is untested.

## Approaches considered

| Approach | Verdict |
| --- | --- |
| Our own keys (`offset`, `rotate`, `align`) | A second language to learn, document and extend. |
| A `style:` on each feature | Real CSS, but every city repeats it, and packs cannot share it. |
| Turn the CSS into attributes ourselves | Works in every viewer, but we would be writing a CSS engine. |
| **A stylesheet over anchored labels (chosen)** | The browser does the work. |

## Not now

- CSS for terrain, rivers and roads. Nothing stops a rule from reaching them, but only the label
  selectors above are promised to stay.
- Dragging labels on the map to write the CSS, which would be the natural next step.
- CSS completion and checking in the YAML pane, and text on several lines.
