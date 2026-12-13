import type { FeatureItem, MapModel } from '@hexmap/canvas';
import { type GeometryType, Hex, type TerrainStyle } from '@hexmap/core';
import { boundsOf, signedArea } from './polygon.js';
import type {
  Point,
  PointFeatureKind,
  RenderEdgeChain,
  RenderGraph,
  RenderHexCell,
  RenderHexPath,
  RenderHexside,
  RenderOutline,
  RenderPointFeature,
  RenderRegion,
} from './types.js';

export interface RenderGraphOptions {
  /** Hex circumradius in world units (default 44). */
  hexSize?: number;
}

const DEFAULT_HEX_SIZE = 44;

/** Terrain keys drawn as a settlement symbol rather than as an area. */
const SETTLEMENT_KEY = /(^|_)(city|town|village)$/;

/** Terrain keys drawn as a small overlay badge rather than as an area. */
const BADGE_KEY = /(^|_)setup$/;

/** How hex-geometry terrain is drawn. */
type HexTerrainRole = 'area' | 'path' | Exclude<PointFeatureKind, 'vertex'>;

/** Shared inputs of the extraction passes. */
interface GraphContext {
  model: MapModel;
  size: number;
  top: Hex.HexOrientation;
}

type VertexPair = [string, string];

// --- Geometry helpers -------------------------------------------------------

/** World position of a vertex, depending only on its ID so shared vertices match exactly. */
function vertexPosition(vertexId: string, { size, top }: GraphContext): Point {
  const centers = Hex.parseVertexId(vertexId).map((hex) => Hex.hexToPixel(hex, size, top));
  return {
    x: centers.reduce((sum, p) => sum + p.x, 0) / centers.length,
    y: centers.reduce((sum, p) => sum + p.y, 0) / centers.length,
  };
}

/** Endpoints of a hex's edge, in the same winding order as the hex's corners. */
function edgeVertexIds(hex: Hex.Cube, direction: number, top: Hex.HexOrientation): VertexPair {
  const [from, to] = Hex.edgeCorners(direction, top);
  return [Hex.getCanonicalVertexId(hex, from, top), Hex.getCanonicalVertexId(hex, to, top)];
}

