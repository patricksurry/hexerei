import type { MapModel } from '@hexmap/canvas';
import { renderFurniture } from './furniture.js';
import { pointSymbol, scatterGlyph, starGlyph, symbolRadius } from './glyphs.js';
import { type CurveLabel, placeAlongCurve } from './label-placement.js';
import {
  buildOrganicRegionPath,
  type OrganicCurve,
  type OrganicRegion,
  samplePolyline,
  scatterAcrossRegions,
  solveEdgeChain,
  solveHexPath,
} from './organic-geometry.js';
import { findJunctions, withoutSharedTrack } from './path-topology.js';
import { createRenderContext, type RenderContext } from './render-context.js';
import { buildRenderGraph } from './render-graph.js';
import { connectToShores } from './river-mouths.js';
import { resolveStylePack } from './style-packs/index.js';
import {
  type Attributes,
  element,
  escapeXml,
  formatNumber,
  linePath,
  polygonPath,
  smoothPath,
  textElement,
} from './svg.js';
import {
  bleedFilter,
  grainFilter,
  rectAttributes,
  texturePattern,
  vectorPattern,
  vignetteGradient,
} from './svg-defs.js';
import type {
  BuiltInStyleId,
  GridMode,
  Point,
  PointFeatureKind,
  PointSymbol,
  RenderGraph,
  RenderHexCell,
  RenderOptions,
  RenderPointFeature,
  RenderRegion,
  StrokeLayer,
  StylePack,
  TerrainVisualRecipe,
} from './types.js';

export { resolveDetailLevel } from './render-context.js';

const DEFAULT_STYLE: BuiltInStyleId = 'watercolor';

/** The layers of a map from bottom to top, marked by a `data-layer` attribute. */
type LayerName =
  | 'substrate'
  | 'modifiers'
  | 'terrain'
  | 'scatter'
  | 'edges'
  | 'routes'
  | 'settlements'
  | 'grid'
  | 'coords'
  | 'badges'
  | 'labels'
  | 'furniture';

function layer(name: LayerName, content: string, attributes: Attributes = {}): string {
  return element('g', { 'data-layer': name, ...attributes }, content);
}

/** Groups items by a key, in order of first appearance. */
function groupBy<T>(items: T[], keyOf: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const group = groups.get(keyOf(item));
    if (group) group.push(item);
    else groups.set(keyOf(item), [item]);
  }
  return groups;
}

/** Evaluates a list of optional parts into markup. */
function join(...parts: (string | false | undefined)[]): string {
  return parts.filter(Boolean).join('');
}

// --- Strokes ----------------------------------------------------------------

/** Width of lines and outlines whose recipe does not say, as fractions of hexSize. */
const DEFAULT_LINE_WIDTH = 0.06;
const DEFAULT_OUTLINE_WIDTH = 0.03;

function strokePath(
  d: string,
  { stroke, width, opacity, dash }: StrokeLayer,
  { hexSize }: RenderContext
): string {
  return element('path', {
    d,
    fill: 'none',
    stroke,
    'stroke-width': width * hexSize,
    'stroke-linejoin': 'round',
    // Round caps would swallow the gaps between short dashes.
    'stroke-linecap': dash ? undefined : 'round',
    'stroke-dasharray': dash?.map((length) => formatNumber(length * hexSize)).join(' '),
    opacity,
  });
}

function strokeLayers(
  d: string,
  layers: StrokeLayer[] | undefined,
  recipe: TerrainVisualRecipe,
  ctx: RenderContext
): string {
  return (layers ?? [])
    .filter(({ fine }) => ctx.detail.fine || !fine)
    .map((own) => strokePath(d, { ...own, stroke: own.stroke ?? recipe.stroke }, ctx))
    .join('');
}

/** Lets the edges of `content` bleed, if the recipe asks for it. */
function bleed(content: string, recipe: TerrainVisualRecipe, ctx: RenderContext): string {
  if (!recipe.bleed || content === '') return content;
  const filter = ctx.defs.reference('bleed', (id) =>
    bleedFilter(id, ctx.hexSize, ctx.seed, ctx.paintArea)
  );
  return element('g', { filter }, content);
}

// --- Substrate --------------------------------------------------------------

function landPath({ graph }: RenderContext): string {
  return graph.land.flatMap(({ outer, holes }) => [outer, ...holes].map(polygonPath)).join('');
}

