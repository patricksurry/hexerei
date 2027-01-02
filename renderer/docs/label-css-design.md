# Styling labels with CSS

**Status:** Built. Follows
[editing-improvements-design.md](../../editor/docs/editing-improvements-design.md#input-for-the-label-design).

## Goal

Make a map's lettering match its original, with real CSS and no language of our own. The test is the
Battle for Moscow scan: names beside their cities with a few nudged, defense lines reading upward in
italic, and free text such as the title.

The line between map and style: **features say what is where in the game, by hex; style says how it
looks and where in the hex it is drawn.** So nudging a city within its hex is style too, and is included.

## What it looks like

```yaml
extensions:
  hexerei:
    style:
      pack: classic
      margin: [0, 0, 0, 150]        # room for text left of the map: top, right, bottom, left
      css: |
        .label.terrain-city { font-weight: 700; text-anchor: start; transform: translate(16px, 22px) }
        .label.hex-2201     { text-anchor: middle; transform: translate(0, -14px) }
        .label.hex-3005     { text-anchor: end; transform: translate(-12px, 26px) }
        .label.terrain-fortification { font-style: italic; text-anchor: end; transform: translate(6px, -250px) rotate(-90deg) }
        .label.id-map-title { font: 700 76px Helvetica; text-anchor: start; transform: translate(-88px, 40px) rotate(-90deg) }
        .symbol.hex-1804    { transform: translate(4px, 6px) }
        .zoom-overview .label.terrain-city { display: none }
features:
  - { id: map-title, at: "1710", label: MOSCOW }   # free text: a label with no terrain
```

The label positions come from a trial in Chrome, which put nearly every label within a few hundredths
of a hex of the scan.

## How it works

**Structure.** Every styled thing has the same shape, whatever it is:

```html
<g transform="…">                                     <!-- hex center, 1px = 1/100 hex -->
  <g class="label terrain-city tag-victory hex-1804 id-smolensk rank-2">
    <text>Smolensk</text>
  </g>
</g>
```

The outer group is ours and sets the origin and unit. The inner one is the author's: CSS on it reaches
the text by inheritance, and `.terrain-city text` works as well. `1px` is 1/100 of a hex, flat side to
flat side, so `translate(50px, 0)` moves half a hex at any zoom.

Some things start from somewhere other than the center of a hex:

- Where a pack draws a town off center, the town and its name both start from where it is drawn.
- An area or defense line starts from its innermost hex, or the one named inline.
- A name along a river starts from the spot and angle the renderer chose for it.
- A name that bends along a line of hexes keeps its curve; CSS changes its lettering.

**Selectors.** One class says which part of a feature it is, and the others say which feature. Each
kind has its own prefix, so a terrain named `label` or a tag named `city` cannot clash.

| Selector         | Matches                                                                   |
| ---------------- | ------------------------------------------------------------------------- |
| `.label`         | Every name and piece of free text                                         |
| `.symbol`        | The drawing of a city or other point feature                              |
| `.terrain-city`  | By terrain key; `.terrain-none` for free text                             |
| `.tag-objective` | By tag                                                                    |
| `.hex-1804`      | By the hex it is in. Punctuation becomes `-`, as in `.hex-03-04`          |
| `.id-smolensk`   | By the feature's `id`                                                     |
| `.rank-1` to `3` | By importance, see below                                                  |

Names along a river or a line of hexes, and anything on a hexside or corner, are in no single hex and so
have no `.hex-` class; use `.id-`. A name that several features share is drawn once and has the ids and
tags of them all.

`id` is a class and not `#smolensk` because a feature's name and symbol are separate elements, and an
`id` may be used only once.

**Zoom.** The levels of detail are classes on the map: `.zoom-overview`, `.zoom-operational` and
`.zoom-tactical`. They work like CSS breakpoints, but by the size of a hex on screen, which `@media`
cannot see. What is now a table in the code becomes default rules that anyone can override:

```css
.zoom-overview .label          { scale: 2 }        /* offset included, so it stays clear of its city */
.zoom-overview .rank-2,
.zoom-overview .rank-3,
.zoom-operational .rank-3      { display: none }
```

Rank 1 is free text, major cities, victory places and large landscapes; 2 is other places and rivers; 3
is defense lines and other overlays. This replaces the `minorLabels` setting of style packs, and the part
of `badges` that hides names. Curved names have the class `.curved` and are not scaled, which would
enlarge their curve; their default font is larger on an overview instead.

Scatter and fine detail stay in code: leaving out thousands of trees, rather than hiding them, is what
keeps the overview fast.

**Order.** Defaults, then the pack's `css`, then the map's. Default lettering is written as SVG
attributes, which any rule beats. Default positions are rules of two classes, so to move
something, name its part too: `.label.hex-1804`, not `.hex-1804`. That also avoids moving the name and
the symbol together by accident. Without any CSS the maps look as they do now.

**Free text.** A feature with a label, a hex and no terrain, as the format already allows. `margin`
makes the sheet larger, in the same units, so text beside the map is not cut off.

**Nudged symbols.** Roads still run to where the city was. The nudge is for small corrections.

## Where this leads

The same pattern extends to the rest of the map, one part at a time, without changing the above:

| Part                          | Later                                                                  |
| ----------------------------- | ---------------------------------------------------------------------- |
| `.area.terrain-forest`        | `fill`, `stroke` and `opacity` of a region, such as outlined hexes     |
| `.line.terrain-river`         | `stroke` and `stroke-width` of rivers and roads                        |
| `.coord.hex-1804`, `.grid`    | Hex numbers and the grid                                               |
| `.title`, `.compass`          | The sheet around the map                                               |

The division would be: **paint is CSS, shape is the style pack.** Colors, widths and fonts suit CSS. How
a coast wobbles, where trees are scattered or how a road bends are calculations, and stay as pack
settings. Until a part is listed under Selectors, its elements may change without notice.

## Safety

- The editor draws the map in a shadow root, so a map's CSS cannot restyle the editor, nor the reverse.
- A stylesheet may not load anything. `@import`, `@font-face`, `url()`, `image-set()` and backslash
  escapes are refused, with a message on that line, and the map is drawn without its CSS.
- Fonts are those on the reader's computer, so give fallbacks.

## Exports

- PNG uses the browser, and the trial came out right.
- SVG carries the stylesheet and the current zoom class. Browsers draw it as the editor does.
- `rsvg-convert` was tested: it follows classes, positions and hiding, but not `scale`, so names on an
  exported overview would be half size there. It also ignores `:where()` and `@layer`, which is why the
  defaults do not use them. Inkscape is untested.

## Approaches considered

| Approach                                       | Verdict                                                         |
| ---------------------------------------------- | --------------------------------------------------------------- |
| Our own keys (`offset`, `rotate`, `align`)     | A second language to learn, document and extend.                |
| A `style:` on each feature                     | Real CSS, but every city repeats it, and packs cannot share it. |
| Turn the CSS into attributes ourselves         | Works in every viewer, but we would be writing a CSS engine.    |
| **A stylesheet over anchored parts (chosen)**  | The browser does the work.                                      |

## Not now

- The parts under "Where this leads".
- Dragging labels on the map to write the CSS, which would be the natural next step.
- CSS completion and checking in the YAML pane, and text on several lines.
