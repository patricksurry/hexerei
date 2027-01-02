import type { GeometryType, Hex, TerrainStyle } from '@hexmap/core';

/** A point in world space (y grows downward, as in SVG). */
export type Point = Hex.Point;

export interface WorldRect {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

// --- Stage 1: RenderGraph ---------------------------------------------------

export interface RenderHexCell {
  /** Canonical cube ID. */
  id: string;
  /** Coordinate label in the map's own format, e.g. "1702". */
  label: string;
  center: Point;
  corners: Point[];
  /** Topmost non-modifier area terrain, if any. */
  baseTerrain?: string;
  /** Modifier terrains (areas and badges) in feature order, without duplicates. */
  modifiers: string[];
  elevation?: number;
}

/** The boundary of a contiguous area, following exact hexsides. */
export interface RenderOutline {
  /** Outer boundary ring; first point not repeated. */
  outer: Point[];
  /** Interior boundary rings, wound opposite to `outer`. */
  holes: Point[][];
}

/** A contiguous area of one terrain. */
export interface RenderRegion extends RenderOutline {
  id: string;
  terrain: string;
  /** True when the terrain overlays a base terrain (e.g. fortification). */
  modifier: boolean;
  /** Distinct labels of the features contributing to this region. */
  labels: string[];
  hexIds: string[];
  /** The hex deepest inside the region, where its name fits best, and its center. */
  labelHexId: string;
  labelAnchor: Point;
}

/** The features that a name or symbol stands for, as the map identifies them. */
export interface FeatureRef {
  ids: string[];
  tags: string[];
}

/** Text placed on the map by a feature without terrain, such as a country or a sea. */
export interface RenderMapLabel extends FeatureRef {
  id: string;
  text: string;
  /** Hexes of the feature on the map. */
  hexIds: string[];
  /** Hex centers in order, when the feature runs along a line of hexes. */
  path?: Point[];
  /** Where the text is centered when it does not follow a line. */
  position: Point;
  /** The hex it is centered on, unless it follows a line or is at a side or corner. */
  hexId?: string;
}

/** One hexside, as traversed by a chain or crossed by a path. */
export interface RenderHexside {
  edgeId: string;
  /** Vertex endpoints (vA, vB). */
  a: Point;
  b: Point;
  midpoint: Point;
}

/** Connected edge features ordered vertex-to-vertex: `edges[i]` joins `vertices[i]` and `[i+1]`. */
export interface RenderEdgeChain {
  id: string;
  terrain: string;
  labels: string[];
  edges: RenderHexside[];
  vertexIds: string[];
  /** World positions matching `vertexIds`; a closed chain repeats its first vertex last. */
  vertices: Point[];
  closed: boolean;
  /** True when the chain meets two or more other chain ends at this end (a confluence). */
  startJunction: boolean;
  endJunction: boolean;
}

/** An ordered hex path: `crossings[i]` is the hexside shared by hexes `i` and `i+1`. */
export interface RenderHexPath {
  id: string;
  terrain: string;
  label?: string;
  hexIds: string[];
  centers: Point[];
  crossings: RenderHexside[];
  /** Hexside through which the path enters `hexIds[0]`, e.g. from off-map. */
  startEdge?: RenderHexside;
  /** Hexside through which the path leaves the last hex. */
  endEdge?: RenderHexside;
}

/**
 * How a point feature is presented: a settlement symbol, an overlay badge, any other named point
 * of interest within a hex (e.g. an oil field), or a vertex symbol.
 */
export type PointFeatureKind = 'settlement' | 'badge' | 'landmark' | 'vertex';

export interface RenderPointFeature extends FeatureRef {
  id: string;
  kind: PointFeatureKind;
  terrain: string;
  /** Canonical hex ID, or vertex ID when `kind` is 'vertex'. */
  locationId: string;
  position: Point;
  label?: string;
}

/** World-space cartographic primitives extracted from a map; independent of style and viewport. */
export interface RenderGraph {
  hexSize: number;
  orientation: Hex.HexOrientation;
  bounds: WorldRect;
  title?: string;
  /** Credits line, e.g. designer, publisher and date. */
  subtitle?: string;
  /** Clockwise angle in degrees from the top of the map to true north. */
  bearing: number;
  /** The map's own style suggestions, for terrain that a style pack does not know. */
  terrainStyles: Record<GeometryType, Record<string, TerrainStyle>>;
  /** Silhouettes of everything on the map, one per contiguous group of hexes. */
  land: RenderOutline[];
  hexes: RenderHexCell[];
  regions: RenderRegion[];
  edgeChains: RenderEdgeChain[];
  hexPaths: RenderHexPath[];
  points: RenderPointFeature[];
  /** Text of features without terrain. */
  mapLabels: RenderMapLabel[];
  /** By terrain and label, the features that give areas and lines that name. */
  labelOwners: Map<string, Map<string, FeatureRef>>;
}

// --- Stage 3 contract: style packs and render options -----------------------

/** How much is drawn, from least to most. */
export type ResolvedDetailLevel = 'overview' | 'operational' | 'tactical';
export type DetailLevel = 'auto' | ResolvedDetailLevel;

export interface RenderOptions {
  hexSize?: number;
  seed?: number;
  /** Maps a map's terrain keys onto the style pack's recipe keys. */
  terrainMap?: Record<string, string>;
  viewRect?: WorldRect;
  detail?: DetailLevel;
  /** Approximate on-screen hex radius in pixels, used when `detail` is 'auto'. */
  renderedHexPx?: number;
  /** The map's own CSS, which follows that of the style pack. See docs/label-css-design.md. */
  css?: string;
  /** Extra paper around the map. */
  margin?: SheetMargin;
}

/** Top, right, bottom and left, in hundredths of a hex from flat side to flat side. */
export type SheetMargin = readonly [top: number, right: number, bottom: number, left: number];

export interface TerrainTexture {
  /** URL or data URI of the tile image. */
  href: string;
  /** Pattern tile size in world units. */
  scale?: number;
  /** Blend over the base wash, 0..1. */
  opacity?: number;
}

/** Vector patterns that can be laid over a wash. */
export type FillPattern =
  | 'hatch'
  | 'cross-hatch'
  | 'marsh'
  | 'canopy'
  | 'waves'
  | 'contours'
  | 'hachures'
  | 'stipple';

/** The edge of an area: a natural curve, a woodline of tree crowns, or a fortified perimeter. */
export type OutlineMode = 'smooth' | 'scalloped' | 'castellated';

/** Symbols scattered across a region. */
export type ScatterGlyph = 'canopy' | 'shaded-canopy' | 'conifer' | 'reed' | 'peak';

/** Symbols marking a settlement, a setup badge, a landmark or a vertex feature. */
export type PointSymbol =
  | 'buildings'
  | 'block'
  | 'survey'
  | 'cross'
  | 'star'
  | 'disc'
  | 'bridge'
  | 'derrick';

/** An extra stroke along a line or outline. Widths and dashes are fractions of hexSize. */
export interface StrokeLayer {
  /** Defaults to the recipe's own stroke. */
  stroke?: string;
  width: number;
  opacity?: number;
  dash?: number[];
  /** Skip below tactical detail, e.g. for bank ripples. */
  fine?: boolean;
}

/** Cross-ties along a railroad, as fractions of hexSize. */
export interface SleeperStyle {
  spacing: number;
  length: number;
  width: number;
}

/** How a style pack draws one kind of terrain. Each kind of feature uses the fields it needs. */
export interface TerrainVisualRecipe {
  fill?: string;
  stroke?: string;
  /** Stroke width as a fraction of hexSize. */
  strokeWidth?: number;
  /** Dash pattern as fractions of hexSize. */
  strokeDash?: number[];
  /** Opacity of the fill of areas and symbols, and of the stroke of lines. */
  opacity?: number;
  /** Opacity of the outline of areas. */
  strokeOpacity?: number;
  /** Strokes drawn beneath the main stroke (casings, banks), bottom first. */
  under?: StrokeLayer[];
  /** Strokes drawn on top of the main stroke (road surfaces, glints). */
  over?: StrokeLayer[];
  /** Let pigment bleed unevenly across the edges of areas and lines. */
  bleed?: boolean;
  pattern?: FillPattern;
  /** Ink of the pattern; defaults to the recipe's stroke. */
  patternStroke?: string;
  texture?: TerrainTexture;
  /** Relative density of region-wide scatter (trees, reeds), 0..1. */
  scatterDensity?: number;
  glyph?: ScatterGlyph;
  /** Fill tones that scattered glyphs vary between. */
  glyphFills?: string[];
  glyphStroke?: string;
  /** Shape of the edge of areas (default 'smooth'). Scallops are left out below tactical detail. */
  outline?: OutlineMode;
  sleepers?: SleeperStyle;
  /** A river or other watercourse: drawn beneath roads, with its name alongside. */
  waterway?: boolean;
  /**
   * Recipe keys of the areas, such as 'water', that a line traced hex by hex runs on into when it
   * ends beside one without an explicit exit: a river flowing into a sea.
   */
  connectsTo?: string[];
  symbol?: PointSymbol;
  /** Symbol radius as a fraction of hexSize. */
  symbolSize?: number;
  /** An important place: its label is larger, and survives at overview detail. */
  major?: boolean;
}

/** Hooks for injecting custom SVG into a render. */
export interface StylePackPlugin {
  id: string;
  /** Returns markup to place inside `<defs>`. */
  renderDefs?(graph: RenderGraph, options: RenderOptions): string;
  /** Returns markup to append as an extra layer. */
  renderLayer?(graph: RenderGraph, options: RenderOptions): string;
}

export type NeatlineStyle = 'none' | 'single' | 'double';
export type GridMode = 'full' | 'ticks' | 'dots' | 'none';
/** Title lettered straight onto the paper, or reversed out of a dark bar. */
export type TitleStyle = 'cartouche' | 'banner';
/** IDs of the built-in style packs. */
export type BuiltInStyleId = 'watercolor' | 'topographic' | 'classic';

/** A copy of `T` in which everything is optional; arrays and functions are replaced whole. */
export type DeepPartial<T> = T extends readonly unknown[] | ((...args: never[]) => unknown)
  ? T
  : T extends object
    ? { [K in keyof T]?: DeepPartial<T[K]> }
    : T;

export interface StylePack {
  id: string;
  name: string;
  seed?: number;