function renderSubstrate(ctx: RenderContext): string {
  const { style, hexSize, seed, defs, sheet, paintArea } = ctx;
  const { background, landFill, landStroke, paperGrainOpacity = 0, vignette } = style.substrate;
  const paper = rectAttributes(paintArea);
  const land = landPath(ctx);
  const grain = () => defs.reference('grain', (id) => grainFilter(id, hexSize, seed, paintArea));
  const shade = () =>
    defs.reference('vignette', (id) => vignetteGradient(id, landStroke ?? background, sheet));
  return join(
    element('rect', { ...paper, fill: background }),
    land !== '' &&
      element('path', {
        ...{ d: land, fill: landFill, 'fill-rule': 'evenodd' },
        ...{ stroke: landStroke, 'stroke-width': DEFAULT_OUTLINE_WIDTH * hexSize },
      }),
    paperGrainOpacity > 0 &&
      element('rect', { ...paper, filter: grain(), opacity: paperGrainOpacity }),
    vignette && element('rect', { ...paper, fill: shade() })
  );
}

// --- Areas ------------------------------------------------------------------

/** All visible regions of one terrain. */
interface TerrainArea {
  terrain: string;
  modifier: boolean;
  recipe: TerrainVisualRecipe;
  outlines: OrganicRegion[];
}

/** Whether a recipe puts anything on an area; that of clear terrain usually does not. */
function marksAreas({ fill, stroke, pattern, texture, scatterDensity }: TerrainVisualRecipe) {
  return Boolean(fill || stroke || pattern || texture || scatterDensity);
}

function solveAreas(ctx: RenderContext): TerrainArea[] {
  const { graph, style, hexSize, seed, detail, isVisible } = ctx;
  const { regionNoiseLowAmp, regionNoiseMedAmp, regionSmoothing } = style.geometry;
  const visible = graph.regions.filter(({ outer }) => isVisible(...outer));
  const areas: TerrainArea[] = [];
  for (const [terrain, regions] of groupBy(visible, (region) => region.terrain)) {
    const recipe = ctx.recipeFor(terrain, ['hex']);
    if (!marksAreas(recipe)) continue;
    const outlines = regions.map((region) =>
      buildOrganicRegionPath(region, {
        hexSize,
        seed,
        smoothing: regionSmoothing,
        lowAmplitude: regionNoiseLowAmp,
        mediumAmplitude: regionNoiseMedAmp,
        outline: recipe.outline === 'scalloped' && !detail.fine ? 'smooth' : recipe.outline,
      })
    );
    areas.push({ terrain, modifier: regions[0].modifier, recipe, outlines });
  }
  return areas;
}

function patternFill(recipe: TerrainVisualRecipe, ctx: RenderContext): string | undefined {
  const { pattern, stroke = ctx.style.typography.labelColor, patternStroke = stroke } = recipe;
  if (!pattern) return undefined;
  return ctx.defs.reference(`${pattern}-${patternStroke}`, (id) =>
    vectorPattern(id, pattern, patternStroke, ctx.hexSize)
  );
}

function renderArea({ terrain, recipe, outlines }: TerrainArea, ctx: RenderContext): string {
  const { hexSize, defs } = ctx;
  const { fill, stroke, strokeWidth, strokeDash, opacity, texture } = recipe;
  const d = outlines.map((outline) => outline.d).join('');
  const shape = { d, 'fill-rule': 'evenodd' };
  const pattern = patternFill(recipe, ctx);
  // Filling the outline itself with the tiles clips them exactly to the region.
  const tiles =
    texture &&
    defs.reference(`texture-${terrain}`, (id) => texturePattern(id, texture, 2 * hexSize));
  const outline: StrokeLayer = {
    stroke,
    width: strokeWidth ?? DEFAULT_OUTLINE_WIDTH,
    dash: strokeDash,
    opacity: recipe.strokeOpacity,
  };
  const content = join(
    fill && element('path', { ...shape, fill, opacity }),
    strokeLayers(d, recipe.under, recipe, ctx),
    pattern && element('path', { ...shape, fill: pattern }),
    tiles && element('path', { ...shape, fill: tiles, opacity: texture?.opacity }),
    stroke && strokePath(d, outline, ctx),
    strokeLayers(d, recipe.over, recipe, ctx)
  );
  return bleed(content, recipe, ctx);
}

