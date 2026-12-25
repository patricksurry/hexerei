import { Hex } from '@hexmap/core';
import type { RenderContext } from './render-context.js';
import { hexsideBetween } from './render-graph.js';
import type { Point, RenderHexCell, RenderHexPath, RenderHexside } from './types.js';

function unit({ x, y }: Point): Point {
  const length = Math.hypot(x, y);
  return length > 0 ? { x: x / length, y: y / length } : { x: 0, y: 0 };
}

/**
 * The hexside through which a line ending in `endId` runs on into a neighboring target area:
 * the one straight ahead, as it arrives from `previousId`. None if it ends within such an area.
 */
function shoreside(
  endId: string,
  previousId: string | undefined,
  cells: Map<string, RenderHexCell>,
  isTarget: (cell: RenderHexCell) => boolean,
  ctx: RenderContext
): RenderHexside | undefined {
  const end = cells.get(endId);
  if (!end || isTarget(end)) return undefined;
  const previous = previousId === undefined ? undefined : cells.get(previousId);
  const heading = unit({
    x: end.center.x - (previous?.center.x ?? end.center.x),
    y: end.center.y - (previous?.center.y ?? end.center.y),
  });
  const hex = Hex.hexFromId(endId);
  const shores = Array.from({ length: 6 }, (_, direction) =>
    cells.get(Hex.hexId(Hex.hexNeighbor(hex, direction)))
  ).filter((cell): cell is RenderHexCell => cell !== undefined && isTarget(cell));
  const ahead = (cell: RenderHexCell) => {
    const toward = unit({ x: cell.center.x - end.center.x, y: cell.center.y - end.center.y });
    return toward.x * heading.x + toward.y * heading.y;
  };
  const best = shores.reduce<RenderHexCell | undefined>(
    (a, b) => (a === undefined || ahead(b) > ahead(a) ? b : a),
    undefined
  );
  return best && hexsideBetween(ctx.graph, endId, best.id);
}

/**
 * Runs the ends of lines traced hex by hex, such as rivers, on to the shore of the areas their
 * recipe `connectsTo` when they end beside one without an explicit exit.
 */
export function connectToShores(paths: RenderHexPath[], ctx: RenderContext): RenderHexPath[] {
  const cells = new Map(ctx.graph.hexes.map((cell) => [cell.id, cell]));
  return paths.map((path) => {
    const targets = ctx.recipeFor(path.terrain, ['hex', 'edge']).connectsTo ?? [];
    if (targets.length === 0) return path;
    const isTarget = ({ baseTerrain }: RenderHexCell) =>
      baseTerrain !== undefined && targets.includes(ctx.recipeKeyOf(baseTerrain) ?? '');
    const { hexIds } = path;
    const last = hexIds.length - 1;
    return {
      ...path,
      startEdge: path.startEdge ?? shoreside(hexIds[0], hexIds[1], cells, isTarget, ctx),
      endEdge: path.endEdge ?? shoreside(hexIds[last], hexIds[last - 1], cells, isTarget, ctx),
    };
  });
}
