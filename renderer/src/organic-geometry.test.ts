import { Hex } from '@hexmap/core';
import { describe, expect, it } from 'vitest';
import {
  buildOrganicRegionPath,
  jitterPoint,
  type OrganicHexPath,
  type RegionOptions,
  samplePolyline,
  scatterAcrossRegions,
  solveEdgeChain,
  solveHexPath,
} from './organic-geometry.js';
import { nearestOnRing, pointInRings } from './polygon.js';
import { buildRenderGraph } from './render-graph.js';
import { distance, graphOf, loadBattleForMoscow, SIZE } from './test-fixtures.js';
import type { OutlineMode, Point, RenderEdgeChain, RenderHexPath, RenderRegion } from './types.js';

const EPSILON = 1e-6;
const battleForMoscow = buildRenderGraph(loadBattleForMoscow(), { hexSize: SIZE });

const lerp = (a: Point, b: Point, t: number): Point => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});

const polylineLength = (points: Point[]): number =>
  points.slice(1).reduce((sum, p, i) => sum + distance(p, points[i]), 0);

/** Signed change of heading (radians) at `p` when going from `a` to `b`. */
const turnAt = (a: Point, p: Point, b: Point): number =>
  Math.atan2(
    (p.x - a.x) * (b.y - p.y) - (p.y - a.y) * (b.x - p.x),
    (p.x - a.x) * (b.x - p.x) + (p.y - a.y) * (b.y - p.y)
  );

const maxTurn = (points: Point[]): number =>
  Math.max(0, ...points.slice(1, -1).map((p, i) => Math.abs(turnAt(points[i], p, points[i + 2]))));

const distanceToRings = (p: Point, rings: Point[][]): number =>
  Math.min(...rings.map((ring) => nearestOnRing(p, ring).distance));

// --- Hex paths --------------------------------------------------------------

const ROADS = [
  '0101 - 0505', // long diagonal
  '0101 - 0501', // zigzag row
  '0301 - 0305', // straight column
  '0101 - 0104 - 0202 - 0505 - 0301', // sharp turns
  '0101 - 0103 - 0101', // doubles back
  '0303 - 0302 - 0403 - 0304 - 0204 - 0303', // loop
];
const roadOf = (at: string, o?: Hex.Orientation): RenderHexPath =>
  graphOf([`at: "${at}", terrain: road`], o).hexPaths[0];

type PathCase = [string, RenderHexPath, Hex.HexOrientation];
const pathCases: PathCase[] = [
  ...ROADS.flatMap((at): PathCase[] => [
    [`flat ${at}`, roadOf(at), 'flat'],
    [`pointy ${at}`, roadOf(at, 'pointy-right'), 'pointy'],
  ]),
  ['border exits', roadOf('0101/N - 0101 - 0304 - 0505 - 0505/S'), 'flat'],
  ...battleForMoscow.hexPaths.map((p): PathCase => [`Moscow ${p.id}`, p, 'flat']),
];

describe('solveHexPath', () => {
  describe.each(pathCases)('%s', (_name, path, top) => {
    const solved = solveHexPath(path, { hexSize: SIZE });

    it('crosses every shared hexside with t in [0.22, 0.78]', () => {
      expect(solved.crossings.map((c) => c.edgeId)).toEqual(path.crossings.map((c) => c.edgeId));
      solved.crossings.forEach(({ t, point }, i) => {
        const { a, b } = path.crossings[i];
        expect(t).toBeGreaterThanOrEqual(0.22 - EPSILON);
        expect(t).toBeLessThanOrEqual(0.78 + EPSILON);
        expect(distance(point, lerp(a, b, t))).toBeLessThan(EPSILON);
        expect(Math.min(distance(point, a), distance(point, b))).toBeGreaterThan(0.2 * SIZE);
        // The crossing is on the final curve, not merely on its control polygon.
        expect(Math.min(...solved.points.map((p) => distance(p, point)))).toBeLessThan(EPSILON);
      });
    });

    it('visits exactly the hexes of the path, in order', () => {
      const hexsides = [...path.crossings, path.startEdge, path.endEdge].flatMap((side) =>
        side ? [[side.a, side.b]] : []
      );
      const visited: string[] = [];
      for (const p of solved.points) {
        if (hexsides.length > 0 && distanceToRings(p, hexsides) < EPSILON) continue;
        const id = Hex.hexId(Hex.pixelToHex(p, SIZE, top));
        if (visited[visited.length - 1] !== id) visited.push(id);
      }
      expect(visited).toEqual(path.hexIds);
    });

    it('never clips a vertex', () => {
      const vertices = path.crossings.flatMap(({ a, b }) => [a, b]);
      for (const p of solved.points) {
        for (const v of vertices) expect(distance(p, v)).toBeGreaterThan(0.12 * SIZE);
      }
    });

    it('starts and ends at its hex center or border exit', () => {
      const { points } = solved;
      const start = path.startEdge?.midpoint ?? path.centers[0];
      const end = path.endEdge?.midpoint ?? path.centers[path.centers.length - 1];
      expect(distance(points[0], start)).toBeLessThan(EPSILON);
      expect(distance(points[points.length - 1], end)).toBeLessThan(EPSILON);
    });

    it('is no longer than the rigid center-to-center path', () => {
      const rigid = [
        ...(path.startEdge ? [path.startEdge.midpoint] : []),
        ...path.centers,
        ...(path.endEdge ? [path.endEdge.midpoint] : []),
      ];
      expect(polylineLength(solved.points)).toBeLessThanOrEqual(polylineLength(rigid) + EPSILON);
    });
  });

  it('flattens a zigzag row into a nearly straight sweep', () => {
    const path = roadOf('0101 - 0501');
    const { points } = solveHexPath(path, { hexSize: SIZE });
    const chord = distance(points[0], points[points.length - 1]);
    expect(polylineLength(points) / chord).toBeLessThan(1.02);
    expect(polylineLength(path.centers) / chord).toBeGreaterThan(1.1);
  });

  it('is smooth, without doglegs at the hexsides', () => {
    for (const at of ['0101 - 0505', '0101 - 0104 - 0505']) {
      expect(maxTurn(solveHexPath(roadOf(at), { hexSize: SIZE }).points)).toBeLessThan(0.25);
    }
  });

  it('crosses at hexside midpoints when relaxation is 0', () => {
    const solved = solveHexPath(roadOf('0101 - 0505'), { hexSize: SIZE, relaxation: 0 });
    for (const { t } of solved.crossings) expect(t).toBeCloseTo(0.5);
  });

  it('honors a custom edge margin', () => {
    const path = roadOf('0101 - 0104 - 0202 - 0505 - 0301');
    const spread = (edgeMargin: number) => {
      const { crossings } = solveHexPath(path, { hexSize: SIZE, edgeMargin });
      return Math.max(...crossings.map((c) => Math.abs(c.t - 0.5)));
    };
    expect(spread(0.45)).toBeLessThanOrEqual(0.05 + EPSILON);
    expect(spread(0.45)).toBeGreaterThan(0);
    expect(spread(0.22)).toBeGreaterThan(spread(0.45));
  });

  it('emits one quadratic piece per hex as SVG path data', () => {
    const path = roadOf('0101/N - 0101 - 0103 - 0103/S');
    const { d } = solveHexPath(path, { hexSize: SIZE });
    expect(d.match(/[A-Z]/g)).toEqual(['M', 'Q', 'Q', 'Q']);
    expect(d).not.toMatch(/NaN|undefined|e-/);
  });
});