  substrate: {
    background: string;
    landFill: string;
    landStroke?: string;
    paperGrainOpacity?: number;
    vignette?: boolean;
    neatline?: NeatlineStyle;
  };

  /**
   * Organic geometry knobs; amplitudes are fractions of hexSize. Relaxation and meander are base
   * values, which vary from hex to hex and from edge to edge.
   */
  geometry: {
    regionNoiseLowAmp: number;
    regionNoiseMedAmp: number;
    regionSmoothing: number;
    hexPathRelaxation: number;
    hexPathEdgeMargin: number;
    /** Furthest roads and railroads wander to either side of their smoothest course (default 0). */
    hexPathMeanderAmp?: number;
    riverRelaxation: number;
    riverMeanderAmp: number;
    /** Furthest a settlement may lie off the center of its hex (default 0, at most 0.2). */
    pointJitter?: number;
    /**
     * Run roads and railroads exactly through the settlements on their way (default true). If
     * false they may pass beside them, except where several lines meet in the same hex.
     */
    pinSettlements?: boolean;
  };

  terrain: Record<string, TerrainVisualRecipe>;
  terrainAliases?: Record<string, string>;

  grid: {
    mode: GridMode;
    stroke: string;
    /** Stroke width as a fraction of hexSize. */
    strokeWidth: number;
    opacity: number;
    showCoords: boolean;
    coordFont: string;
    coordOpacity: number;
  };

  typography: {
    titleFont: string;
    labelFont: string;
    labelHaloColor: string;
    /** Halo width as a fraction of hexSize. */
    labelHaloWidth: number;
    labelColor: string;
    waterLabelColor: string;
    /** Letter spacing in ems. */
    labelTracking?: number;
  };

  furniture: {
    showTitle: boolean;
    showCompass: boolean;
    titleStyle?: TitleStyle;
    /** Color of victory stars and the compass needle. */
    accentColor: string;
  };

  /**
   * With detail 'auto', the on-screen hex radius in pixels from which each layer is drawn, like a
   * CSS breakpoint. Each defaults to the size at which its preset level of detail begins.
   */
  minHexPx?: LayerBreakpoints;

  /** Styles names and symbols; see docs/label-css-design.md. */
  css?: string;

  plugins?: StylePackPlugin[];
}

/** Hex radii in pixels from which layers appear when the level of detail is 'auto'. */
export interface LayerBreakpoints {
  /** Hex coordinates. */
  coords?: number;
  /** Trees, reeds and other region-wide scatter. */
  scatter?: number;
  /** Fine touches: railroad sleepers, bank ripples, scalloped woodlines. */
  sleepers?: number;
  /** Setup badges. */
  badges?: number;
}