/** Areas are cropped at the edge of the map, beyond which organic outlines may spill. */
function renderAreas(name: LayerName, areas: TerrainArea[], ctx: RenderContext): string {
  const content = areas.map((area) => renderArea(area, ctx)).join('');
  if (content === '') return '';
  const clip = ctx.defs.reference('land', (id) =>
    element('clipPath', { id }, element('path', { d: landPath(ctx), 'clip-rule': 'evenodd' }))
  );
  return layer(name, content, { 'clip-path': clip });
}

// --- Scatter ----------------------------------------------------------------

// Distances and sizes are fractions of hexSize.
const SCATTER_SPACING = 0.37;
const SCATTER_EDGE_MARGIN = 0.1;
/** Distance from the outline at which trees reach their full size. */
const SCATTER_FULL_GROWTH = 0.5;
const GLYPH_RADIUS = { min: 0.11, max: 0.2 };
/** Share of points left out even at full density, for an uneven, natural look. */
const CLEARING = 0.14;

function renderScatter({ recipe, outlines }: TerrainArea, ctx: RenderContext): string {
  const { hexSize, seed, detail, isVisible } = ctx;
  const density = recipe.scatterDensity ?? 0;
  if (density <= 0 || detail.scatter <= 0) return '';
  const marks = outlines.flatMap(({ rings }) =>
    scatterAcrossRegions(rings, {
      spacing: (SCATTER_SPACING * hexSize) / Math.sqrt(density),
      edgeMargin: SCATTER_EDGE_MARGIN * hexSize,
      // Thinning by extra clearings leaves the remaining trees where they were.
      clearing: 1 - (1 - CLEARING) * detail.scatter,
      seed,
    })
  );
  return marks
    .filter((mark) => isVisible(mark))
    .map(({ x, y, edgeDistance, variation }) => {
      const growth = Math.min(1, 0.55 + (0.45 * edgeDistance) / (SCATTER_FULL_GROWTH * hexSize));
      const radius =
        (GLYPH_RADIUS.min + variation * (GLYPH_RADIUS.max - GLYPH_RADIUS.min)) * growth;
      // Further digits of the same random number, so that tone does not go with size.
      const tone = (variation * 97) % 1;
      return scatterGlyph(recipe, { x, y }, radius * hexSize, tone);
    })
    .join('');
}

// --- Lines ------------------------------------------------------------------

interface TerrainLine {
  terrain: string;
  recipe: TerrainVisualRecipe;
  curve: OrganicCurve;
  /** Names to letter alongside. */
  labels: string[];
}

function solveEdgeLines(ctx: RenderContext): TerrainLine[] {
  const { graph, style, hexSize, seed } = ctx;
  const { riverRelaxation, riverMeanderAmp } = style.geometry;
  return graph.edgeChains.map((chain) => ({
    terrain: chain.terrain,
    recipe: ctx.recipeFor(chain.terrain, ['edge']),
    labels: chain.labels,
    curve: solveEdgeChain(chain, {
      hexSize,
      seed,
      relaxation: riverRelaxation,
      maxMeander: riverMeanderAmp,
    }),
  }));
}

/** Where settlements are drawn, by hex ID. */
function settlementPositions({ points }: RenderContext): Map<string, Point> {
  const settlements = points.filter(({ kind }) => kind === 'settlement');
  return new Map(settlements.map(({ locationId, position }) => [locationId, position]));
}

function solvePathLines(ctx: RenderContext): TerrainLine[] {
  const { graph, style, hexSize, seed } = ctx;
  const { hexPathRelaxation, hexPathEdgeMargin, hexPathMeanderAmp } = style.geometry;
  const { pinSettlements = true } = style.geometry;
  const pinnedHexIds = findJunctions(graph.hexPaths);
  const pinnedAnchors = new Map(
    [...settlementPositions(ctx)].filter(([hexId]) => pinSettlements || pinnedHexIds.has(hexId))
  );
  return withoutSharedTrack(connectToShores(graph.hexPaths, ctx)).map((path) => {
    // Edge terrain, such as a river, may also be traced hex by hex.
    const recipe = ctx.recipeFor(path.terrain, ['hex', 'edge']);
    return {
      terrain: path.terrain,
      recipe,
      labels: path.label ? [path.label] : [],
      curve: solveHexPath(path, {
        hexSize,
        seed,
        relaxation: hexPathRelaxation,
        meander: hexPathMeanderAmp,
        edgeMargin: hexPathEdgeMargin,
        pinnedHexIds,
        // Roads lead to towns, but towns lie beside rivers.
        pinnedAnchors: recipe.waterway ? undefined : pinnedAnchors,
      }),
    };
  });
}