const distanceToCurve = (p: Point, points: Point[]) =>
  Math.min(...points.map((q, i) => nearestOnRing(p, [q, points[i + 1] ?? q]).distance));

/** Crosses each hexside with t in [0.22, 0.78], and stays clear of all vertices. */
function expectWithinMargins({ crossings, points }: OrganicHexPath, path: RenderHexPath): void {
  for (const { t } of crossings) {
    expect(t).toBeGreaterThanOrEqual(0.22 - EPSILON);
    expect(t).toBeLessThanOrEqual(0.78 + EPSILON);
  }
  const vertices = path.crossings.flatMap(({ a, b }) => [a, b]);
  for (const p of points) {
    for (const v of vertices) expect(distance(p, v)).toBeGreaterThan(0.12 * SIZE);
  }
}

describe('solveHexPath with pinned hexes', () => {
  const allPinned = (path: RenderHexPath) => new Set(path.hexIds);

  it('lets a bend drift off its hex center unless that hex is pinned', () => {
    const path = roadOf('0101 - 0103 - 0303');
    const corner = path.centers[2];
    const pinnedHexIds = new Set([path.hexIds[2]]);
    const free = solveHexPath(path, { hexSize: SIZE });
    const held = solveHexPath(path, { hexSize: SIZE, pinnedHexIds });
    expect(distanceToCurve(corner, free.points)).toBeGreaterThan(0.1 * SIZE);
    expect(distanceToCurve(corner, held.points)).toBeLessThan(EPSILON);
    expect(solveHexPath(path, { hexSize: SIZE, pinnedHexIds: new Set() })).toEqual(free);
  });

  it.each(pathCases)('runs through every pinned center, within bounds: %s', (_name, path) => {
    const solved = solveHexPath(path, { hexSize: SIZE, pinnedHexIds: allPinned(path) });
    for (const center of path.centers) {
      expect(distanceToCurve(center, solved.points)).toBeLessThan(EPSILON);
    }
    expectWithinMargins(solved, path);
    expect(solved.d).not.toMatch(/NaN|undefined/);
  });

  it('turns smoothly through a pinned bend, without swinging out first', () => {
    const path = roadOf('0301 - 0303 - 0504');
    const pinnedHexIds = new Set([path.hexIds[2]]);
    const { points } = solveHexPath(path, { hexSize: SIZE, pinnedHexIds });
    expect(maxTurn(points)).toBeLessThan(0.35);
    const turns = points.slice(1, -1).map((p, i) => turnAt(points[i], p, points[i + 2]));
    const net = Math.abs(turns.reduce((sum, turn) => sum + turn, 0));
    const total = turns.reduce((sum, turn) => sum + Math.abs(turn), 0);
    // A 60-degree bend, less what the first and last chord cut off.
    expect(net).toBeGreaterThan(0.9);
    expect(total).toBeLessThan(1.05 * net);
  });

  it('keeps pinned paths rigid when relaxation is 0', () => {
    const path = roadOf('0301 - 0303 - 0504');
    const options = { hexSize: SIZE, relaxation: 0, pinnedHexIds: allPinned(path) };
    const { points } = solveHexPath(path, options);
    expect(polylineLength(points)).toBeCloseTo(polylineLength(path.centers));
  });

  it.each(['2602', '2801'])('joins the branch line to the Moscow rail junction %s', (label) => {
    const junctions = battleForMoscow.hexes.filter((hex) => hex.label === label);
    const pinnedHexIds = new Set(junctions.map(({ id }) => id));
    for (const { id, center } of junctions) {
      const visiting = battleForMoscow.hexPaths.filter((path) => path.hexIds.includes(id));
      expect(visiting).toHaveLength(2);
      for (const path of visiting) {
        const { points } = solveHexPath(path, { hexSize: SIZE, pinnedHexIds });
        expect(distanceToCurve(center, points)).toBeLessThan(EPSILON);
      }
    }
  });
});

