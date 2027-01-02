import type { FeatureItem, MapModel } from '@hexmap/canvas';
import { type GeometryType, Hex, type TerrainStyle } from '@hexmap/core';
import { ownValue } from './own-value.js';
import { boundsOf, signedArea } from './polygon.js';
import type {
  FeatureRef,
  Point,
  PointFeatureKind,
  RenderEdgeChain,
  RenderGraph,
  RenderHexCell,
  RenderHexPath,
  RenderHexside,
  RenderMapLabel,
  RenderOutline,
  RenderPointFeature,
  RenderRegion,
} from './types.js';

export interface RenderGraphOptions {
  /** Hex circumradius in world units (default 44). */
  hexSize?: number;
}

const DEFAULT_HEX_SIZE = 44;

/** Point terrain keys drawn as a settlement symbol; for maps without `kind`, also area keys. */
const SETTLEMENT_KEY = /(^|_)(city|town|village)$/;

/** Point terrain keys drawn as a small overlay badge; for maps without `kind`, also area keys. */
const BADGE_KEY = /(^|_)setup$/;

/** How hex-geometry terrain is drawn. */
type HexTerrainRole = 'area' | 'path' | Exclude<PointFeatureKind, 'vertex'>;

/** Where things are in world space. */
interface Geometry {
  size: number;
  top: Hex.HexOrientation;
}

/** Shared inputs of the extraction passes. */
interface GraphContext extends Geometry {
  model: MapModel;
  roleOf(terrain: string): HexTerrainRole;
}

type VertexPair = [string, string];

// --- Geometry helpers -------------------------------------------------------

