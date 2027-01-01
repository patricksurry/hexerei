# HexMap Editor (v2)

A format-forward editor for `.hexmap.yaml` maps: the YAML on the left, rendered live by
`@hexmap/renderer` on the right, with an optional reference scan underneath for tracing and
auditing. See [docs/design-v2.md](docs/design-v2.md) for the design and roadmap.

## Run it

From the root of the monorepo:

```bash
npm install --legacy-peer-deps   # the root lockfile needs it (Stryker's vitest peer range)
npm run dev -w editor            # http://localhost:5173
```

`npm test -w editor` runs the editor's tests; `npm run build -w editor` type-checks and builds.
The workspace packages resolve to their TypeScript sources, so nothing needs building first.

## Using it

- **YAML ↔ map.** Edit the YAML and the map redraws as you pause. Problems are underlined in the
  YAML and counted in the status bar. Put the cursor in a feature to highlight it on the map;
  click a hex to jump to the feature that sets it.
- **View.** Choose a style (Watercolor, Topographic, Classic, or X-Ray / Audit), a level of
  detail, a grid mode, and fine-tune the rest, in the **View** menu. Style, grid and knobs are saved
  with the map.
- **Files.** **File** has New, Open, Open Recent, Save, Save As, Revert, Export (SVG, PNG) and
  Examples. In Chrome and Edge, Save (Cmd/Ctrl+S) writes to the file you opened or dropped, and
  asks first if something else has changed it. Other browsers download a copy. A dot beside the
  file name marks unsaved changes.
- **Picking up where you left off.** The draft, scan image and view settings of each map are
  kept in this browser as you work, so Back, a reload or quitting loses nothing but undo history.
  **Open Recent** returns to other maps, saved or not. This
  does not follow you to another browser.
- **Reference scan.** Load (**Underlay** menu) or drop an image. The scan is then shown by itself:
  click the center of a hex near its top left corner and confirm its label, then do the same near
  the bottom right. Escape leaves it for later; **Calibrate (2-point)** starts again. The arrows in
  the menu nudge the scan.
- **On the map.** The bar at the bottom fades the map over the scan, and switches **X-Ray**, which
  flags dangling rails and rivers and unnamed settlements, and **Labels+** (`L`).
- **Short paths.** Clicking on the map writes `0101 - 0104` rather than every hex in between.
  **Edit > Simplify Paths** does the same for the whole map; it never changes what is drawn.
- **What the map remembers.** The scan's name, its two anchor hexes and the chosen style and knobs
  are written to `extensions.hexerei` in the YAML, where they can also be edited by hand; see
  [docs/map-extensions-design.md](docs/map-extensions-design.md). The image itself stays in this
  browser. A map whose scan is not here says which file to load, and lines it up.
- Drag to pan, scroll to zoom, **Fit** to see the whole map. The divider resizes or hides the
  YAML pane (arrow keys work when it has focus).

## Layout

- `src/lib/` — pure logic, tested without a browser: `diagnostics`, `calibration`,
  `calibration-flow`, `audit`, `styles`, `map-geometry`, `export-image`, `keys`, `sample-maps`,
  `session` and `session-store` (what is kept between visits), `map-files` (files on disk),
  `map-extension` (the `hexerei` block).
- `src/components/` — `workspace` (one map), `yaml-editor` (CodeMirror 6), `map-stage`,
  `stage-toolbar`, `calibration-prompt`, `title-bar`, `menu` and the File, Edit, View and Underlay
  menus, `pane-divider`.
- `src/hooks/` — `use-session` (the current map, autosave and file commands), and the document,
  underlay and editing state of a workspace.