function sleeperPath(curves: OrganicCurve[], spacing: number, length: number): string {
  return curves
    .flatMap(({ points }) => samplePolyline(points, spacing))
    .map(({ point, normal }) => {
      const reach = { x: (normal.x * length) / 2, y: (normal.y * length) / 2 };
      return linePath(
        { x: point.x - reach.x, y: point.y - reach.y },
        { x: point.x + reach.x, y: point.y + reach.y }
      );
    })
    .join('');
}

/** All lines of one terrain, stroke by stroke so that they merge cleanly where they meet. */
function renderLineGroup(lines: TerrainLine[], ctx: RenderContext): string {
  const { hexSize, detail } = ctx;
  const [{ recipe }] = lines;
  const { stroke = recipe.fill, strokeWidth = DEFAULT_LINE_WIDTH, sleepers, opacity } = recipe;
  const curves = lines.map(({ curve }) => curve);
  const d = curves.map((curve) => curve.d).join('');
  const content = join(
    strokeLayers(d, recipe.under, recipe, ctx),
    strokePath(d, { stroke, width: strokeWidth, dash: recipe.strokeDash, opacity }, ctx),
    sleepers &&
      detail.fine &&
      element('path', {
        'data-part': 'sleepers',
        d: sleeperPath(curves, sleepers.spacing * hexSize, sleepers.length * hexSize),
        ...{ stroke, 'stroke-width': sleepers.width * hexSize, opacity },
      }),
    strokeLayers(d, recipe.over, recipe, ctx)
  );
  return bleed(content, recipe, ctx);
}

function renderLines(lines: TerrainLine[], ctx: RenderContext): string {
  const visible = lines.filter(({ curve }) => ctx.isVisible(...curve.points));
  return [...groupBy(visible, ({ terrain }) => terrain).values()]
    .map((group) => renderLineGroup(group, ctx))
    .join('');
}

// --- Point features ---------------------------------------------------------

const DEFAULT_SYMBOLS: Record<PointFeatureKind, PointSymbol> = {
  settlement: 'block',
  badge: 'disc',
  landmark: 'disc',
  vertex: 'disc',
};

/** Point features drawn in full on the map, with their names beneath. */
const PLACE_KINDS: PointFeatureKind[] = ['settlement', 'landmark', 'vertex'];

/** Size of a settlement's patterned footprint relative to its hex. */
const FOOTPRINT_SCALE = 0.62;
/** Width of the wash around a group of buildings, as a fraction of hexSize. */
const WASH_MARGIN = 0.07;

function pointRecipe({ kind, terrain }: RenderPointFeature, ctx: RenderContext) {
  return ctx.recipeFor(terrain, kind === 'vertex' ? ['vertex'] : ['hex']);
}

function visiblePoints(ctx: RenderContext, ...kinds: PointFeatureKind[]): RenderPointFeature[] {
  return ctx.points.filter(({ kind, position }) => kinds.includes(kind) && ctx.isVisible(position));
}

/** A symbol that the recipe calls for, or a plain disc where its parts would be too small. */
function renderSymbol(
  feature: RenderPointFeature,
  ctx: RenderContext,
  position = feature.position
): string {
  const recipe = pointRecipe(feature, ctx);
  const own = recipe.symbol ?? DEFAULT_SYMBOLS[feature.kind];
  const symbol = own === 'buildings' && !ctx.detail.settlements ? 'disc' : own;
  const seed = `${ctx.seed}:${feature.id}`;
  return pointSymbol(symbol, recipe, position, ctx.hexSize, seed);
}

/** Where a badge goes relative to a settlement in the same hex, as fractions of hexSize. */
const BADGE_ASIDE: Point = { x: 0.44, y: -0.34 };

function renderBadges(ctx: RenderContext): string {
  if (!ctx.detail.badges) return '';
  const { hexSize } = ctx;
  const settlements = settlementPositions(ctx);
  return visiblePoints(ctx, 'badge')
    .map((badge) => {
      const town = settlements.get(badge.locationId);
      const aside = town && {
        x: town.x + BADGE_ASIDE.x * hexSize,
        y: town.y + BADGE_ASIDE.y * hexSize,
      };
      return renderSymbol(badge, ctx, aside);
    })
    .join('');
}