// --- Point jitter -----------------------------------------------------------

describe('jitterPoint', () => {
  const origin = { x: 100, y: 200 };
  const ids = Array.from({ length: 300 }, (_, i) => `${i},${-i},0`);
  const offsetsAt = (jitter: number, seed = 0) =>
    ids.map((id) => {
      const { x, y } = jitterPoint(origin, id, { hexSize: SIZE, jitter, seed });
      return { x: (x - origin.x) / SIZE, y: (y - origin.y) / SIZE };
    });
  const reach = ({ x, y }: Point) => Math.hypot(x, y);

  it('is deterministic by seed and location', () => {
    expect(offsetsAt(0.14)).toEqual(offsetsAt(0.14));
    expect(offsetsAt(0.14, 1)).not.toEqual(offsetsAt(0.14, 2));
    expect(new Set(offsetsAt(0.14).map(({ x }) => x)).size).toBe(ids.length);
  });

  it('moves every point noticeably, but never further than the jitter', () => {
    for (const offset of offsetsAt(0.14)) {
      expect(reach(offset)).toBeLessThanOrEqual(0.14 + EPSILON);
      expect(reach(offset)).toBeGreaterThan(0.03);
    }
  });

  it('spreads points to all sides, but less toward the coordinates at the top', () => {
    const offsets = offsetsAt(0.14);
    expect(Math.min(...offsets.map(({ x }) => x))).toBeLessThan(-0.1);
    expect(Math.max(...offsets.map(({ x }) => x))).toBeGreaterThan(0.1);
    expect(Math.max(...offsets.map(({ y }) => y))).toBeGreaterThan(0.1);
    const highest = Math.min(...offsets.map(({ y }) => y));
    expect(highest).toBeLessThan(-0.03);
    expect(highest).toBeGreaterThanOrEqual(-0.07 - EPSILON);
  });

  it('stays well inside the hex however large the jitter', () => {
    for (const offset of offsetsAt(5)) expect(reach(offset)).toBeLessThanOrEqual(0.2 + EPSILON);
  });

  it('leaves points alone without jitter', () => {
    expect(jitterPoint(origin, 'a', { hexSize: SIZE, jitter: 0 })).toEqual(origin);
    expect(jitterPoint(origin, 'a', { hexSize: SIZE, jitter: -1 })).toEqual(origin);
  });
});

describe('solveHexPath with pinned anchors', () => {
  const anchorsOf = (path: RenderHexPath, seed: number) =>
    new Map(
      path.hexIds.map((id, i) => [
        id,
        jitterPoint(path.centers[i], id, { hexSize: SIZE, jitter: 0.2, seed }),
      ])
    );

  it.each(pathCases)('runs exactly through every anchor, within bounds: %s', (_name, path) => {
    for (const seed of [1, 2, 3]) {
      const pinnedAnchors = anchorsOf(path, seed);
      const solved = solveHexPath(path, { hexSize: SIZE, pinnedAnchors });
      for (const anchor of pinnedAnchors.values()) {
        expect(distanceToCurve(anchor, solved.points)).toBeLessThan(EPSILON);
      }
      expectWithinMargins(solved, path);
    }
  });

  it('starts and ends at the anchors of its end hexes', () => {
    const path = roadOf('0101 - 0303');
    const anchors = anchorsOf(path, 4);
    const { points } = solveHexPath(path, { hexSize: SIZE, pinnedAnchors: anchors });
    expect(points[0]).toEqual(anchors.get(path.hexIds[0]));
    expect(points[points.length - 1]).toEqual(anchors.get(path.hexIds[path.hexIds.length - 1]));
  });

  it('holds a tight edge margin even where the anchors pull away from it', () => {
    const path = roadOf('0301 - 0305');
    const pinnedAnchors = new Map(
      path.hexIds.map((id, i) => [id, { x: path.centers[i].x + 0.2 * SIZE, y: path.centers[i].y }])
    );
    const solved = solveHexPath(path, { hexSize: SIZE, edgeMargin: 0.45, pinnedAnchors });
    for (const { t } of solved.crossings) {
      expect(Math.abs(t - 0.5)).toBeLessThanOrEqual(0.05 + EPSILON);
    }
    for (const anchor of pinnedAnchors.values()) {
      expect(distanceToCurve(anchor, solved.points)).toBeLessThan(EPSILON);
    }
  });

  it('treats an anchor at the center just like a pinned hex', () => {
    const path = roadOf('0101 - 0104 - 0202 - 0505');
    const pinnedAnchors = new Map(path.hexIds.map((id, i) => [id, path.centers[i]]));
    expect(solveHexPath(path, { hexSize: SIZE, pinnedAnchors })).toEqual(
      solveHexPath(path, { hexSize: SIZE, pinnedHexIds: new Set(path.hexIds) })
    );
  });

  it('prefers the anchor of a hex that is also pinned', () => {
    const path = roadOf('0101 - 0303');
    const pinnedAnchors = anchorsOf(path, 5);
    expect(
      solveHexPath(path, { hexSize: SIZE, pinnedAnchors, pinnedHexIds: new Set(path.hexIds) })
    ).toEqual(solveHexPath(path, { hexSize: SIZE, pinnedAnchors }));
  });

  it('passes a single anchor smoothly on a straight run', () => {
    const path = roadOf('0301 - 0305');
    const center = path.centers[2];
    const pinnedAnchors = new Map([[path.hexIds[2], { x: center.x + 0.14 * SIZE, y: center.y }]]);
    const { points } = solveHexPath(path, { hexSize: SIZE, pinnedAnchors });
    expect(maxTurn(points)).toBeLessThan(0.15);
  });
});

