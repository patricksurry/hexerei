/**
 * Geometry of the map stage: pan and zoom, which hex, hexside or vertex is under the pointer
 * and which features are there, and the outline of a feature for highlighting.
 */
import {
  type FeatureItem,
  type HitResult,
  hitTest,
  type MapModel,
  type ViewportState,
} from '@hexmap/canvas';
import { type GeometryType, Hex } from '@hexmap/core';
import type { Point, RenderGraph, RenderHexCell, WorldRect } from '@hexmap/renderer';
import { hexPathFor, type MapAtom } from './yaml-mutations';

/** Places the rendered sheet on the stage: stage = (world - sheet min) × scale + (x, y). */
export interface StageView {
  scale: number;
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

const MIN_SCALE = 0.02;
const MAX_SCALE = 40;

function clampScale(scale: number): number {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));
}

/** The world rectangle of a rendered SVG, from its viewBox. */
export function parseViewBox(svg: string): WorldRect | undefined {
  const match = /viewBox="([^"]+)"/.exec(svg);
  if (!match) return undefined;
  const [minX, minY, width, height] = match[1]
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  return { minX, minY, maxX: minX + width, maxY: minY + height };
}

export function fitView(sheet: WorldRect, stage: Size, margin = 16): StageView {
  const width = sheet.maxX - sheet.minX;
  const height = sheet.maxY - sheet.minY;
  const scale = Math.min((stage.width - 2 * margin) / width, (stage.height - 2 * margin) / height);
  return {
    scale,
    x: (stage.width - width * scale) / 2,
    y: (stage.height - height * scale) / 2,
  };
}

/** A corner of the scan to look at closely. */
export interface ScanFocus {
  corner: 'top-left' | 'bottom-right';
  /** Where that corner is, in world units. */
  at: Point;
  /** How much of the world to show across the stage. */
  width: number;
}

/** Puts a corner of the scan in the same corner of the stage. */
export function focusView(
  sheet: WorldRect,
  stage: Size,
  { corner, at, width }: ScanFocus,
  margin = 16
): StageView {
  const scale = clampScale(stage.width / width);
  const isStart = corner === 'top-left';
  return {
    scale,
    x: (isStart ? margin : stage.width - margin) - (at.x - sheet.minX) * scale,
    y: (isStart ? margin : stage.height - margin) - (at.y - sheet.minY) * scale,
  };
}

/** Zooms by a factor, keeping the world point under `anchor` (in stage pixels) in place. */
export function zoomView(view: StageView, anchor: Point, factor: number): StageView {
  const scale = clampScale(view.scale * factor);
  const applied = scale / view.scale;
  return {
    scale,
    x: anchor.x - (anchor.x - view.x) * applied,
    y: anchor.y - (anchor.y - view.y) * applied,
  };
}

export function panView(view: StageView, dx: number, dy: number): StageView {
  return { ...view, x: view.x + dx, y: view.y + dy };
}

export function stageToWorld(view: StageView, sheet: WorldRect, p: Point): Point {
  return {
    x: (p.x - view.x) / view.scale + sheet.minX,
    y: (p.y - view.y) / view.scale + sheet.minY,
  };
}

export function hexAtPoint(graph: RenderGraph, p: Point): RenderHexCell | undefined {
  const id = Hex.hexId(Hex.pixelToHex(p, graph.hexSize, graph.orientation));
  return graph.hexes.find((hex) => hex.id === id);
}

/** The hex of the map whose center is closest to a point, which may be off the map. */
export function hexNearest(graph: RenderGraph, p: Point): RenderHexCell | undefined {
  const distance = ({ center }: RenderHexCell) => Math.hypot(center.x - p.x, center.y - p.y);
  const [first, ...rest] = graph.hexes;
  return rest.reduce((best, hex) => (distance(hex) < distance(best) ? hex : best), first);
}

/** In canvas hit-testing's space, where a hex has a radius of 1, and stage = world. */
const UNIT_VIEW: ViewportState = { center: { x: 0, y: 0 }, zoom: 1, width: 0, height: 0 };
/** How far a snapped point moves back toward its hex, so it lies clearly within it. */
const SNAP_INSET = 0.02;

function atomOfHit(hit: HitResult): MapAtom | undefined {
  if (hit.type === 'hex') return { id: hit.hexId, geometry: 'hex' };
  if (hit.type === 'edge') return { id: hit.boundaryId, geometry: 'edge' };
  if (hit.type === 'vertex') return { id: hit.vertexId, geometry: 'vertex' };
  return undefined;
}

/** The point among `candidates` nearest `p`, moved slightly toward `center`. */
function snapped(p: Point, center: Point, candidates: Point[]): Point {
  const nearest = candidates.reduce((best, c) =>
    Math.hypot(c.x - p.x, c.y - p.y) < Math.hypot(best.x - p.x, best.y - p.y) ? c : best
  );
  return {
    x: nearest.x + (center.x - nearest.x) * SNAP_INSET,
    y: nearest.y + (center.y - nearest.y) * SNAP_INSET,
  };
}