/** A patterned patch following the shape of the settlement's hex. */
function renderFootprint(
  { position, locationId }: RenderPointFeature,
  recipe: TerrainVisualRecipe,
  ctx: RenderContext
): string {
  const fill = patternFill(recipe, ctx);
  const cell = ctx.graph.hexes.find(({ id }) => id === locationId);
  if (!(fill && cell)) return '';
  const outer = cell.corners.map(({ x, y }) => ({
    x: position.x + (x - cell.center.x) * FOOTPRINT_SCALE,
    y: position.y + (y - cell.center.y) * FOOTPRINT_SCALE,
  }));
  const { d } = buildOrganicRegionPath(
    { outer, holes: [] },
    { hexSize: FOOTPRINT_SCALE * ctx.hexSize, seed: ctx.seed }
  );
  const outline = { stroke: recipe.stroke, width: DEFAULT_OUTLINE_WIDTH };
  return element('path', { d, fill }) + strokePath(d, outline, ctx);
}

function renderWash(
  { position }: RenderPointFeature,
  recipe: TerrainVisualRecipe,
  ctx: RenderContext
): string {
  const { hexSize, seed, defs } = ctx;
  return element('circle', {
    ...{ cx: position.x, cy: position.y, fill: recipe.fill, opacity: 0.32 },
    r: symbolRadius(recipe, hexSize) + WASH_MARGIN * hexSize,
    filter: defs.reference('blot', (id) => bleedFilter(id, hexSize, seed)),
  });
}

const VICTORY_TAGS = ['victory', 'objective'];

function isVictoryPoint({ tags }: RenderPointFeature): boolean {
  return tags.some((tag) => VICTORY_TAGS.includes(tag));
}

function renderVictoryStar({ position }: RenderPointFeature, ctx: RenderContext, major = false) {
  const { style, hexSize } = ctx;
  return starGlyph(position, (major ? 0.19 : 0.14) * hexSize, {
    fill: style.furniture.accentColor,
    stroke: style.typography.labelHaloColor,
    'stroke-width': 0.026 * hexSize,
  });
}

function renderSettlement(feature: RenderPointFeature, ctx: RenderContext): string {
  const recipe = pointRecipe(feature, ctx);
  const content = join(
    recipe.symbol === 'buildings' && renderWash(feature, recipe, ctx),
    recipe.pattern && renderFootprint(feature, recipe, ctx),
    renderSymbol(feature, ctx),
    isVictoryPoint(feature) && renderVictoryStar(feature, ctx, recipe.major)
  );
  return element('g', {}, content);
}

// --- Grid -------------------------------------------------------------------

const TICK_LENGTH = 0.16;

/** Corners of neighboring hexes agree only up to rounding errors. */
function cornerKey({ x, y }: Point, hexSize: number): string {
  const snap = (value: number) => Math.round((1000 * value) / hexSize);
  return `${snap(x)},${snap(y)}`;
}

/** Each hexside of `cells` once, as its two ends. */
function uniqueHexsides(cells: RenderHexCell[], hexSize: number): [Point, Point][] {
  const sides = new Map<string, [Point, Point]>();
  for (const { corners } of cells) {
    corners.forEach((a, i) => {
      const b = corners[(i + 1) % corners.length];
      const key = [a, b].map((corner) => cornerKey(corner, hexSize)).sort();
      sides.set(key.join('|'), [a, b]);
    });
  }
  return [...sides.values()];
}

function tick(from: Point, to: Point): string {
  const end = {
    x: from.x + (to.x - from.x) * TICK_LENGTH,
    y: from.y + (to.y - from.y) * TICK_LENGTH,
  };
  return linePath(from, end);
}

/** Path data for the grid: a single path keeps translucent lines even where they meet. */
const GRID_PATHS: Record<GridMode, (cells: RenderHexCell[], hexSize: number) => string> = {
  none: () => '',
  full: (cells, hexSize) =>
    uniqueHexsides(cells, hexSize)
      .map(([a, b]) => linePath(a, b))
      .join(''),
  ticks: (cells, hexSize) =>
    uniqueHexsides(cells, hexSize)
      .map(([a, b]) => tick(a, b) + tick(b, a))
      .join(''),
  // With round caps, a line without length is a dot.
  dots: (cells, hexSize) => {
    const corners = cells.flatMap((cell) => cell.corners);
    const unique = new Map(corners.map((corner) => [cornerKey(corner, hexSize), corner]));
    return [...unique.values()].map((corner) => linePath(corner, corner)).join('');
  },
};