describe('solveHexPath with seeded variation', () => {
  const straight = roadOf('0301 - 0305');

  it('limits the relaxation of each hex to a different degree, by seed', () => {
    const solve = (seed: number, relaxation: number) =>
      solveHexPath(roadOf('0101 - 0501'), { hexSize: SIZE, relaxation, seed });
    expect(solve(1, 0.4)).toEqual(solve(1, 0.4));
    expect(solve(1, 0.4)).not.toEqual(solve(2, 0.4));
    expect(solve(1, 0)).toEqual(solve(2, 0));
  });

  it('keeps straight runs straight unless asked to meander', () => {
    const { points } = solveHexPath(straight, { hexSize: SIZE, seed: 1 });
    expect(maxTurn(points)).toBeLessThan(EPSILON);
  });

  it('meanders unevenly along a straight run, deterministically by seed', () => {
    const shifts = (seed: number) =>
      solveHexPath(straight, { hexSize: SIZE, meander: 0.12, seed }).crossings.map(
        (c) => c.t - 0.5
      );
    expect(shifts(1)).toEqual(shifts(1));
    expect(shifts(1)).not.toEqual(shifts(2));
    const sizes = shifts(1).map(Math.abs);
    expect(Math.max(...sizes)).toBeGreaterThan(0.02);
    expect(Math.max(...sizes)).toBeLessThanOrEqual(0.12);
    expect(new Set(sizes.map((size) => size.toFixed(4))).size).toBe(sizes.length);
  });

  it.each(pathCases)('keeps every invariant however strongly it meanders: %s', (_name, path) => {
    for (const seed of [1, 2, 3]) {
      const pinnedIds = path.hexIds.filter((_, i) => i % 3 === 0);
      const pinnedAnchors = new Map(
        pinnedIds.map((id) => {
          const center = path.centers[path.hexIds.indexOf(id)];
          return [id, jitterPoint(center, id, { hexSize: SIZE, jitter: 0.14, seed })];
        })
      );
      const solved = solveHexPath(path, { hexSize: SIZE, meander: 0.4, seed, pinnedAnchors });
      expectWithinMargins(solved, path);
      for (const anchor of pinnedAnchors.values()) {
        expect(distanceToCurve(anchor, solved.points)).toBeLessThan(EPSILON);
      }
    }
  });

  it.each(
    battleForMoscow.hexPaths.map((path) => [path.id, path] as const)
  )('takes Moscow line %s through its jittered towns without kinks', (_id, path) => {
    const towns = battleForMoscow.points.filter(({ kind }) => kind === 'settlement');
    for (const seed of [7, 11, 23]) {
      const pinnedAnchors = new Map(
        towns.map(({ locationId, position }) => [
          locationId,
          jitterPoint(position, locationId, { hexSize: SIZE, jitter: 0.14, seed }),
        ])
      );
      const options = { hexSize: SIZE, meander: 0.12, seed, pinnedAnchors };
      expect(maxTurn(solveHexPath(path, options).points)).toBeLessThan(0.5);
    }
  });

  it('stays smooth where a meandering line passes an anchor', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const pinnedAnchors = new Map([
        [
          straight.hexIds[2],
          jitterPoint(straight.centers[2], 'town', { hexSize: SIZE, jitter: 0.14, seed }),
        ],
      ]);
      const { points } = solveHexPath(straight, {
        hexSize: SIZE,
        meander: 0.1,
        seed,
        pinnedAnchors,
      });
      expect(maxTurn(points)).toBeLessThan(0.25);
    }
  });
});

// --- Edge chains ------------------------------------------------------------

const riverOf = (at: string): RenderEdgeChain =>
  graphOf([`at: "${at}", terrain: river`]).edgeChains[0];

type ChainCase = [string, RenderEdgeChain];
const chainCases: ChainCase[] = [
  ['single edge', riverOf('0303/N')],
  ['bend', riverOf('0303/N 0303/NE 0303/SE 0303/S')],
  ['closed loop', riverOf('0303/N 0303/NE 0303/SE 0303/S 0303/SW 0303/NW')],
  ...battleForMoscow.edgeChains.map((c): ChainCase => [`Moscow ${c.id}`, c]),
];

