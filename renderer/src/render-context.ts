import { jitterPoint } from './organic-geometry.js';
import { boundsOf } from './polygon.js';
import { SvgDefs } from './svg-defs.js';
import {
  bindRecipeKeys,
  bindTerrain,
  type RecipeKeyBinder,
  type TerrainBinder,
} from './terrain-binding.js';
import type {
  LayerBreakpoints,
  Point,
  RenderGraph,
  RenderOptions,
  RenderPointFeature,
  ResolvedDetailLevel,
  StylePack,
  WorldRect,
} from './types.js';

// --- Level of detail --------------------------------------------------------

/** Hex radii in pixels from which more detail becomes legible. */
const OPERATIONAL_FROM_PX = 16;
const TACTICAL_FROM_PX = 38;

/** The requested level of detail, or the one that suits the size of a hex on screen. */
export function resolveDetailLevel(options: RenderOptions, hexSize: number): ResolvedDetailLevel {
  if (options.detail && options.detail !== 'auto') return options.detail;
  const px = options.renderedHexPx ?? hexSize;
  if (px < OPERATIONAL_FROM_PX) return 'overview';
  return px < TACTICAL_FROM_PX ? 'operational' : 'tactical';
}

/** What is drawn at some level of detail, besides the essentials. */
export interface DetailSettings {
  /** Share of the full scatter density. */
  scatter: number;
  coords: boolean;
  /** All settlements in full, rather than as dots with only the important ones named. */
  settlements: boolean;
  waterLabels: boolean;
  /** Small touches: scalloped outlines, sleepers, bank ripples. */
  fine: boolean;
  badges: boolean;
  /** Names of defense lines and other overlays. */
  regionLabels: boolean;
  /** Fewest hexes of a sea, marsh, forest or other landscape that is named. */
  landscapeLabelMinHexes: number;
  /** Enlarges labels, so that the few on an overview can still be read. */
  labelScale: number;
}

const DETAIL_SETTINGS: Record<ResolvedDetailLevel, DetailSettings> = {
  overview: {
    scatter: 0,
    coords: false,
    settlements: false,
    waterLabels: false,
    fine: false,
    badges: false,
    regionLabels: false,
    landscapeLabelMinHexes: 12,
    labelScale: 2,
  },
  operational: {
    scatter: 0.6,
    coords: true,
    settlements: true,
    waterLabels: true,
    fine: false,
    badges: false,
    regionLabels: false,
    landscapeLabelMinHexes: 1,
    labelScale: 1,
  },
  tactical: {
    scatter: 1,
    coords: true,
    settlements: true,
    waterLabels: true,
    fine: true,
    badges: true,
    regionLabels: true,
    landscapeLabelMinHexes: 1,
    labelScale: 1,
  },
};

/** Where each layer begins by default: where its preset level of detail does. */
const DEFAULT_BREAKPOINTS: Required<LayerBreakpoints> = {
  coords: OPERATIONAL_FROM_PX,
  scatter: OPERATIONAL_FROM_PX,
  sleepers: TACTICAL_FROM_PX,
  badges: TACTICAL_FROM_PX,
  minorLabels: OPERATIONAL_FROM_PX,
};

/**
 * What is drawn: an explicit level's preset, or with 'auto', the preset for the size on screen
 * with each layer switched on from its own breakpoint.
 */
function resolveDetailSettings(
  options: RenderOptions,
  hexSize: number,
  breakpoints: LayerBreakpoints = {}
): DetailSettings {
  const preset = DETAIL_SETTINGS[resolveDetailLevel(options, hexSize)];
  if (options.detail && options.detail !== 'auto') return preset;
  const px = options.renderedHexPx ?? hexSize;
  const from = { ...DEFAULT_BREAKPOINTS, ...breakpoints };
  const fullScatter = DETAIL_SETTINGS.tactical.scatter;
  const thinScatter = DETAIL_SETTINGS.operational.scatter;
  return {
    ...preset,
    coords: px >= from.coords,
    scatter: px < from.scatter ? 0 : px < TACTICAL_FROM_PX ? thinScatter : fullScatter,
    fine: px >= from.sleepers,
    badges: px >= from.badges,
    regionLabels: px >= from.badges,
    settlements: px >= from.minorLabels,
    waterLabels: px >= from.minorLabels,
  };
}