/** Dots are drawn wider than lines to carry the same weight. */
const DOT_WIDTH_FACTOR = 4;

function renderGrid(cells: RenderHexCell[], { style, hexSize }: RenderContext): string {
  const { mode, stroke, strokeWidth, opacity } = style.grid;
  const d = GRID_PATHS[mode](cells, hexSize);
  if (d === '') return '';
  return element('path', {
    ...{ d, fill: 'none', stroke, opacity, 'stroke-linecap': 'round' },
    'stroke-width': strokeWidth * hexSize * (mode === 'dots' ? DOT_WIDTH_FACTOR : 1),
  });
}

const COORD_SIZE = 0.18;
const COORD_OFFSET = 0.62;

function renderCoords(cells: RenderHexCell[], { hexSize }: RenderContext): string {
  return cells
    .map(({ center, label }) =>
      textElement({ x: center.x, y: center.y - COORD_OFFSET * hexSize }, label)
    )
    .join('');
}

function coordAttributes({ style, hexSize }: RenderContext): Attributes {
  return {
    'text-anchor': 'middle',
    'font-family': style.grid.coordFont,
    'font-size': COORD_SIZE * hexSize,
    fill: style.grid.stroke,
    opacity: style.grid.coordOpacity,
  };
}

// --- Labels -----------------------------------------------------------------

// Font sizes are fractions of hexSize.
const MAJOR_LABEL_SIZE = 0.35;
const MINOR_LABEL_SIZE = 0.26;
const WATER_LABEL_SIZE = 0.26;
const REGION_LABEL_SIZE = 0.23;
const SEA_LABEL_SIZE = 0.34;
const LANDSCAPE_LABEL_SIZE = 0.26;
const MAP_LABEL_SIZE = 0.42;
/** Letter spacing in ems: seas and countries are spread wide across the map. */
const SEA_TRACKING = 0.12;
const LANDSCAPE_TRACKING = 0.06;
const MAP_LABEL_TRACKING = 0.3;
/** Drop from an anchor to the baseline of text centered on it, in ems. */
const CENTERING_DROP = 0.35;

/** The recipe of seas and lakes, whose names are lettered in water blue. */
const WATER_RECIPE = 'water';

function labelStyle(
  size: number,
  attributes: Attributes,
  { style, hexSize, detail }: RenderContext,
  tracking = style.typography.labelTracking ?? 0
): Attributes {
  const fontSize = size * hexSize * detail.labelScale;
  return {
    'font-size': fontSize,
    'letter-spacing': tracking > 0 ? tracking * fontSize : undefined,
    fill: style.typography.labelColor,
    ...attributes,
  };
}

function renderLabel(
  text: string,
  at: Point,
  size: number,
  attributes: Attributes,
  ctx: RenderContext,
  tracking?: number
): string {
  return textElement({ ...at, ...labelStyle(size, attributes, ctx, tracking) }, text);
}

/** Text centered on a point, rather than standing on it. */
function renderCenteredLabel(
  text: string,
  { x, y }: Point,
  size: number,
  attributes: Attributes,
  ctx: RenderContext,
  tracking?: number
): string {
  const drop = CENTERING_DROP * size * ctx.hexSize * ctx.detail.labelScale;
  return renderLabel(text, { x, y: y + drop }, size, attributes, ctx, tracking);
}

function labelAttributes({ style, hexSize }: RenderContext): Attributes {
  const { labelFont, labelHaloColor, labelHaloWidth } = style.typography;
  return {
    'text-anchor': 'middle',
    'font-family': labelFont,
    stroke: labelHaloColor,
    'stroke-width': labelHaloWidth * hexSize,
    'stroke-linejoin': 'round',
    'paint-order': 'stroke',
  };
}

function placeLabelSize({ major }: TerrainVisualRecipe): number {
  return major ? MAJOR_LABEL_SIZE : MINOR_LABEL_SIZE;
}

/** Centered below the symbol. */
function placeLabelPosition(feature: RenderPointFeature, ctx: RenderContext): Point {
  const { hexSize, detail } = ctx;
  const recipe = pointRecipe(feature, ctx);
  const drop =
    symbolRadius(recipe, hexSize) + 0.95 * placeLabelSize(recipe) * hexSize * detail.labelScale;
  return { x: feature.position.x, y: feature.position.y + drop };
}

