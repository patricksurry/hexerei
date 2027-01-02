// The pipeline: buildRenderGraph extracts topology (stage 1), the functions of organic-geometry
// turn its primitives into natural curves and scatter (stage 2), and renderSvg composites them
// in the manner of a style pack (stage 3). Most callers only need renderSvg.
export {
  buildOrganicRegionPath,
  type EdgeChainOptions,
  type HexPathCrossing,
  type HexPathOptions,
  type OrganicCurve,
  type OrganicEdgeChain,
  type OrganicHexPath,
  type OrganicRegion,
  type PolylineSample,
  type RegionOptions,
  type ScatterOptions,
  type ScatterPoint,
  samplePolyline,
  scatterAcrossRegions,
  solveEdgeChain,
  solveHexPath,
} from './organic-geometry.js';
export { buildRenderGraph, hexTerrainRole, type RenderGraphOptions } from './render-graph.js';

export {
  classicStyle,
  createStylePack,
  STYLE_PACKS,
  topographicStyle,
  watercolorStyle,
} from './style-packs/index.js';
export { findForbiddenCss } from './stylesheet.js';
export { renderSvg } from './svg-renderer.js';

export type {
  BuiltInStyleId,
  DeepPartial,
  DetailLevel,
  FillPattern,
  GridMode,
  LayerBreakpoints,
  NeatlineStyle,
  OutlineMode,
  Point,
  PointFeatureKind,
  PointSymbol,
  RenderEdgeChain,
  RenderGraph,
  RenderHexCell,
  RenderHexPath,
  RenderHexside,
  RenderOptions,
  RenderOutline,
  RenderPointFeature,
  RenderRegion,
  ResolvedDetailLevel,
  ScatterGlyph,
  SheetMargin,
  SleeperStyle,
  StrokeLayer,
  StylePack,
  StylePackPlugin,
  TerrainTexture,
  TerrainVisualRecipe,
  TitleStyle,
  WorldRect,
} from './types.js';