// --- Sheet layout -----------------------------------------------------------

// Fractions of hexSize.
const SHEET_MARGIN = 0.9;
const HEADER_HEIGHT = 1.6;
/** Features this far outside the view are still drawn, so strokes and filters never pop. */
const BLEED_MARGIN = 1.5;

export function grow({ minX, minY, maxX, maxY }: WorldRect, margin: number): WorldRect {
  return { minX: minX - margin, minY: minY - margin, maxX: maxX + margin, maxY: maxY + margin };
}

function intersects(a: WorldRect, b: WorldRect): boolean {
  return a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;
}

// ----------------------------------------------------------------------------

/** Everything the layers of one SVG have in common. */
export interface RenderContext {
  graph: RenderGraph;
  /** The point features of the graph, with settlements where this style draws them. */
  points: RenderPointFeature[];
  style: StylePack;
  hexSize: number;
  seed: number;
  detail: DetailSettings;
  recipeFor: TerrainBinder;
  /** The key of the recipe that a terrain is drawn with, if the style pack has one. */
  recipeKeyOf: RecipeKeyBinder;
  defs: SvgDefs;
  /** The whole sheet of paper: the map with its margins and header. */
  sheet: WorldRect;
  /** The strip above the map for its title and compass, if the style shows either. */
  header?: WorldRect;
  /** The visible part of the sheet. */
  view: WorldRect;
  /** The view with its bleed margin. */
  paintArea: WorldRect;
  /** Whether anything within the bounding box of `points` has to be drawn. */
  isVisible(...points: Point[]): boolean;
}

/** Where a landmark goes relative to a settlement in the same hex, as fractions of hexSize. */
const LANDMARK_ASIDE: Point = { x: -0.44, y: -0.34 };

/**
 * Moves settlements slightly off the center of their hexes; all in one hex move together. A
 * landmark in the hex of a settlement stands beside it.
 */
function placePoints(
  { points, hexSize }: RenderGraph,
  { geometry }: StylePack,
  seed: number
): RenderPointFeature[] {
  const options = { hexSize, jitter: geometry.pointJitter ?? 0, seed };
  const placed = points.map((point) =>
    point.kind === 'settlement'
      ? { ...point, position: jitterPoint(point.position, point.locationId, options) }
      : point
  );
  const towns = new Map(
    placed.flatMap(({ kind, locationId, position }) =>
      kind === 'settlement' ? [[locationId, position]] : []
    )
  );
  return placed.map((point) => {
    const town = point.kind === 'landmark' ? towns.get(point.locationId) : undefined;
    if (!town) return point;
    const aside = {
      x: town.x + LANDMARK_ASIDE.x * hexSize,
      y: town.y + LANDMARK_ASIDE.y * hexSize,
    };
    return { ...point, position: aside };
  });
}

export function createRenderContext(
  graph: RenderGraph,
  style: StylePack,
  options: RenderOptions
): RenderContext {
  const { hexSize, bounds } = graph;
  const hasTitle = style.furniture.showTitle && Boolean(graph.title);
  const headerHeight = hasTitle || style.furniture.showCompass ? HEADER_HEIGHT * hexSize : 0;
  const margins = grow(bounds, SHEET_MARGIN * hexSize);
  const sheet = { ...margins, minY: margins.minY - headerHeight };
  const view = options.viewRect ?? sheet;
  const paintArea = grow(view, BLEED_MARGIN * hexSize);
  const seed = options.seed ?? style.seed ?? 0;

  return {
    graph,
    points: placePoints(graph, style, seed),
    style,
    hexSize,
    seed,
    detail: resolveDetailSettings(options, hexSize, style.minHexPx),
    recipeFor: bindTerrain(graph, style, options),
    recipeKeyOf: bindRecipeKeys(style, options),
    defs: new SvgDefs(style.id),
    sheet,
    header: headerHeight > 0 ? { ...sheet, maxY: margins.minY } : undefined,
    view,
    paintArea,
    isVisible: (...points) => points.length > 0 && intersects(boundsOf(points), paintArea),
  };
}