describe('solveEdgeChain', () => {
  describe.each(chainCases)('%s', (_name, chain) => {
    const solved = solveEdgeChain(chain, { hexSize: SIZE, seed: 7 });

    it('keeps every vertex within 0.22 R of its true position', () => {
      expect(solved.vertices).toHaveLength(chain.vertices.length);
      solved.vertices.forEach((v, i) => {
        expect(distance(v, chain.vertices[i])).toBeLessThanOrEqual(0.22 * SIZE + EPSILON);
      });
    });

    it('meanders each edge midpoint along its normal by at most 0.18 R', () => {
      expect(solved.midpoints).toHaveLength(chain.edges.length);
      solved.midpoints.forEach((m, i) => {
        const [a, b] = [solved.vertices[i], solved.vertices[i + 1]];
        const straight = lerp(a, b, 0.5);
        const offset = { x: m.x - straight.x, y: m.y - straight.y };
        expect(Math.hypot(offset.x, offset.y)).toBeLessThanOrEqual(0.18 * SIZE + EPSILON);
        expect(offset.x * (b.x - a.x) + offset.y * (b.y - a.y)).toBeCloseTo(0);
      });
    });

    it('hugs its hexsides, never invading a hex center', () => {
      const hexsides = chain.edges.map(({ a, b }) => [a, b]);
      for (const p of solved.points) {
        expect(distanceToRings(p, hexsides)).toBeLessThanOrEqual(0.4 * SIZE);
      }
    });

    it('keeps open ends exactly on their vertices and closes loops', () => {
      const first = solved.points[0];
      const last = solved.points[solved.points.length - 1];
      if (chain.closed) {
        expect(distance(first, last)).toBeLessThan(EPSILON);
        expect(solved.d.endsWith('Z')).toBe(true);
      } else {
        expect(distance(first, chain.vertices[0])).toBeLessThan(EPSILON);
        expect(distance(last, chain.vertices[chain.vertices.length - 1])).toBeLessThan(EPSILON);
      }
    });

    it('is smooth', () => {
      expect(maxTurn(solved.points)).toBeLessThan(0.5);
    });
  });

  const river = riverOf('0303/N 0303/NE 0303/SE 0303/S');

  it('follows the exact hexsides when relaxation and meander are off', () => {
    const solved = solveEdgeChain(river, { hexSize: SIZE, relaxation: 0, maxMeander: 0 });
    solved.vertices.forEach((v, i) => {
      expect(distance(v, river.vertices[i])).toBeLessThan(EPSILON);
    });
    solved.midpoints.forEach((m, i) => {
      expect(distance(m, river.edges[i].midpoint)).toBeLessThan(EPSILON);
    });
  });

  it('actually meanders, deterministically by seed', () => {
    const solve = (seed: number) => solveEdgeChain(river, { hexSize: SIZE, seed });
    expect(solve(1)).toEqual(solve(1));
    expect(solve(1).midpoints).not.toEqual(solve(2).midpoints);
    const straight = solveEdgeChain(river, { hexSize: SIZE, maxMeander: 0, seed: 1 });
    const shifts = solve(1).midpoints.map((m, i) => distance(m, straight.midpoints[i]));
    expect(Math.max(...shifts)).toBeGreaterThan(0.03 * SIZE);
  });

  it('relaxes each vertex to a different degree, by seed', () => {
    const solve = (seed: number, relaxation = 0.6) =>
      solveEdgeChain(river, { hexSize: SIZE, relaxation, maxMeander: 0, seed }).vertices;
    expect(solve(1)).toEqual(solve(1));
    expect(solve(1)).not.toEqual(solve(2));
    expect(solve(1, 0)).toEqual(solve(2, 0));
  });

  it('meanders each edge to a different degree, whatever its neighbors do', () => {
    const renamed: RenderEdgeChain = {
      ...river,
      edges: river.edges.map((edge, i) => (i === 1 ? { ...edge, edgeId: 'other' } : edge)),
    };
    const options = { hexSize: SIZE, seed: 1 };
    const [before, after] = [river, renamed].map((c) => solveEdgeChain(c, options).midpoints);
    expect(after[1]).not.toEqual(before[1]);
    expect(after.filter((_, i) => i !== 1)).toEqual(before.filter((_, i) => i !== 1));
  });

  it('brings tributaries together at their shared confluence vertex', () => {
    const { edgeChains } = graphOf(['at: "0303/NE 0303/SE 0303/N 0403/S 0403/SE", terrain: river']);
    const ends = edgeChains.flatMap((chain) => {
      const { points } = solveEdgeChain(chain, { hexSize: SIZE });
      return [
        ...(chain.startJunction ? [points[0]] : []),
        ...(chain.endJunction ? [points[points.length - 1]] : []),
      ];
    });
    expect(ends).toHaveLength(3);
    for (const end of ends) expect(distance(end, ends[0])).toBeLessThan(EPSILON);
  });
});

// --- Regions ----------------------------------------------------------------

const forestOf = (at: string, o?: Hex.Orientation): RenderRegion =>
  graphOf([`at: "${at}", terrain: forest`], o).regions.filter((r) => r.terrain === 'forest')[0];

const RING_OF_WOODS = '0101 - 0501 - 0505 - 0105 fill exclude 0303';