/**
 * The hex, hexside or vertex under a world point, as canvas hit-testing finds it: a vertex or a
 * hexside when the point is close to one, else the hex. With a `geometry`, the nearest atom of
 * that geometry instead, wherever in its hex the point is.
 */
export function atomAtPoint(
  model: MapModel,
  graph: RenderGraph,
  p: Point,
  geometry?: GeometryType
): MapAtom | undefined {
  const unit = { x: p.x / graph.hexSize, y: p.y / graph.hexSize };
  const top = graph.orientation;
  const center = Hex.hexToPixel(Hex.pixelToHex(unit, 1, top), 1, top);
  const target =
    geometry === 'edge'
      ? snapped(unit, center, Hex.hexEdgeMidpoints(center, 1, top))
      : geometry === 'vertex'
        ? snapped(unit, center, Hex.hexCorners(center, 1, top))
        : geometry === 'hex'
          ? center
          : unit;
  const atom = atomOfHit(hitTest(target, UNIT_VIEW, model));
  if (!atom || (geometry !== undefined && atom.geometry !== geometry)) return undefined;
  return atom.geometry === 'edge' ? canonicalEdge(model, atom) : atom;
}

/**
 * The hexside's ID as HexPath writes it, which is how features are indexed. Hit-testing names a
 * hexside on the edge of the map differently.
 */
function canonicalEdge(model: MapModel, atom: MapAtom): MapAtom {
  const hexPath = hexPathFor(model);
  const [id] = hexPath.resolve(hexPath.idToAtom(atom.id, 'edge')).items;
  return { id, geometry: 'edge' };
}

/** The features at an atom, topmost first, leaving out the `@all` base. */
export function featuresAt(model: MapModel, { id, geometry }: MapAtom): number[] {
  const features =
    geometry === 'hex'
      ? model.featuresAtHex(id)
      : geometry === 'edge'
        ? model.featuresAtEdge(id)
        : model.featuresAtVertex(id);
  return features
    .filter((feature) => !feature.isBase)
    .map((feature) => feature.index)
    .reverse();
}

/** The geometry of a feature's atoms, or undefined while it has none. */
export function featureGeometry(feature: FeatureItem | undefined): GeometryType | undefined {
  if (!feature) return undefined;
  const count = feature.hexIds.length + feature.edgeIds.length + feature.vertexIds.length;
  return count > 0 ? feature.geometryType : undefined;
}

/** What a click picked: the atom, the features there, and which of them is chosen. */
export interface MapPick {
  atom: MapAtom;
  features: number[];
  position: number;
}

/**
 * The features under a click. Clicking the same atom again moves on to the next feature there; a
 * hexside or vertex that no feature uses gives way to its hex.
 */
export function pickAt(
  model: MapModel,
  graph: RenderGraph,
  p: Point,
  previous?: MapPick
): MapPick | undefined {
  let atom = atomAtPoint(model, graph, p);
  let features = atom ? featuresAt(model, atom) : [];
  if (atom && atom.geometry !== 'hex' && features.length === 0) {
    atom = atomAtPoint(model, graph, p, 'hex');
    features = atom ? featuresAt(model, atom) : [];
  }
  if (!atom) return undefined;
  const again = previous?.atom.id === atom.id && previous.features.join() === features.join();
  const position = again && features.length > 0 ? (previous.position + 1) % features.length : 0;
  return { atom, features, position };
}

export interface FeatureHighlight {
  /** Corner rings of the feature's hexes. */
  hexes: Point[][];
  /** Endpoints of the feature's hexsides. */
  edges: [Point, Point][];
  /** Positions of the feature's vertices. */
  vertices: Point[];
}

function hexsideEndpoints(graph: RenderGraph, edgeId: string): [Point, Point] | undefined {
  const { hexA, direction } = Hex.parseBoundaryId(edgeId);
  const dir = direction ?? Hex.boundaryDirection(hexA, edgeId);
  return dir === null ? undefined : Hex.edgeEndpoints(hexA, dir, graph.hexSize, graph.orientation);
}

function vertexPosition({ hexSize, orientation }: RenderGraph, vertexId: string): Point {
  const centers = Hex.parseVertexId(vertexId).map((cube) =>
    Hex.hexToPixel(cube, hexSize, orientation)
  );
  return {
    x: centers.reduce((sum, c) => sum + c.x, 0) / centers.length,
    y: centers.reduce((sum, c) => sum + c.y, 0) / centers.length,
  };
}

export function featureHighlight(
  graph: RenderGraph,
  feature: FeatureItem | undefined
): FeatureHighlight {
  if (!feature) return { hexes: [], edges: [], vertices: [] };
  const hexIds = new Set(feature.hexIds);
  return {
    hexes: graph.hexes.filter((hex) => hexIds.has(hex.id)).map((hex) => hex.corners),
    edges: feature.edgeIds
      .map((id) => hexsideEndpoints(graph, id))
      .filter((edge): edge is [Point, Point] => edge !== undefined),
    vertices: feature.vertexIds.map((id) => vertexPosition(graph, id)),
  };
}
