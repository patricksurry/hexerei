import { describe, expect, it } from 'vitest';
import { findJunctions, withoutSharedTrack } from './path-topology.js';
import { graphOf } from './test-fixtures.js';

const networkOf = (...routes: string[]) => {
  const graph = graphOf(routes.map((at) => `at: "${at}", terrain: road`));
  const idOf = new Map(graph.hexes.map(({ id, label }) => [label, id]));
  const labelOf = new Map(graph.hexes.map(({ id, label }) => [id, label]));
  const labelled = (ids: Iterable<string>) => [...ids].map((id) => labelOf.get(id));
  return { paths: graph.hexPaths, idOf, labelled };
};

describe('findJunctions', () => {
  it('finds where a branch ends on a through line', () => {
    const { paths, labelled } = networkOf('0101 - 0105', '0103 - 0303');
    expect(labelled(findJunctions(paths))).toEqual(['0103']);
  });

  it('finds crossings, and places a path visits twice', () => {
    const crossing = networkOf('0301 - 0305', '0103 - 0303 - 0503');
    expect(crossing.labelled(findJunctions(crossing.paths))).toContain('0303');
    const loop = networkOf('0303 - 0302 - 0403 - 0304 - 0204 - 0303');
    expect(loop.labelled(findJunctions(loop.paths))).toEqual(['0303']);
  });

  it('finds none on a lone line', () => {
    expect(findJunctions(networkOf('0101 - 0105').paths).size).toBe(0);
  });
});

describe('withoutSharedTrack', () => {
  it('draws track shared by several paths once', () => {
    const { paths, labelled } = networkOf('0101 - 0105', '0102 - 0104 - 0204', '0101 - 0103');
    const trimmed = withoutSharedTrack(paths);
    expect(trimmed.map((path) => labelled(path.hexIds))).toEqual([
      ['0101', '0102', '0103', '0104', '0105'],
      ['0104', '0204'],
    ]);
    for (const { centers, crossings, hexIds } of trimmed) {
      expect(centers).toHaveLength(hexIds.length);
      expect(crossings).toHaveLength(hexIds.length - 1);
    }
  });

  it('keeps both ends of a path whose middle is shared, with their border exits', () => {
    const { paths, labelled } = networkOf('0102 - 0103', '0101/N - 0101 - 0105 - 0105/S');
    const [, head, tail] = withoutSharedTrack(paths);
    expect(labelled(head.hexIds)).toEqual(['0101', '0102']);
    expect([head.startEdge, head.endEdge]).toEqual([paths[1].startEdge, undefined]);
    expect(labelled(tail.hexIds)).toEqual(['0103', '0104', '0105']);
    expect([tail.startEdge, tail.endEdge]).toEqual([undefined, paths[1].endEdge]);
  });

  it('leaves unconnected paths and other terrain alone', () => {
    const { paths } = networkOf('0101 - 0105', '0301 - 0305');
    expect(withoutSharedTrack(paths)).toEqual(paths);
    const [road] = paths;
    const rail = { ...road, terrain: 'railroad' };
    expect(withoutSharedTrack([road, rail])).toEqual([road, rail]);
  });
});