type RegionCase = [string, RenderRegion];
const regionCases: RegionCase[] = [
  ['single hex', forestOf('0303')],
  ['single pointy hex', forestOf('0303', 'pointy-right')],
  ['pair', forestOf('0302 0303')],
  ['line', forestOf('0101 - 0505')],
  ['crescent', forestOf('0302 0403 0404 0304 0204')],
  ['region with a hole', forestOf(RING_OF_WOODS)],
  ...battleForMoscow.regions
    .filter((r) => r.terrain !== 'clear')
    .map((r): RegionCase => [`Moscow ${r.id}`, r]),
];

/** Signed distance from the true hex boundary: negative inside the region. */
function boundaryOffset(p: Point, region: RenderRegion): number {
  const rings = [region.outer, ...region.holes];
  const gap = distanceToRings(p, rings);
  return pointInRings(p, rings) ? -gap : gap;
}

function selfIntersects(ring: Point[]): boolean {
  const side = (a: Point, b: Point, c: Point) =>
    (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const [a, b] = [ring[i], ring[(i + 1) % n]];
    for (let j = i + 2; j < n; j++) {
      const [c, d] = [ring[j], ring[(j + 1) % n]];
      const separated = side(a, b, c) * side(a, b, d) >= 0 || side(c, d, a) * side(c, d, b) >= 0;
      if (!separated && (j + 1) % n !== i) return true;
    }
  }
  return false;
}

describe('buildOrganicRegionPath', () => {
  const outlines: OutlineMode[] = ['smooth', 'scalloped', 'castellated'];
  describe.each(outlines)('outline: %s', (outline) => {
    describe.each(regionCases)('%s', (_name, region) => {
      const organic = buildOrganicRegionPath(region, { hexSize: SIZE, seed: 3, outline });

      it('stays within the corridor around the hex boundary', () => {
        for (const p of organic.rings.flat()) {
          const offset = boundaryOffset(p, region);
          expect(offset).toBeGreaterThanOrEqual(-0.18 * SIZE - EPSILON);
          expect(offset).toBeLessThanOrEqual(0.14 * SIZE + EPSILON);
        }
      });

      it('keeps one simple ring per boundary', () => {
        expect(organic.rings).toHaveLength(1 + region.holes.length);
        expect(organic.d.match(/M/g)).toHaveLength(organic.rings.length);
        expect(organic.d.match(/Z/g)).toHaveLength(organic.rings.length);
        for (const ring of organic.rings) expect(selfIntersects(ring)).toBe(false);
      });
    });
  });

  it.each(regionCases)('has no kinks in the plain outline of: %s', (_name, region) => {
    for (const seed of [0, 1, 2, 3]) {
      for (const ring of buildOrganicRegionPath(region, { hexSize: SIZE, seed }).rings) {
        expect(maxTurn([...ring, ring[0], ring[1]])).toBeLessThan(0.7);
      }
    }
  });

  it.each([
    0, 1, 2, 3, 4, 5, 6, 7,
  ])('makes every lone hex irregular, not circular (seed %i)', (seed) => {
    for (const { id, center, corners } of graphOf([]).hexes) {
      const region: RenderRegion = { ...forestOf('0303'), id, hexIds: [id], outer: corners };
      const [ring] = buildOrganicRegionPath(region, { hexSize: SIZE, seed }).rings;
      const radii = ring.map((p) => distance(p, center) / SIZE);
      const mean = radii.reduce((sum, r) => sum + r, 0) / radii.length;
      const variance = radii.reduce((sum, r) => sum + (r - mean) ** 2, 0) / radii.length;
      expect(Math.sqrt(variance)).toBeGreaterThan(0.025);
      expect(Math.max(...radii) - Math.min(...radii)).toBeGreaterThan(0.1);
    }
  });

  it('breaks the six-fold symmetry of a lone hex', () => {
    const { center, corners } = graphOf([]).hexes[12];
    const region: RenderRegion = { ...forestOf('0303'), outer: corners };
    /** Spread of the outline's radius as measured toward the six corners. */
    const cornerSpread = (amplitudes: { lowAmplitude?: number; mediumAmplitude?: number }) => {
      const [ring] = buildOrganicRegionPath(region, { hexSize: SIZE, ...amplitudes }).rings;
      const radii = corners.map((corner) => {
        const nearest = ring.reduce((a, b) => (distance(a, corner) < distance(b, corner) ? a : b));
        return distance(nearest, center) / SIZE;
      });
      return Math.max(...radii) - Math.min(...radii);
    };
    expect(cornerSpread({ lowAmplitude: 0, mediumAmplitude: 0 })).toBeLessThan(0.02);
    expect(cornerSpread({})).toBeGreaterThan(0.05);
  });

  it('keeps every member hex center inside and every other hex center outside', () => {
    const { hexes, regions } = battleForMoscow;
    for (const region of regions.filter((r) => r.terrain === 'forest')) {
      const { rings } = buildOrganicRegionPath(region, { hexSize: SIZE });
      for (const { id, center } of hexes) {
        expect(pointInRings(center, rings)).toBe(region.hexIds.includes(id));
      }
    }
  });

  it('honors custom corridor limits', () => {
    const region = forestOf('0302 0303');
    const { rings } = buildOrganicRegionPath(region, {
      hexSize: SIZE,
      maxInset: 0.05,
      maxOutset: 0.02,
      smoothing: 2,
    });
    const offsets = rings[0].map((p) => boundaryOffset(p, region) / SIZE);
    expect(Math.min(...offsets)).toBeGreaterThanOrEqual(-0.05 - EPSILON);
    expect(Math.max(...offsets)).toBeLessThanOrEqual(0.02 + EPSILON);
  });

  it('is deterministic by seed', () => {
    const build = (seed: number) =>
      buildOrganicRegionPath(forestOf('0303'), { hexSize: SIZE, seed });
    expect(build(1)).toEqual(build(1));
    expect(build(1).d).not.toBe(build(2).d);
  });

  it('draws scalloped outlines as outward crowns meeting at inward cusps', () => {
    const turnsOf = (scalloped: boolean) => {
      const [ring] = buildOrganicRegionPath(forestOf('0303'), { hexSize: SIZE, scalloped }).rings;
      const n = ring.length;
      return ring.map((p, i) => turnAt(ring[(i + n - 1) % n], p, ring[(i + 1) % n]));
    };
    const cusps = turnsOf(true).filter((turn) => turn < -0.5);
    expect(cusps.length).toBeGreaterThan(8);
    expect(turnsOf(true).filter((turn) => turn > 0).length).toBeGreaterThan(cusps.length * 3);
    expect(turnsOf(false).filter((turn) => turn < -0.5)).toEqual([]);
  });

  it('takes the older scalloped flag as shorthand for that outline', () => {
    const build = (options: Pick<RegionOptions, 'scalloped' | 'outline'>) =>
      buildOrganicRegionPath(forestOf('0303'), { hexSize: SIZE, ...options }).d;
    expect(build({ scalloped: true })).toBe(build({ outline: 'scalloped' }));
    expect(build({ scalloped: true, outline: 'smooth' })).toBe(build({}));
  });
});

