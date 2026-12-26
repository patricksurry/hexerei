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
  detail, a grid mode, and fine-tune the rest under **Knobs**. These never change the YAML.
- **Files.** Open or drop a `.hexmap.yaml`, save it, or export the render as SVG or PNG.
- **Reference scan.** Load or drop an image, then **Calibrate (2-point)**: click the center of a
  hex on the scan and confirm its label, then do the same for a hex far away. Compare with the
  opacity slider, the swipe curtain, or X-Ray, which flags dangling rails and rivers and unnamed
  settlements. **Fine-tune** nudges the scan and saves or loads the calibration as a small JSON
  file. The scan and its calibration are never written into the map.
- Drag to pan, scroll to zoom, **Fit** to see the whole map. The divider resizes or hides the
  YAML pane (arrow keys work when it has focus).

## Layout

- `src/lib/` — pure logic, tested without a browser: `diagnostics`, `calibration`,
  `calibration-flow`, `audit`, `styles`, `map-geometry`, `export-image`, `keys`, `sample-maps`.
- `src/components/` — `yaml-editor` (CodeMirror 6), `map-stage`, `top-bar`, `pane-divider`.
- `src/hooks/` — document, underlay and debounce state for `app.tsx`.
