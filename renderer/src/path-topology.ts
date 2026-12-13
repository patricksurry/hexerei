import type { RenderHexPath } from './types.js';

/**
 * Hexes where paths meet: those visited by several paths, or repeatedly by the same one. Paths
 * have to run exactly through their centers, or a branch would end short of the through line.
 */
export function findJunctions(paths: RenderHexPath[]): Set<string> {
  const visited = new Set<string>();
  const junctions = new Set<string>();
  for (const hexId of paths.flatMap((path) => path.hexIds)) {
    if (visited.has(hexId)) junctions.add(hexId);
    visited.add(hexId);
  }
  return junctions;
}

/** The part of a path from hex `from` to hex `to`, with any border exit at those ends. */
function pathSection(path: RenderHexPath, from: number, to: number): RenderHexPath {
  const isWhole = from === 0 && to === path.hexIds.length - 1;
  if (isWhole) return path;
  return {
    ...path,
    id: `${path.id}:${from}`,
    hexIds: path.hexIds.slice(from, to + 1),
    centers: path.centers.slice(from, to + 1),
    crossings: path.crossings.slice(from, to),
    startEdge: from === 0 ? path.startEdge : undefined,
    endEdge: to === path.hexIds.length - 1 ? path.endEdge : undefined,
  };
}

/**
 * Cuts out track that an earlier path of the same terrain already covers, so that the sleepers
 * and translucent strokes of lines sharing a route do not pile up. Cuts fall on junctions.
 */
export function withoutSharedTrack(paths: RenderHexPath[]): RenderHexPath[] {
  const covered = new Set<string>();
  return paths.flatMap((path) => {
    const sections: RenderHexPath[] = [];
    let from = 0;
    const endSection = (to: number) => {
      const section = pathSection(path, from, to);
      if (section.crossings.length > 0 || section.startEdge || section.endEdge) {
        sections.push(section);
      }
      from = to + 1;
    };
    path.crossings.forEach(({ edgeId }, i) => {
      const key = `${path.terrain}|${edgeId}`;
      if (covered.has(key)) endSection(i);
      covered.add(key);
    });
    endSection(path.hexIds.length - 1);
    return sections;
  });
}