describe('castellated outlines', () => {
  const build = (region: RenderRegion, seed = 3) =>
    buildOrganicRegionPath(region, { hexSize: SIZE, seed, outline: 'castellated' });
  /** Corners of a ring with the direction in which it turns there: +1 outward, -1 inward. */
  const cornersOf = (ring: Point[]) =>
    ring.flatMap((p, i) => {
      const turn = turnAt(
        ring[(i + ring.length - 1) % ring.length],
        p,
        ring[(i + 1) % ring.length]
      );
      return Math.abs(turn) > 1 ? [{ p, side: Math.sign(turn) }] : [];
    });

  it.each(regionCases)('raises square merlons all along the perimeter of: %s', (_name, region) => {
    for (const ring of build(region).rings) {
      const corners = cornersOf(ring);
      const perimeter = polylineLength([...ring, ring[0]]);
      // Each merlon has four corners, two of them convex, and no long stretch goes without.
      expect(corners.length / ring.length).toBeGreaterThan(0.9);
      expect(corners.filter(({ side }) => side > 0).length).toBeGreaterThan(0.45 * corners.length);
      expect(corners.filter(({ side }) => side < 0).length).toBeGreaterThan(0.45 * corners.length);
      expect(perimeter / (corners.length / 4)).toBeLessThan(0.8 * SIZE);
    }
  });

  it('varies the width and height of the merlons', () => {
    const [ring] = build(forestOf('0101 - 0505')).rings;
    const sides = ring.map((p, i) => distance(p, ring[(i + 1) % ring.length]) / SIZE);
    // Vertices come in fours: up one flank, along the top, down the other flank, along the gap.
    for (const offset of [0, 1, 3]) {
      const lengths = sides.filter((_, i) => i % 4 === offset);
      expect(Math.min(...lengths)).toBeGreaterThan(0.04);
      expect(Math.max(...lengths) / Math.min(...lengths)).toBeGreaterThan(1.3);
    }
  });

  it('is deterministic by seed and different for every region', () => {
    const region = forestOf('0302 0303');
    expect(build(region, 1)).toEqual(build(region, 1));
    expect(build(region, 1).d).not.toBe(build(region, 2).d);
  });

  it('is drawn with sharp corners, not as a curve', () => {
    expect(build(forestOf('0303')).d).toMatch(/^M[^Q]+Z$/);
  });

  it('keeps defense lines recognizable hex by hex', () => {
    const lines = battleForMoscow.regions.filter((r) => r.terrain === 'fortification');
    expect(lines.length).toBeGreaterThan(2);
    for (const region of lines) {
      const { rings } = build(region);
      for (const { id, center } of battleForMoscow.hexes) {
        expect(pointInRings(center, rings)).toBe(region.hexIds.includes(id));
      }
    }
  });
});

// --- Scatter ----------------------------------------------------------------

