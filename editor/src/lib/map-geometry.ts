/**
 * Geometry of the map stage: pan and zoom, which hex is under the pointer, which feature a hex
 * belongs to, and the outline of a feature for highlighting.
 */
import type { FeatureItem, MapModel } from '@hexmap/canvas';
import { Hex } from '@hexmap/core';
import type { Point, RenderGraph, RenderHexCell, WorldRect } from '@hexmap/renderer';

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

/** Zooms by a factor, keeping the world point under `anchor` (in stage pixels) in place. */
export function zoomView(view: StageView, anchor: Point, factor: number): StageView {
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, view.scale * factor));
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

/** The feature a click on a hex jumps to: the last that names it, else the `@all` base. */
export function featureAtHex(model: MapModel, hexId: string): number | undefined {
  const features = model.featuresAtHex(hexId);
  const named = features.filter((feature) => !feature.isBase);
  return (named.at(-1) ?? features.at(-1))?.index;
}

export interface FeatureHighlight {
  /** Corner rings of the feature's hexes. */
  hexes: Point[][];
  /** Endpoints of the feature's hexsides. */
  edges: [Point, Point][];
}

function hexsideEndpoints(graph: RenderGraph, edgeId: string): [Point, Point] | undefined {
  const { hexA, direction } = Hex.parseBoundaryId(edgeId);
  const dir = direction ?? Hex.boundaryDirection(hexA, edgeId);
  return dir === null ? undefined : Hex.edgeEndpoints(hexA, dir, graph.hexSize, graph.orientation);
}

export function featureHighlight(
  graph: RenderGraph,
  feature: FeatureItem | undefined
): FeatureHighlight {
  if (!feature) return { hexes: [], edges: [] };
  const hexIds = new Set(feature.hexIds);
  return {
    hexes: graph.hexes.filter((hex) => hexIds.has(hex.id)).map((hex) => hex.corners),
    edges: feature.edgeIds
      .map((id) => hexsideEndpoints(graph, id))
      .filter((edge): edge is [Point, Point] => edge !== undefined),
  };
}