function createHexside(edgeId: string, [from, to]: VertexPair, ctx: GraphContext): RenderHexside {
  const a = vertexPosition(from, ctx);
  const b = vertexPosition(to, ctx);
  return { edgeId, a, b, midpoint: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
}

/** The hexside `edgeId` as seen from `hexId`, or undefined when it does not border that hex. */
function hexsideOf(
  hexId: string,
  edgeId: string | undefined,
  ctx: GraphContext
): RenderHexside | undefined {
  if (edgeId === undefined) return undefined;
  const hex = Hex.hexFromId(hexId);
  const direction = Hex.boundaryDirection(hex, edgeId);
  if (direction === null) return undefined;
  return createHexside(edgeId, edgeVertexIds(hex, direction, ctx.top), ctx);
}

// --- Features ---------------------------------------------------------------

function hexTerrainRole(terrain: string, model: MapModel): HexTerrainRole {
  const def = model.terrainDefs('hex').get(terrain);
  // Edge terrain (e.g. a river) traced hex by hex is a line through those hexes, not an area.
  if (def?.path || (!def && model.terrainDefs('edge').has(terrain))) return 'path';
  if (SETTLEMENT_KEY.test(terrain)) return 'settlement';
  if (BADGE_KEY.test(terrain)) return 'badge';
  return 'area';
}

function terrainFeatures(model: MapModel, geometry: FeatureItem['geometryType']): FeatureItem[] {
  return model.features.filter((f) => f.geometryType === geometry && f.terrain !== '');
}

function groupByTerrain(features: FeatureItem[]): Map<string, FeatureItem[]> {
  const groups = new Map<string, FeatureItem[]>();
  for (const feature of features) {
    const group = groups.get(feature.terrain);
    if (group) group.push(feature);
    else groups.set(feature.terrain, [feature]);
  }
  return groups;
}

// --- Hex cells --------------------------------------------------------------

/** Records each area and badge feature on the cells it covers; later base terrain wins. */
function applyTerrain(cells: Map<string, RenderHexCell>, model: MapModel): void {
  for (const { terrain, hexIds } of terrainFeatures(model, 'hex')) {
    const role = hexTerrainRole(terrain, model);
    if (role === 'path' || role === 'settlement') continue;
    const isModifier = role === 'badge' || model.terrainDefs('hex').get(terrain)?.modifier === true;
    for (const cell of hexIds.flatMap((id) => cells.get(id) ?? [])) {
      if (!isModifier) cell.baseTerrain = terrain;
      else if (!cell.modifiers.includes(terrain)) cell.modifiers.push(terrain);
    }
  }
}

function buildHexCells({ model, size, top }: GraphContext): RenderHexCell[] {
  const { labelFormat, orientation, firstCol, firstRow } = model.grid;
  const cells = new Map<string, RenderHexCell>();
  for (const { id, elevation } of model.mesh.getAllHexes()) {
    const hex = Hex.hexFromId(id);
    const center = Hex.hexToPixel(hex, size, top);
    cells.set(id, {
      id,
      label: Hex.formatHexLabel(hex, labelFormat, orientation, firstCol, firstRow),
      center,
      corners: Hex.hexCorners(center, size, top),
      modifiers: [],
      elevation,
    });
  }
  applyTerrain(cells, model);
  return [...cells.values()];
}

// --- Regions ----------------------------------------------------------------

/** Removes and returns the hexes connected to `start` from `pool`. */
function takeConnected(start: string, pool: Set<string>): Set<string> {
  const connected = new Set([start]);
  pool.delete(start);
  // A Set iterates over members added during the loop, so it doubles as the work queue.
  for (const id of connected) {
    const hex = Hex.hexFromId(id);
    for (let direction = 0; direction < 6; direction++) {
      const neighborId = Hex.hexId(Hex.hexNeighbor(hex, direction));
      if (pool.delete(neighborId)) connected.add(neighborId);
    }
  }
  return connected;
}

/**
 * Walks the half-edges whose neighbor is outside `hexIds` into closed rings.
 * Three hexes meet at every vertex, so each has at most one outgoing boundary half-edge.
 */
function boundaryRings(hexIds: Set<string>, ctx: GraphContext): Point[][] {
  const successor = new Map<string, string>();
  for (const id of hexIds) {
    const hex = Hex.hexFromId(id);
    for (let direction = 0; direction < 6; direction++) {
      if (hexIds.has(Hex.hexId(Hex.hexNeighbor(hex, direction)))) continue;
      successor.set(...edgeVertexIds(hex, direction, ctx.top));
    }
  }

  const rings: Point[][] = [];
  for (const start of successor.keys()) {
    const ring: Point[] = [];
    let vertexId: string | undefined = start;
    while (vertexId !== undefined) {
      const next = successor.get(vertexId);
      if (next === undefined) break;
      ring.push(vertexPosition(vertexId, ctx));
      successor.delete(vertexId);
      vertexId = next;
    }
    rings.push(ring);
  }
  return rings;
}

/** Splits `pool` (which is emptied) into contiguous areas, each with its boundary. */
function outlineAreas(
  pool: Set<string>,
  ctx: GraphContext
): (RenderOutline & { hexIds: Set<string> })[] {
  const areas: (RenderOutline & { hexIds: Set<string> })[] = [];
  for (const start of pool) {
    const hexIds = takeConnected(start, pool);
    const rings = boundaryRings(hexIds, ctx);
    areas.push({
      hexIds,
      outer: rings.find((ring) => signedArea(ring) > 0) ?? [],
      holes: rings.filter((ring) => signedArea(ring) < 0),
    });
  }
  return areas;
}

interface TerrainArea {
  modifier: boolean;
  hexIds: Set<string>;
}

/** All hexes of each area terrain, whether or not they are contiguous. */
function collectAreas(cells: RenderHexCell[], model: MapModel): Map<string, TerrainArea> {
  const areas = new Map<string, TerrainArea>();
  const addToArea = (terrain: string, modifier: boolean, hexId: string) => {
    const area = areas.get(terrain);
    if (area) area.hexIds.add(hexId);
    else areas.set(terrain, { modifier, hexIds: new Set([hexId]) });
  };
  for (const { id, baseTerrain, modifiers } of cells) {
    if (baseTerrain !== undefined) addToArea(baseTerrain, false, id);
    for (const terrain of modifiers) {
      if (hexTerrainRole(terrain, model) === 'area') addToArea(terrain, true, id);
    }
  }
  return areas;
}

/** Distinct labels of the features that touch any of `hexIds`. */
function labelsWithin(hexIds: Set<string>, features: FeatureItem[]): string[] {
  const touching = features.filter((f) => f.hexIds.some((id) => hexIds.has(id)));
  return [...new Set(touching.flatMap(({ label }) => (label ? [label] : [])))];
}

function buildRegions(cells: RenderHexCell[], ctx: GraphContext): RenderRegion[] {
  const featuresByTerrain = groupByTerrain(terrainFeatures(ctx.model, 'hex'));
  const regions: RenderRegion[] = [];
  for (const [terrain, { modifier, hexIds: pool }] of collectAreas(cells, ctx.model)) {
    for (const { hexIds, outer, holes } of outlineAreas(pool, ctx)) {
      const [firstHexId] = hexIds;
      regions.push({
        id: `${terrain}:${firstHexId}`,
        terrain,
        modifier,
        labels: labelsWithin(hexIds, featuresByTerrain.get(terrain) ?? []),
        hexIds: [...hexIds],
        outer,
        holes,
      });
    }
  }
  return regions;
}

// --- Edge chains ------------------------------------------------------------

interface EdgeLink {
  edgeId: string;
  vertexIds: VertexPair;
  /** Position in authored order. */
  index: number;
  labels: Set<string>;
}

/** An edge link traversed in a particular direction. */
interface ChainStep {
  link: EdgeLink;
  from: string;
  to: string;
}

type Incidence = Map<string, EdgeLink[]>;

function collectEdgeLinks(features: FeatureItem[], { model, top }: GraphContext): EdgeLink[] {
  const links = new Map<string, EdgeLink>();
  for (const { edgeIds, label } of features) {
    for (const edgeId of edgeIds) {
      const { hexA, hexB, direction: voidDirection } = Hex.parseBoundaryId(edgeId);
      const direction = voidDirection ?? Hex.boundaryDirection(hexA, edgeId);
      const onMap = [hexA, hexB].some((hex) => hex && model.mesh.getHex(Hex.hexId(hex)));
      if (direction === null || !onMap) continue;

      const vertexIds = edgeVertexIds(hexA, direction, top);
      // Key on the endpoints: a border edge may be named with or without its off-map hex.
      const key = [...vertexIds].sort().join('|');
      const link = links.get(key) ?? {
        edgeId,
        vertexIds,
        index: links.size,
        labels: new Set<string>(),
      };
      if (label) link.labels.add(label);
      links.set(key, link);
    }
  }
  return [...links.values()];
}

/** Follows unused links onward from a vertex until the chain ends, closes or meets a junction. */
function followChain(start: string, incidence: Incidence, used: Set<EdgeLink>): ChainStep[] {
  const steps: ChainStep[] = [];
  let from = start;
  for (;;) {
    const incident = incidence.get(from) ?? [];
    const link = incident.length === 2 ? incident.find((l) => !used.has(l)) : undefined;
    if (!link) return steps;
    used.add(link);
    const to = link.vertexIds[0] === from ? link.vertexIds[1] : link.vertexIds[0];
    steps.push({ link, from, to });
    from = to;
  }
}

function reverseSteps(steps: ChainStep[]): ChainStep[] {
  return steps.map(({ link, from, to }) => ({ link, from: to, to: from })).reverse();
}

/** The maximal chain through `seed`, running in authored order. */
function traceChain(seed: EdgeLink, incidence: Incidence, used: Set<EdgeLink>): ChainStep[] {
  used.add(seed);
  const [from, to] = seed.vertexIds;
  const onward = followChain(to, incidence, used);
  const before = reverseSteps(followChain(from, incidence, used));
  const first: ChainStep = { link: seed, from, to };

  const isLoop = onward.length > 0 && before.length === 0 && onward[onward.length - 1].to === from;
  if (isLoop) {
    // Keep the seed first, and head for whichever of its neighbors was authored earlier.
    const runsBackward = onward[0].link.index > onward[onward.length - 1].link.index;
    return runsBackward ? [...reverseSteps([first]), ...reverseSteps(onward)] : [first, ...onward];
  }
  const steps = [...before, first, ...onward];
  return steps[0].link.index > steps[steps.length - 1].link.index ? reverseSteps(steps) : steps;
}

function buildEdgeChains(ctx: GraphContext): RenderEdgeChain[] {
  const chains: RenderEdgeChain[] = [];
  for (const [terrain, features] of groupByTerrain(terrainFeatures(ctx.model, 'edge'))) {
    const links = collectEdgeLinks(features, ctx);
    const incidence: Incidence = new Map();
    for (const link of links) {
      for (const id of link.vertexIds) incidence.set(id, [...(incidence.get(id) ?? []), link]);
    }
    const isJunction = (id: string) => (incidence.get(id)?.length ?? 0) > 2;

    const used = new Set<EdgeLink>();
    for (const seed of links) {
      if (used.has(seed)) continue;
      const steps = traceChain(seed, incidence, used);
      const vertexIds = [steps[0].from, ...steps.map((step) => step.to)];
      const end = vertexIds[vertexIds.length - 1];
      chains.push({
        id: `${terrain}:${steps[0].link.edgeId}`,
        terrain,
        labels: [...new Set(steps.flatMap(({ link }) => [...link.labels]))],
        edges: steps.map(({ link, from, to }) => createHexside(link.edgeId, [from, to], ctx)),
        vertexIds,
        vertices: vertexIds.map((id) => vertexPosition(id, ctx)),
        closed: vertexIds[0] === end,
        startJunction: isJunction(vertexIds[0]),
        endJunction: isJunction(end),
      });
    }
  }
  return chains;
}

// --- Hex paths --------------------------------------------------------------

function buildHexPaths(ctx: GraphContext): RenderHexPath[] {
  const { model, size, top } = ctx;
  const paths: RenderHexPath[] = [];
  for (const feature of terrainFeatures(model, 'hex')) {
    const { terrain, label, segments = [], segmentExits } = feature;
    if (hexTerrainRole(terrain, model) !== 'path') continue;

    segments.forEach((hexIds, i) => {
      const exits = segmentExits?.[i];
      const startEdge = hexsideOf(hexIds[0], exits?.startEdge, ctx);
      const endEdge = hexsideOf(hexIds[hexIds.length - 1], exits?.endEdge, ctx);
      if (hexIds.length < 2 && !startEdge && !endEdge) return;

      const hexes = hexIds.map(Hex.hexFromId);
      paths.push({
        id: `${terrain}:${feature.index}:${i}`,
        terrain,
        label,
        hexIds,
        centers: hexes.map((hex) => Hex.hexToPixel(hex, size, top)),
        // HexPath segments are connected, so consecutive hexes always share a hexside.
        crossings: hexes
          .slice(1)
          .map((hex, j) => hexsideOf(hexIds[j], Hex.getCanonicalBoundaryId(hexes[j], hex), ctx))
          .filter((side): side is RenderHexside => side !== undefined),
        startEdge,
        endEdge,
      });
    });
  }
  return paths;
}

// --- Point features ---------------------------------------------------------

function pointFeatureKind(feature: FeatureItem, model: MapModel): PointFeatureKind | undefined {
  if (feature.geometryType === 'vertex') return 'vertex';
  if (feature.geometryType !== 'hex') return undefined;
  const role = hexTerrainRole(feature.terrain, model);
  return role === 'settlement' || role === 'badge' ? role : undefined;
}

function buildPointFeatures(cells: RenderHexCell[], ctx: GraphContext): RenderPointFeature[] {
  const { model } = ctx;
  const centers = new Map(cells.map(({ id, center }) => [id, center]));
  const vertexOnMap = (id: string) =>
    Hex.parseVertexId(id).some((hex) => centers.has(Hex.hexId(hex)));

  const points = new Map<string, RenderPointFeature>();
  for (const feature of model.features) {
    const { terrain, label, tags, hexIds, vertexIds } = feature;
    const kind = terrain ? pointFeatureKind(feature, model) : undefined;
    if (!kind) continue;

    const locationIds =
      kind === 'vertex' ? vertexIds.filter(vertexOnMap) : hexIds.filter((id) => centers.has(id));
    locationIds.forEach((locationId, i) => {
      const id = `${terrain}:${locationId}`;
      // A multi-hex feature shows its label once, on its first location.
      const ownLabel = i === 0 ? label : undefined;
      const existing = points.get(id);
      if (existing) {
        existing.label ??= ownLabel;
        return;
      }
      const position = centers.get(locationId) ?? vertexPosition(locationId, ctx);
      points.set(id, { id, kind, terrain, locationId, position, label: ownLabel, tags });
    });
  }
  return [...points.values()];
}

// --- Map information --------------------------------------------------------

/** The styles a map suggests for its own terrain of one geometry, by terrain key. */
function advisoryStyles(model: MapModel, geometry: GeometryType): Record<string, TerrainStyle> {
  const definitions = Object.entries(model.document.getTerrain()[geometry] ?? {});
  return Object.fromEntries(
    definitions.flatMap(([key, { style }]) => (style ? [[key, style]] : []))
  );
}

/** Who made the map and when, as far as known. */
function creditsLine({ designer, publisher, date }: MapModel['metadata']): string | undefined {
  return [designer, publisher, date].filter(Boolean).join(' · ') || undefined;
}

// ----------------------------------------------------------------------------

/** Stage 1: extracts world-space cartographic primitives and their topology from a map. */
export function buildRenderGraph(model: MapModel, options: RenderGraphOptions = {}): RenderGraph {
  const size = options.hexSize ?? DEFAULT_HEX_SIZE;
  const top = Hex.orientationTop(model.grid.orientation);
  const ctx: GraphContext = { model, size, top };
  const hexes = buildHexCells(ctx);
  return {
    hexSize: size,
    orientation: top,
    bounds: boundsOf(hexes.flatMap((hex) => hex.corners)),
    title: model.metadata.title,
    subtitle: creditsLine(model.metadata),
    bearing: model.document.getLayout().georeference?.bearing ?? 0,
    terrainStyles: {
      hex: advisoryStyles(model, 'hex'),
      edge: advisoryStyles(model, 'edge'),
      vertex: advisoryStyles(model, 'vertex'),
    },
    land: outlineAreas(new Set(hexes.map(({ id }) => id)), ctx).map(({ outer, holes }) => ({
      outer,
      holes,
    })),
    hexes,
    regions: buildRegions(hexes, ctx),
    edgeChains: buildEdgeChains(ctx),
    hexPaths: buildHexPaths(ctx),
    points: buildPointFeatures(hexes, ctx),
  };
}