describe('scatterAcrossRegions', () => {
  const region = forestOf(RING_OF_WOODS);
  const { rings } = buildOrganicRegionPath(region, { hexSize: SIZE });
  const options = { spacing: 0.35 * SIZE, edgeMargin: 0.1 * SIZE, seed: 5 };
  const points = scatterAcrossRegions(rings, options);

  it('places every point inside the smoothed region, clear of its edge', () => {
    expect(points.length).toBeGreaterThan(100);
    for (const p of points) {
      expect(pointInRings(p, rings)).toBe(true);
      expect(p.edgeDistance).toBeCloseTo(distanceToRings(p, rings));
      expect(p.edgeDistance).toBeGreaterThanOrEqual(options.edgeMargin);
      expect(p.variation).toBeGreaterThanOrEqual(0);
      expect(p.variation).toBeLessThan(1);
    }
  });

  it('leaves no gutters along interior hexsides', () => {
    const { hexes } = graphOf([]);
    /** Share of the points well inside the region that hug a hexside. */
    const hexsideShare = (candidates: Point[]) => {
      const interior = candidates.filter(
        (p) => pointInRings(p, rings) && distanceToRings(p, rings) > 0.35 * SIZE
      );
      const hugging = interior.filter(
        (p) => Math.min(...hexes.map((h) => nearestOnRing(p, h.corners).distance)) < 0.1 * SIZE
      );
      return hugging.length / interior.length;
    };
    // A fine uniform grid gives the share expected of hexside-blind placement.
    const uniform: Point[] = [];
    for (let x = -SIZE; x < 10 * SIZE; x += 0.11 * SIZE) {
      for (let y = -SIZE; y < 14 * SIZE; y += 0.11 * SIZE) uniform.push({ x, y });
    }
    const dense = scatterAcrossRegions(rings, { spacing: 0.15 * SIZE, seed: 5 });
    const ratio = hexsideShare(dense) / hexsideShare(uniform);
    expect(ratio).toBeGreaterThan(0.8);
    expect(ratio).toBeLessThan(1.2);
  });

  it('keeps points apart, yet off the regular lattice', () => {
    const gaps = points.map((p) =>
      Math.min(...points.filter((q) => q !== p).map((q) => distance(p, q)))
    );
    expect(Math.min(...gaps)).toBeGreaterThan(0.2 * options.spacing);
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeGreaterThan(0.2 * options.spacing);
  });

  it('thins the scatter with the clearing probability', () => {
    const countAt = (clearing: number) =>
      scatterAcrossRegions(rings, { ...options, clearing }).length;
    expect(countAt(1)).toBe(0);
    expect(countAt(0.5) / countAt(0)).toBeGreaterThan(0.35);
    expect(countAt(0.5) / countAt(0)).toBeLessThan(0.65);
  });

  it('places the same points in a region whatever other regions are scattered', () => {
    const ringsOf = (at: string) => buildOrganicRegionPath(forestOf(at), { hexSize: SIZE }).rings;
    const alone = scatterAcrossRegions(ringsOf('0505'), options);
    const together = scatterAcrossRegions([...ringsOf('0101'), ...ringsOf('0505')], options);
    expect(alone.length).toBeGreaterThan(0);
    expect(together).toEqual(expect.arrayContaining(alone));
  });

  it('is deterministic by seed and empty without rings or spacing', () => {
    expect(scatterAcrossRegions(rings, options)).toEqual(points);
    expect(scatterAcrossRegions(rings, { ...options, seed: 6 })).not.toEqual(points);
    expect(scatterAcrossRegions([], options)).toEqual([]);
    expect(scatterAcrossRegions(rings, { ...options, spacing: 0 })).toEqual([]);
  });
});

// --- Polyline sampling ------------------------------------------------------

describe('samplePolyline', () => {
  it('spaces samples evenly and symmetrically along a line', () => {
    const line = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
    ];
    const samples = samplePolyline(line, 4);
    expect(samples.map((s) => s.point.x)).toEqual([1, 5, 9]);
    expect(samples[0].tangent).toEqual({ x: 1, y: 0 });
    expect(samples[0].normal.x).toBeCloseTo(0);
    expect(samples[0].normal.y).toBeCloseTo(1);
  });

  it('measures arc length across corners and skips repeated points', () => {
    const bend = [
      { x: 0, y: 0 },
      { x: 3, y: 0 },
      { x: 3, y: 0 },
      { x: 3, y: 3 },
    ];
    const samples = samplePolyline(bend, 2);
    expect(samples.map((s) => s.point)).toEqual([
      { x: 0, y: 0 },
      { x: 2, y: 0 },
      { x: 3, y: 1 },
      { x: 3, y: 3 },
    ]);
    expect(samples[3].tangent).toEqual({ x: 0, y: 1 });
  });

  it('yields orthonormal frames evenly spaced along a solved curve', () => {
    const { points } = solveHexPath(roadOf('0101 - 0104 - 0505'), { hexSize: SIZE });
    const spacing = 0.3 * SIZE;
    const samples = samplePolyline(points, spacing);
    expect(samples).toHaveLength(Math.floor(polylineLength(points) / spacing) + 1);
    for (const { tangent, normal } of samples) {
      expect(Math.hypot(tangent.x, tangent.y)).toBeCloseTo(1);
      expect(tangent.x * normal.x + tangent.y * normal.y).toBeCloseTo(0);
      expect(tangent.x * normal.y - tangent.y * normal.x).toBeCloseTo(1);
    }
    samples.slice(1).forEach((s, i) => {
      const chord = distance(s.point, samples[i].point);
      expect(chord).toBeLessThanOrEqual(spacing + EPSILON);
      expect(chord).toBeGreaterThan(spacing * 0.9);
    });
  });

  it('samples the middle of a line shorter than the spacing', () => {
    const line = [
      { x: 0, y: 0 },
      { x: 2, y: 0 },
    ];
    expect(samplePolyline(line, 5).map((s) => s.point)).toEqual([{ x: 1, y: 0 }]);
  });

  it('returns nothing for degenerate input', () => {
    const p = { x: 1, y: 1 };
    expect(samplePolyline([], 1)).toEqual([]);
    expect(samplePolyline([p, p], 1)).toEqual([]);
    expect(samplePolyline([p, { x: 2, y: 1 }], 0)).toEqual([]);
  });
});