function renderPlaceLabels(ctx: RenderContext): string {
  return visiblePoints(ctx, ...PLACE_KINDS)
    .map((feature) => {
      const { label } = feature;
      const recipe = pointRecipe(feature, ctx);
      const isImportant = recipe.major || isVictoryPoint(feature);
      if (!(label && (ctx.detail.settlements || isImportant))) return '';
      const position = placeLabelPosition(feature, ctx);
      const weight = { 'font-weight': recipe.major ? 700 : 600 };
      return renderLabel(label, position, placeLabelSize(recipe), weight, ctx);
    })
    .join('');
}

/** Names each watercourse once, along the stretch that has most room for it. */
function renderWaterLabels(lines: TerrainLine[], ctx: RenderContext): string {
  if (!ctx.detail.waterLabels) return '';
  const { points, style, hexSize, isVisible } = ctx;
  const obstacles = points
    .filter(({ kind }) => kind === 'settlement' || kind === 'landmark')
    .flatMap((feature) => [feature.position, placeLabelPosition(feature, ctx)]);
  const best = new Map<string, CurveLabel>();
  for (const { labels, curve } of lines.filter(({ recipe }) => recipe.waterway)) {
    labels.forEach((label, i) => {
      const share = (i + 0.5) / labels.length;
      const placement = placeAlongCurve(curve.points, { hexSize, obstacles, share });
      if (placement.score > (best.get(label)?.score ?? -Infinity)) best.set(label, placement);
    });
  }
  return [...best]
    .map(([label, { position, angle }]) => {
      if (!isVisible(position)) return '';
      const { x, y } = position;
      const attributes = {
        fill: style.typography.waterLabelColor,
        'font-style': 'italic',
        transform: `rotate(${[angle, x, y].map(formatNumber).join(' ')})`,
      };
      return renderLabel(label, position, WATER_LABEL_SIZE, attributes, ctx);
    })
    .join('');
}

/** The edge above a defense line or other overlay, where its name is lettered. */
function crestOf({ outer }: RenderRegion): Point {
  const top = outer.reduce((a, b) => (b.y < a.y ? b : a)).y;
  const crest = outer.filter(({ y }) => y - top < 1e-6);
  return { x: crest.reduce((sum, { x }) => sum + x, 0) / crest.length, y: top };
}

/** Overlays are named at tactical detail; landscapes once they are large enough to matter. */
function isNamed({ modifier, hexIds }: RenderRegion, { detail }: RenderContext): boolean {
  return modifier ? detail.regionLabels : hexIds.length >= detail.landscapeLabelMinHexes;
}

/** A defense line on its crest; a sea in italic water blue, other landscapes in muted italic. */
function renderRegionLabel(label: string, region: RenderRegion, ctx: RenderContext): string {
  const italic = { 'font-style': 'italic' };
  if (region.modifier) {
    const position = crestOf(region);
    if (!ctx.isVisible(position)) return '';
    return renderLabel(label, position, REGION_LABEL_SIZE, { ...italic, 'fill-opacity': 0.8 }, ctx);
  }
  if (!ctx.isVisible(region.labelAnchor)) return '';
  if (ctx.recipeKeyOf(region.terrain) === WATER_RECIPE) {
    const water = { ...italic, fill: ctx.style.typography.waterLabelColor };
    return renderCenteredLabel(label, region.labelAnchor, SEA_LABEL_SIZE, water, ctx, SEA_TRACKING);
  }
  const muted = { ...italic, 'fill-opacity': 0.75 };
  return renderCenteredLabel(
    label,
    region.labelAnchor,
    LANDSCAPE_LABEL_SIZE,
    muted,
    ctx,
    LANDSCAPE_TRACKING
  );
}

/** Names each labeled region once, on its largest part. */
function renderRegionLabels(ctx: RenderContext): string {
  const largest = new Map<string, RenderRegion>();
  for (const region of ctx.graph.regions) {
    for (const label of region.labels) {
      const rival = largest.get(label);
      if (!rival || region.hexIds.length > rival.hexIds.length) largest.set(label, region);
    }
  }
  return [...largest]
    .filter(([, region]) => isNamed(region, ctx))
    .map(([label, region]) => renderRegionLabel(label, region, ctx))
    .join('');
}

