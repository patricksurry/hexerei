/**
 * Finds the usual mistakes of a traced or extracted map, for the X-Ray / Audit view: paths that
 * stop short of anything, and settlements without a name.
 */
import { Hex } from '@hexmap/core';
import type { Point, RenderGraph, RenderHexCell } from '@hexmap/renderer';

export type AuditIssueKind = 'dangling-endpoint' | 'unlabeled-settlement';

export interface AuditIssue {
  kind: AuditIssueKind;
  position: Point;
  /** The hex the issue is in, or beside for a hexside path. */
  hexLabel: string;
  message: string;
}

export interface AuditOptions {
  /** Whether a terrain is water a river or road may run into. */
  isWater: (terrain: string) => boolean;
}

/** Corners of neighboring hexes coincide up to rounding. */
function cornerKey({ x, y }: Point): string {
  return `${Math.round(x * 1000)},${Math.round(y * 1000)}`;
}

class MapIndex {
  readonly hexes = new Map<string, RenderHexCell>();

  private readonly corners = new Map<string, RenderHexCell[]>();

  constructor(
    graph: RenderGraph,
    private readonly options: AuditOptions
  ) {
    for (const hex of graph.hexes) {
      this.hexes.set(hex.id, hex);
      for (const corner of hex.corners) {
        const key = cornerKey(corner);
        this.corners.set(key, [...(this.corners.get(key) ?? []), hex]);
      }
    }
  }

  isWater(hex: RenderHexCell | undefined): boolean {
    return hex?.baseTerrain !== undefined && this.options.isWater(hex.baseTerrain);
  }

  neighbors(id: string): (RenderHexCell | undefined)[] {
    const cube = Hex.hexFromId(id);
    return Array.from({ length: 6 }, (_, dir) =>
      this.hexes.get(Hex.hexId(Hex.hexNeighbor(cube, dir)))
    );
  }

  /** The on-map hexes meeting at a corner. */
  around(vertex: Point): RenderHexCell[] {
    return this.corners.get(cornerKey(vertex)) ?? [];
  }
}

function hexPathIssues(graph: RenderGraph, index: MapIndex): AuditIssue[] {
  const pointHexes = new Set(graph.points.map((point) => point.locationId));
  const isOpenEnd = (id: string, pathId: string): boolean => {
    const neighbors = index.neighbors(id);
    const meetsOtherPath = graph.hexPaths.some((p) => p.id !== pathId && p.hexIds.includes(id));
    return !(
      pointHexes.has(id) ||
      meetsOtherPath ||
      neighbors.some((n) => n === undefined) ||
      index.isWater(index.hexes.get(id)) ||
      neighbors.some((n) => index.isWater(n))
    );
  };
  return graph.hexPaths.flatMap((path) => {
    const ends = [
      path.startEdge ? undefined : path.hexIds[0],
      path.endEdge ? undefined : path.hexIds.at(-1),
    ];
    return ends
      .filter((id): id is string => id !== undefined && isOpenEnd(id, path.id))
      .map((id) => {
        const hex = index.hexes.get(id) as RenderHexCell;
        return {
          kind: 'dangling-endpoint' as const,
          position: hex.center,
          hexLabel: hex.label,
          message: `${path.terrain} ends at ${hex.label} without meeting anything`,
        };
      });
  });
}

function edgeChainIssues(graph: RenderGraph, index: MapIndex): AuditIssue[] {
  return graph.edgeChains
    .filter((chain) => !chain.closed)
    .flatMap((chain) => {
      const ends = [
        { vertex: chain.vertices[0], id: chain.vertexIds[0], junction: chain.startJunction },
        { vertex: chain.vertices.at(-1), id: chain.vertexIds.at(-1), junction: chain.endJunction },
      ];
      return ends.flatMap(({ vertex, id, junction }) => {
        if (!vertex || junction) return [];
        const around = index.around(vertex);
        const meetsOtherChain = graph.edgeChains.some(
          (other) => other.id !== chain.id && id !== undefined && other.vertexIds.includes(id)
        );
        const onBorder = around.length < 3;
        if (onBorder || meetsOtherChain || around.some((hex) => index.isWater(hex))) return [];
        return [
          {
            kind: 'dangling-endpoint' as const,
            position: vertex,
            hexLabel: around[0].label,
            message: `${chain.terrain} ends beside ${around[0].label} without meeting anything`,
          },
        ];
      });
    });
}

function settlementIssues(graph: RenderGraph, index: MapIndex): AuditIssue[] {
  return graph.points
    .filter((point) => point.kind === 'settlement' && !point.label)
    .map((point) => {
      const label = index.hexes.get(point.locationId)?.label ?? point.locationId;
      return {
        kind: 'unlabeled-settlement' as const,
        position: point.position,
        hexLabel: label,
        message: `${point.terrain} at ${label} has no name`,
      };
    });
}

export function auditMap(graph: RenderGraph, options: AuditOptions): AuditIssue[] {
  const index = new MapIndex(graph, options);
  return [
    ...hexPathIssues(graph, index),
    ...edgeChainIssues(graph, index),
    ...settlementIssues(graph, index),
  ];
}
