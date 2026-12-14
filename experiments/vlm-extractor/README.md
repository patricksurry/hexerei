# VLM Crop-and-Zoom Map Extraction Workflow

Instead of maintaining a brittle standalone computer-vision pipeline (see `experiments/importer/`), we can extract `.hexmap.yaml` files from clean wargame map scans using **any multimodal coding agent** paired with a tiny crop/zoom + visual grid-verification CLI ([map-crop.py](./map-crop.py)).

## Why This Works Better Than Classical CV (and Naive Whole-Image VLM Prompts)

1. **Classical CV** struggles with low-contrast grids, overlapping rivers/rails/text, folded scans, and artistic hand-drawn maps.
2. **Whole-image VLM prompts** drift on coordinates and hallucinate edge directions when a map has >30 hexes.
3. **Recursive crop/zoom + visual overlay** plays to an LLM's strengths:
   - Zoom into the legend and corners first to read terrain symbols, orientation (`flat-up` / `flat-down` / `pointy-right` / `pointy-left`), and label format (`XXYY`, `AYY`, etc.).
   - Estimate `(x0, y0, radius)` and run `overlay-grid` to draw a magenta trial grid directly on top of the scan, then visually inspect and refine in 1–2 iterations until every hex aligns.
   - Slice the map into overlapping chunks of **~15–25 hexes each** (e.g., 4×4 or 5×5 hexes) and transcribe each chunk into structured hex/edge/path lists.
   - **Important guardrail:** Disable web search for extraction workers so the model reads pixels instead of searching online for game rules/coordinates.

## Step-by-Step Runbook

### 1. Inspect Image & Legend
```bash
python3 experiments/vlm-extractor/map-crop.py info path/to/map.jpg
# Crop legend / top-left corner to read coordinate format & orientation
python3 experiments/vlm-extractor/map-crop.py crop path/to/map.jpg 0 0 0.25 0.35 /tmp/corner.jpg --norm --scale 1.5
```
Verify:
- Is the scan clean (no counters covering hexes) and high enough resolution to read hex labels (ideally $\ge 80$ px per hex)?
- Note: `maps/images/the-russian-campaign.jpeg` (`900×675`) and `the_russian_campaign.png` (BGG screenshot) have counters covering the board and unreadable ~2px labels—a clean, counter-free scan is required for accurate extraction.

### 2. Align & Visually Verify the Hex Grid (Optional but Recommended)
```bash
python3 experiments/vlm-extractor/map-crop.py overlay-grid path/to/map.jpg /tmp/grid-check.jpg \
  --orientation flat-up --x0 420 --y0 180 --radius 95 --cols 14 --rows 10 --first-col 17 --first-row 1
```
Inspect `/tmp/grid-check.jpg` (or crop its top-left and bottom-right corners). Adjust `x0`, `y0`, `radius` until the magenta hexes sit cleanly on the printed grid.

### 3. Slice into Overlapping Chunks (~15–25 Hexes per Tile)
```bash
python3 experiments/vlm-extractor/map-crop.py tiles path/to/map.jpg /tmp/tiles --cols 3 --rows 2 --overlap 0.08
```
For each tile, prompt a cheap multimodal model (e.g. Claude Haiku / Gemini Flash, **no web search**) to scan column-by-column and output:
- Base terrain hexes (`forest`, `swamp`, `water`, `mountain`, etc.)
- Modifier hexes (`fortification`, `city`, `major_city`, setup badges)
- Hex paths (`road`, `railroad`) with border exits (`1702/NW - 1702 - ...`)
- Edge features (`river`, `cliff`, `coastline`) as adjacent hex pairs (`2405/S`)

### 4. Assemble, Validate, & Visually Diff
1. Merge the chunk outputs (using the overlap band to catch border discrepancies).
2. Validate against the normative schema:
   ```bash
   ajv validate --spec draft2020 -c ajv-formats -s rfc/hexmap.schema.json -d maps/definitions/my-map.hexmap.yaml
   ```
3. Render with `@hexmap/renderer` (`classic` style) and compare side-by-side against the original scan to spot any missing river edge, forest hex, or rail spur immediately!