/** Names of countries, seas and the like: along their line of hexes, or centered on them. */
function renderMapLabels(ctx: RenderContext): string {
  const attributes = { 'font-weight': 600, 'fill-opacity': 0.6 };
  return ctx.graph.mapLabels
    .map(({ id, text, path, position }) => {
      if (!path) {
        if (!ctx.isVisible(position)) return '';
        return renderCenteredLabel(
          text,
          position,
          MAP_LABEL_SIZE,
          attributes,
          ctx,
          MAP_LABEL_TRACKING
        );
      }
      if (!ctx.isVisible(...path)) return '';
      // Lettered left to right, never upside down.
      const line = path[0].x <= path[path.length - 1].x ? path : [...path].reverse();
      const curve = ctx.defs.id(`curve-${id}`, (curveId) =>
        element('path', { id: curveId, d: smoothPath(line), fill: 'none' })
      );
      return element(
        'text',
        labelStyle(MAP_LABEL_SIZE, attributes, ctx, MAP_LABEL_TRACKING),
        element('textPath', { href: `#${curve}`, startOffset: '50%' }, escapeXml(text))
      );
    })
    .join('');
}

// --- Plugins ----------------------------------------------------------------

function renderPlugins({ graph, style }: RenderContext, options: RenderOptions) {
  const plugins = style.plugins ?? [];
  return {
    defs: plugins.map((plugin) => plugin.renderDefs?.(graph, options) ?? '').join(''),
    layers: plugins
      .map((plugin) =>
        element('g', { 'data-plugin': plugin.id }, plugin.renderLayer?.(graph, options) ?? '')
      )
      .join(''),
  };
}

// ----------------------------------------------------------------------------

function renderLayers(ctx: RenderContext): string {
  const { graph, style, detail, isVisible } = ctx;
  const areas = solveAreas(ctx);
  const edgeLines = solveEdgeLines(ctx);
  const pathLines = solvePathLines(ctx);
  const rivers = [...edgeLines, ...pathLines.filter(({ recipe }) => recipe.waterway)];
  const routes = pathLines.filter(({ recipe }) => !recipe.waterway);
  const cells = graph.hexes.filter(({ center }) => isVisible(center));
  const settlements = visiblePoints(ctx, ...PLACE_KINDS);
  const showCoords = detail.coords && style.grid.showCoords;

  return join(
    layer('substrate', renderSubstrate(ctx)),
    renderAreas(
      'modifiers',
      areas.filter(({ modifier }) => modifier),
      ctx
    ),
    renderAreas(
      'terrain',
      areas.filter(({ modifier }) => !modifier),
      ctx
    ),
    layer('scatter', areas.map((area) => renderScatter(area, ctx)).join('')),
    layer('edges', renderLines(rivers, ctx)),
    layer('routes', renderLines(routes, ctx)),
    layer('settlements', settlements.map((feature) => renderSettlement(feature, ctx)).join('')),
    layer('grid', renderGrid(cells, ctx)),
    showCoords && layer('coords', renderCoords(cells, ctx), coordAttributes(ctx)),
    layer('badges', renderBadges(ctx)),
    layer(
      'labels',
      join(
        renderMapLabels(ctx),
        renderRegionLabels(ctx),
        renderWaterLabels(rivers, ctx),
        renderPlaceLabels(ctx)
      ),
      labelAttributes(ctx)
    ),
    layer('furniture', renderFurniture(ctx))
  );
}

/**
 * Stage 3: renders a map as a standalone SVG document in the given style.
 *
 * Pass a `RenderGraph` to render the same map repeatedly, e.g. while panning; `hexSize` then is
 * that of the graph. The same input, style and seed always produce the same document, and a
 * `viewRect` only leaves things out, without changing anything that remains.
 */
export function renderSvg(
  source: MapModel | RenderGraph,
  style: StylePack | string = DEFAULT_STYLE,
  options: RenderOptions = {}
): string {
  const graph = 'hexPaths' in source ? source : buildRenderGraph(source, options);
  const ctx = createRenderContext(graph, resolveStylePack(style), options);
  const layers = renderLayers(ctx);
  const plugins = renderPlugins(ctx, options);

  const { x, y, width, height } = rectAttributes(ctx.view);
  const viewBox = [x, y, width, height].map((value) => formatNumber(Number(value))).join(' ');
  return element(
    'svg',
    { xmlns: 'http://www.w3.org/2000/svg', viewBox, width, height },
    join(
      // The document's accessible name.
      graph.title && element('title', {}, escapeXml(graph.title)),
      element('defs', {}, ctx.defs.toString() + plugins.defs),
      layers,
      plugins.layers
    )
  );
}