/** World position of a vertex, depending only on its ID so shared vertices match exactly. */
function vertexPosition(vertexId: string, { size, top }: Geometry): Point {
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

function createHexside(edgeId: string, [from, to]: VertexPair, ctx: Geometry): RenderHexside {
  const a = vertexPosition(from, ctx);
  const b = vertexPosition(to, ctx);
  return { edgeId, a, b, midpoint: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
}

/** The hexside `edgeId` as seen from `hexId`, or undefined when it does not border that hex. */
function hexsideOf(
  hexId: string,
  edgeId: string | undefined,
  ctx: Geometry
): RenderHexside | undefined {
  if (edgeId === undefined) return undefined;
  const hex = Hex.hexFromId(hexId);
  const direction = Hex.boundaryDirection(hex, edgeId);
  if (direction === null) return undefined;
  return createHexside(edgeId, edgeVertexIds(hex, direction, ctx.top), ctx);
}

/** The hexes an atom touches, and where its name goes: hex center, hexside midpoint or vertex. */
function atomPlace(
  atomId: string,
  geometry: GeometryType,
  ctx: Geometry
): { hexIds: string[]; position: Point } | undefined {
  if (geometry === 'vertex') {
    const hexIds = Hex.parseVertexId(atomId).map(Hex.hexId);
    return { hexIds, position: vertexPosition(atomId, ctx) };
  }
  if (geometry === 'hex') {
    return { hexIds: [atomId], position: Hex.hexToPixel(Hex.hexFromId(atomId), ctx.size, ctx.top) };
  }
  const { hexA, hexB, direction } = Hex.parseBoundaryId(atomId);
  const side = direction ?? Hex.boundaryDirection(hexA, atomId);
  if (side === null) return undefined;
  const { midpoint } = createHexside(atomId, edgeVertexIds(hexA, side, ctx.top), ctx);
  const hexIds = [hexA, hexB].flatMap((hex) => (hex ? [Hex.hexId(hex)] : []));
  return { hexIds, position: midpoint };
}

/** The hexside that a hex shares with its neighbor, as seen from the hex. */
export function hexsideBetween(
  { hexSize, orientation }: RenderGraph,
  hexId: string,
  neighborId: string
): RenderHexside | undefined {
  const edgeId = Hex.getCanonicalBoundaryId(Hex.hexFromId(hexId), Hex.hexFromId(neighborId));
  return hexsideOf(hexId, edgeId, { size: hexSize, top: orientation });
}

// --- Features ---------------------------------------------------------------

function pointRoleByName(terrain: string): HexTerrainRole | undefined {
  if (SETTLEMENT_KEY.test(terrain)) return 'settlement';
  if (BADGE_KEY.test(terrain)) return 'badge';
  return undefined;
}

/** Follows the declared kind; names decide what kind of point, and stand in for a missing kind. */
export function hexTerrainRole(terrain: string, model: MapModel): HexTerrainRole {
  const def = model.terrainDefs('hex').get(terrain);
  // Edge terrain (e.g. a river) traced hex by hex is a line through those hexes, not an area.
  if (!def)
    return model.terrainDefs('edge').has(terrain) ? 'path' : (pointRoleByName(terrain) ?? 'area');
  if (def.kind === 'path') return 'path';
  if (def.kind === 'point') return pointRoleByName(terrain) ?? 'landmark';
  const declared = ownValue(model.document.getTerrain().hex ?? {}, terrain)?.kind;
  return declared === 'area' ? 'area' : (pointRoleByName(terrain) ?? 'area');
}

function memoize<T>(compute: (key: string) => T): (key: string) => T {
  const known = new Map<string, T>();
  return (key) => {
    if (!known.has(key)) known.set(key, compute(key));
    return known.get(key) as T;
  };
}

function terrainFeatures(model: MapModel, geometry: FeatureItem['geometryType']): FeatureItem[] {
  return model.features.filter((f) => f.geometryType === geometry && f.terrain !== '');
}

function idsOf({ id }: FeatureItem): string[] {
  return id ? [id] : [];
}

function buildLabelOwners({ model }: GraphContext): RenderGraph['labelOwners'] {
  const owners: RenderGraph['labelOwners'] = new Map();
  for (const [terrain, features] of groupByTerrain(model.features)) {
    const byLabel = new Map<string, FeatureRef>();
    owners.set(terrain, byLabel);
    for (const feature of features) {
      const { label, atomLabels = {}, tags } = feature;
      for (const name of new Set([label, ...Object.values(atomLabels)])) {
        if (!name) continue;
        const known = byLabel.get(name) ?? { ids: [], tags: [] };
        byLabel.set(name, {
          ids: [...known.ids, ...idsOf(feature)],
          tags: [...new Set([...known.tags, ...tags])],
        });
      }
    }
  }
  return owners;
}

function groupByTerrain(features: readonly FeatureItem[]): Map<string, FeatureItem[]> {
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
function applyTerrain(cells: Map<string, RenderHexCell>, { model, roleOf }: GraphContext): void {
  for (const { terrain, hexIds } of terrainFeatures(model, 'hex')) {
    const role = roleOf(terrain);
    if (role !== 'area' && role !== 'badge') continue;
    const isModifier = role === 'badge' || model.terrainDefs('hex').get(terrain)?.modifier === true;
    for (const cell of hexIds.flatMap((id) => cells.get(id) ?? [])) {
      if (!isModifier) cell.baseTerrain = terrain;
      else if (!cell.modifiers.includes(terrain)) cell.modifiers.push(terrain);
    }
  }
}

function buildHexCells(ctx: GraphContext): RenderHexCell[] {
  const { model, size, top } = ctx;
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
  applyTerrain(cells, ctx);
  return [...cells.values()];
}

// --- Regions ----------------------------------------------------------------

function neighborIds(hexId: string): string[] {
  const hex = Hex.hexFromId(hexId);
  return Array.from({ length: 6 }, (_, direction) => Hex.hexId(Hex.hexNeighbor(hex, direction)));
}

/** Removes and returns the hexes connected to `start` from `pool`. */
function takeConnected(start: string, pool: Set<string>): Set<string> {
  const connected = new Set([start]);
  pool.delete(start);
  // A Set iterates over members added during the loop, so it doubles as the work queue.
  for (const id of connected) {
    for (const neighborId of neighborIds(id)) {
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
function collectAreas(cells: RenderHexCell[], { roleOf }: GraphContext): Map<string, TerrainArea> {
  const areas = new Map<string, TerrainArea>();
  const addToArea = (terrain: string, modifier: boolean, hexId: string) => {
    const area = areas.get(terrain);
    if (area) area.hexIds.add(hexId);
    else areas.set(terrain, { modifier, hexIds: new Set([hexId]) });
  };
  for (const { id, baseTerrain, modifiers } of cells) {
    if (baseTerrain !== undefined) addToArea(baseTerrain, false, id);
    for (const terrain of modifiers) {
      if (roleOf(terrain) === 'area') addToArea(terrain, true, id);
    }
  }
  return areas;
}

/** Steps from each of `hexIds` to the nearest hex outside them. */
function depthsWithin(hexIds: Set<string>): Map<string, number> {
  const depths = new Map<string, number>();
  for (const id of hexIds) {
    if (neighborIds(id).some((neighbor) => !hexIds.has(neighbor))) depths.set(id, 1);
  }
  // A Map iterates over entries added during the loop, so it doubles as the work queue.
  for (const [id, depth] of depths) {
    for (const neighbor of neighborIds(id)) {
      if (hexIds.has(neighbor) && !depths.has(neighbor)) depths.set(neighbor, depth + 1);
    }
  }
  return depths;
}

/** Center of the hex deepest inside `hexIds`; of equally deep ones, that nearest their middle. */
function innermostHex(
  hexIds: Iterable<string>,
  { size, top }: Geometry
): { id: string; center: Point } {
  const ids = new Set(hexIds);
  const depths = depthsWithin(ids);
  const centers = [...ids].map((id) => ({
    id,
    center: Hex.hexToPixel(Hex.hexFromId(id), size, top),
    depth: depths.get(id) ?? 0,
  }));
  const middle = {
    x: centers.reduce((sum, { center }) => sum + center.x, 0) / centers.length,
    y: centers.reduce((sum, { center }) => sum + center.y, 0) / centers.length,
  };
  const remoteness = ({ x, y }: Point) => Math.hypot(x - middle.x, y - middle.y);
  return centers.reduce((best, candidate) => {
    if (candidate.depth !== best.depth) return candidate.depth > best.depth ? candidate : best;
    return remoteness(candidate.center) < remoteness(best.center) ? candidate : best;
  });
}

/** Distinct labels of the features that touch any of `hexIds`. */
function labelsWithin(hexIds: Set<string>, features: FeatureItem[]): string[] {
  const touching = features.filter((f) => f.hexIds.some((id) => hexIds.has(id)));
  return [...new Set(touching.flatMap(({ label }) => (label ? [label] : [])))];
}

/** The inline labels that `features` give to hexes among `hexIds`, as [hexId, label]. */
function atomLabelsWithin(hexIds: Set<string>, features: FeatureItem[]): [string, string][] {
  return features.flatMap(({ atomLabels = {} }) =>
    Object.entries(atomLabels).filter(([id]) => hexIds.has(id))
  );
}

function buildRegions(cells: RenderHexCell[], ctx: GraphContext): RenderRegion[] {
  const featuresByTerrain = groupByTerrain(terrainFeatures(ctx.model, 'hex'));
  const regions: RenderRegion[] = [];
  for (const [terrain, { modifier, hexIds: pool }] of collectAreas(cells, ctx)) {
    const features = featuresByTerrain.get(terrain) ?? [];
    for (const { hexIds, outer, holes } of outlineAreas(pool, ctx)) {
      const [firstHexId] = hexIds;
      // A hex named inline, e.g. `... fill 1621[Pripet Marshes]`, is where the name goes.
      const named = atomLabelsWithin(hexIds, features);
      const featureLabels = labelsWithin(hexIds, features);
      const anchor = innermostHex(named.length > 0 ? [named[0][0]] : hexIds, ctx);
      regions.push({
        id: `${terrain}:${firstHexId}`,
        terrain,
        modifier,
        labels: [...new Set([...featureLabels, ...named.map(([, label]) => label)])],
        hexIds: [...hexIds],
        outer,
        holes,
        labelHexId: anchor.id,
        labelAnchor: anchor.center,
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
    if (ctx.roleOf(terrain) !== 'path') continue;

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

function pointFeatureKind(feature: FeatureItem, ctx: GraphContext): PointFeatureKind | undefined {
  if (feature.geometryType === 'vertex') return 'vertex';
  if (feature.geometryType !== 'hex') return undefined;
  const role = ctx.roleOf(feature.terrain);
  return role === 'area' || role === 'path' ? undefined : role;
}

/** Whether a later point of this terrain replaces the earlier exclusive point in its hex. */
function isExclusivePoint(terrain: string, model: MapModel): boolean {
  const def = model.terrainDefs('hex').get(terrain);
  return def?.kind === 'point' && !def.modifier;
}

function buildPointFeatures(cells: RenderHexCell[], ctx: GraphContext): RenderPointFeature[] {
  const { model } = ctx;
  const centers = new Map(cells.map(({ id, center }) => [id, center]));
  const vertexOnMap = (id: string) =>
    Hex.parseVertexId(id).some((hex) => centers.has(Hex.hexId(hex)));

  const points = new Map<string, RenderPointFeature>();
  /** The ID of the exclusive point in each hex. */
  const exclusive = new Map<string, string>();
  for (const feature of model.features) {
    const { terrain, label, tags, hexIds, vertexIds } = feature;
    const kind = terrain ? pointFeatureKind(feature, ctx) : undefined;
    if (!kind) continue;
    const replaces = kind !== 'vertex' && isExclusivePoint(terrain, model);

    const locationIds =
      kind === 'vertex' ? vertexIds.filter(vertexOnMap) : hexIds.filter((id) => centers.has(id));
    locationIds.forEach((locationId, i) => {
      const id = `${terrain}:${locationId}`;
      // An inline atom label names its own location; otherwise a multi-hex feature shows its
      // label once, on its first location.
      const ownLabel = feature.atomLabels?.[locationId] ?? (i === 0 ? label : undefined);
      const existing = points.get(id);
      if (existing) {
        existing.label ??= ownLabel;
        existing.ids.push(...idsOf(feature));
        return;
      }
      if (replaces) {
        points.delete(exclusive.get(locationId) ?? '');
        exclusive.set(locationId, id);
      }
      const position = centers.get(locationId) ?? vertexPosition(locationId, ctx);
      const ids = idsOf(feature);
      points.set(id, { id, kind, terrain, locationId, position, label: ownLabel, ids, tags });
    });
  }
  return [...points.values()];
}

// --- Label-only features ----------------------------------------------------

/** The hexes of a feature in order, when they form a single open line on the map. */
function lineOf({ segments = [] }: FeatureItem, onMap: (id: string) => boolean): string[] {
  const [line, ...others] = segments;
  const isOpenLine = line && others.length === 0 && line[0] !== line[line.length - 1];
  const hexIds = isOpenLine ? line.filter(onMap) : [];
  return hexIds.length > 1 ? hexIds : [];
}

/** The label of a whole feature: along its line of hexes, or centered within them. */
function featureMapLabel(
  feature: FeatureItem,
  centers: Map<string, Point>,
  ctx: GraphContext
): RenderMapLabel[] {
  const { label, geometryType, index } = feature;
  const onMap = (id: string) => centers.has(id);
  const hexIds = feature.hexIds.filter(onMap);
  if (!label || geometryType !== 'hex' || hexIds.length === 0) return [];
  const line = lineOf(feature, onMap).flatMap((id) => centers.get(id) ?? []);
  const { id: hexId, center } = innermostHex(hexIds, ctx);
  const path = line.length > 0 ? line : undefined;
  return [
    {
      id: `label:${index}`,
      text: label,
      hexIds,
      path,
      position: center,
      hexId: path ? undefined : hexId,
      ids: idsOf(feature),
      tags: feature.tags,
    },
  ];
}

/** A label centered on each atom that the feature names inline, where it is on the map. */
function atomMapLabels(
  feature: FeatureItem,
  centers: Map<string, Point>,
  ctx: GraphContext
): RenderMapLabel[] {
  const { index, geometryType, tags, atomLabels = {} } = feature;
  return Object.entries(atomLabels).flatMap(([atomId, text]) => {
    const place = atomPlace(atomId, geometryType, ctx);
    const hexIds = place?.hexIds.filter((id) => centers.has(id)) ?? [];
    if (!place || hexIds.length === 0) return [];
    return [
      {
        id: `label:${index}:${atomId}`,
        text,
        hexIds,
        position: place.position,
        hexId: geometryType === 'hex' ? atomId : undefined,
        ids: idsOf(feature),
        tags,
      },
    ];
  });
}

function buildMapLabels(cells: RenderHexCell[], ctx: GraphContext): RenderMapLabel[] {
  const centers = new Map(cells.map(({ id, center }) => [id, center]));
  return ctx.model.features.flatMap((feature) =>
    feature.terrain === ''
      ? [...featureMapLabel(feature, centers, ctx), ...atomMapLabels(feature, centers, ctx)]
      : []
  );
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
  const ctx: GraphContext = {
    model,
    size,
    top,
    roleOf: memoize((terrain) => hexTerrainRole(terrain, model)),
  };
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
    mapLabels: buildMapLabels(hexes, ctx),
    labelOwners: buildLabelOwners(ctx),
  };
}
