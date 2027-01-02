import { readLabel, writeLabel } from './hex-label.js';

/**
 * Pure mathematical functions for Hexagonal Grids using Cube Coordinates.
 * Based on Red Blob Games algorithms.
 */

// Directions: 0=NE, 1=SE, 2=S, 3=SW, 4=NW, 5=N (Flat-top, clockwise from NE)
// NOTE: RFC might imply different winding, checking standard consistent winding is key.
// Let's assume standard CCW or CW? Reference implementation usually picks one.
// Let's use the vectors from standard cube coord systems (q+r+s=0).
// neighbors = [
//    [+1, -1, 0], [+1, 0, -1], [0, +1, -1],
//    [-1, +1, 0], [-1, 0, +1], [0, -1, +1]
// ]
// We need to verify standard mapping to "North/South" etc later.

export type Cube = { q: number; r: number; s: number };

export const DIRECTIONS: Cube[] = [
  { q: 1, r: -1, s: 0 }, // 0: NE (Flat), NE (Pointy)
  { q: 1, r: 0, s: -1 }, // 1: SE (Flat), E (Pointy)
  { q: 0, r: 1, s: -1 }, // 2: S (Flat), SE (Pointy)
  { q: -1, r: 1, s: 0 }, // 3: SW (Flat), SW (Pointy)
  { q: -1, r: 0, s: 1 }, // 4: NW (Flat), W (Pointy)
  { q: 0, r: -1, s: 1 }, // 5: N (Flat), NW (Pointy)
];

export const DIRECTION_NAMES = {
  flat: ['ne', 'se', 's', 'sw', 'nw', 'n'],
  pointy: ['ne', 'e', 'se', 'sw', 'w', 'nw'],
};

/** Names of the corners, by the index that `getCanonicalVertexId` takes. */
const CORNER_NAMES = {
  flat: ['e', 'se', 'sw', 'w', 'nw', 'ne'],
  pointy: ['se', 's', 'sw', 'nw', 'n', 'ne'],
};

/** The clock hours at which direction 0 and corner 0 lie; the others follow every two hours. */
const FIRST_HOURS = {
  flat: { edge: 2, vertex: 3 },
  pointy: { edge: 1, vertex: 4 },
};

export function cornerIndex(name: string, top: HexOrientation): number {
  return CORNER_NAMES[top].indexOf(name.toLowerCase());
}

export function cornerName(corner: number, top: HexOrientation): string {
  return CORNER_NAMES[top][corner];
}

/** The side or corner at a clock hour: each hour from 1 to 12 has one or the other. */
export function atHour(
  hour: number,
  top: HexOrientation
): { type: 'edge' | 'vertex'; index: number } {
  const first = FIRST_HOURS[top];
  const type = (hour - first.edge) % 2 === 0 ? 'edge' : 'vertex';
  return { type, index: ((hour - first[type]) / 2 + 6) % 6 };
}

export function directionIndex(name: string, top: 'flat' | 'pointy'): number {
  return DIRECTION_NAMES[top].indexOf(name.toLowerCase());
}

export function directionName(index: number, top: 'flat' | 'pointy'): string {
  const arr = DIRECTION_NAMES[top];
  return arr[((index % 6) + 6) % 6];
}

export function createHex(q: number, r: number, s?: number): Cube {
  const sVal = s ?? -q - r;
  if (Math.abs(q + r + sVal) > 0.001) throw new Error(`Invalid cube coords: ${q},${r},${sVal}`);
  return { q, r, s: sVal };
}

export function hexAdd(a: Cube, b: Cube): Cube {
  return { q: a.q + b.q, r: a.r + b.r, s: a.s + b.s };
}

export function hexNeighbor(hex: Cube, direction: number): Cube {
  const dir = DIRECTIONS[((direction % 6) + 6) % 6];
  return hexAdd(hex, dir);
}

export function hexId(hex: Cube): string {
  return `${hex.q},${hex.r},${hex.s}`;
}

export function hexFromId(id: string): Cube {
  const parts = id.split(',').map(Number);
  if (parts.length !== 3) throw new Error(`Invalid hex ID: ${id}`);
  return createHex(parts[0], parts[1], parts[2]);
}

/**
 * Returns a canonical ID for the boundary between two hexes.
 * Sorts the hex IDs to ensure (A,B) gives same ID as (B,A).
 */
export function getCanonicalBoundaryId(a: Cube, b: Cube | null, dirFromA?: number): string {
  if (!b) {
    if (dirFromA === undefined) throw new Error('Direction required for map edge boundary ID');
    return `${hexId(a)}|VOID|${dirFromA}`;
  }
  const idA = hexId(a);
  const idB = hexId(b);
  return idA < idB ? `${idA}|${idB}` : `${idB}|${idA}`;
}

/**
 * Returns a canonical ID for a Vertex (Junction).
 * A vertex touches 3 hexes (in infinite grid).
 * Identified by the 3 hex IDs sorted.
 */
export function getCanonicalVertexId(
  hex: Cube,
  corner: number,
  orientation: HexOrientation = 'flat'
): string {
  const isPointy = orientation === 'pointy';
  const n1 = hexNeighbor(hex, (corner + (isPointy ? 1 : 0)) % 6);
  const n2 = hexNeighbor(hex, (corner + (isPointy ? 2 : 1)) % 6);
  const ids = [hexId(hex), hexId(n1), hexId(n2)].sort();
  return ids.join('^');
}

/**
 * Convert Offset coordinates (col, row) to Cube coordinates (q, r, s).
 * Supports Flat-Top, Odd-Q (Stagger-High? Need to check spec).
 * RFC Spec:
 * Flat-top: x = col, z = row - (col - (col&1)) / 2  (for stagger low/odd-q?)
 * Let's implement generic with flags.
 */
/**
 * Standard Offset coordinate systems.
 * "Odd-Q" = Odd columns shoved down. (Stagger Low?)
 * "Even-Q" = Even columns shoved down. (Stagger High? if Odd are up)
 */
export const ORIENTATIONS = ['flat-down', 'flat-up', 'pointy-right', 'pointy-left'] as const;
export type Orientation = (typeof ORIENTATIONS)[number];

export function orientationTop(o: Orientation): HexOrientation {
  return o.startsWith('flat') ? 'flat' : 'pointy';
}

enum Stagger {
  Odd = 1, // Odd-Q or Odd-R
  Even = -1, // Even-Q or Even-R
}

export function orientationStagger(o: Orientation): Stagger {
  return o === 'flat-down' || o === 'pointy-right' ? Stagger.Odd : Stagger.Even;
}

export function defaultNudge(o: Orientation): 1 | -1 {
  return o === 'flat-down' || o === 'pointy-right' ? 1 : -1;
}

export function offsetToCube(
  col: number,
  row: number,
  orientation: Orientation = 'flat-down'
): Cube {
  const stagger = orientationStagger(orientation);
  const top = orientationTop(orientation);

  if (top === 'flat') {
    const q = col;
    let r: number;
    if (stagger === Stagger.Odd) {
      r = row - (col - (col & 1)) / 2;
    } else {
      r = row - (col + (col & 1)) / 2;
    }
    return createHex(q, r, -q - r);
  }
  const r = row;
  let q: number;
  if (stagger === Stagger.Odd) {
    q = col - (row - (row & 1)) / 2;
  } else {
    q = col - (row + (row & 1)) / 2;
  }
  return createHex(q, r, -q - r);
}

export function cubeToOffset(cube: Cube, orientation: Orientation = 'flat-down'): Point {
  const stagger = orientationStagger(orientation);
  const top = orientationTop(orientation);

  if (top === 'flat') {
    const col = cube.q;
    let row: number;
    if (stagger === Stagger.Odd) {
      row = cube.r + (cube.q - (cube.q & 1)) / 2;
    } else {
      row = cube.r + (cube.q + (cube.q & 1)) / 2;
    }
    return { x: col, y: row };
  }
  const row = cube.r;
  let col: number;
  if (stagger === Stagger.Odd) {
    col = cube.q + (cube.r - (cube.r & 1)) / 2;
  } else {
    col = cube.q + (cube.r + (cube.r & 1)) / 2;
  }
  return { x: col, y: row };
}

export function createRectangularGrid(
  cols: number,
  rows: number,
  orientation: Orientation = 'flat-down',
  firstCol: number = 0,
  firstRow: number = 0
): Cube[] {
  const hexes: Cube[] = [];
  for (let c = firstCol; c < firstCol + cols; c++) {
    for (let r = firstRow; r < firstRow + rows; r++) {
      hexes.push(offsetToCube(c, r, orientation));
    }
  }
  return hexes;
}

export interface Point {
  x: number;
  y: number;
}

export type HexOrientation = 'flat' | 'pointy';

export function hexToPixel(hex: Cube, size: number, orientation: HexOrientation = 'flat'): Point {
  if (orientation === 'flat') {
    const x = size * ((3 / 2) * hex.q);
    const y = size * ((Math.sqrt(3) / 2) * hex.q + Math.sqrt(3) * hex.r);
    return { x, y };
  }
  const x = size * (Math.sqrt(3) * hex.q + (Math.sqrt(3) / 2) * hex.r);
  const y = size * ((3 / 2) * hex.r);
  return { x, y };
}

export function pixelToHex(point: Point, size: number, orientation: HexOrientation = 'flat'): Cube {
  let q: number;
  let r: number;
  if (orientation === 'flat') {
    q = ((2 / 3) * point.x) / size;
    r = ((-1 / 3) * point.x + (Math.sqrt(3) / 3) * point.y) / size;
  } else {
    q = ((Math.sqrt(3) / 3) * point.x - (1 / 3) * point.y) / size;
    r = ((2 / 3) * point.y) / size;
  }
  return hexRound({ q, r, s: -q - r });
}

export function hexCorners(
  center: Point,
  size: number,
  orientation: HexOrientation = 'flat'
): Point[] {
  const corners: Point[] = [];
  for (let i = 0; i < 6; i++) {
    const angleDeg = orientation === 'flat' ? 60 * i : 60 * i + 30;
    const angleRad = (Math.PI / 180) * angleDeg;
    corners.push({
      x: center.x + size * Math.cos(angleRad),
      y: center.y + size * Math.sin(angleRad),
    });
  }
  return corners;
}

export function hexEdgeMidpoints(
  center: Point,
  size: number,
  orientation: HexOrientation = 'flat'
): Point[] {
  const corners = hexCorners(center, size, orientation);
  const midpoints: Point[] = [];
  for (let i = 0; i < 6; i++) {
    const c1 = corners[i];
    const c2 = corners[(i + 1) % 6];
    midpoints.push({
      x: (c1.x + c2.x) / 2,
      y: (c1.y + c2.y) / 2,
    });
  }
  return midpoints;
}

export function hexDistance(a: Cube, b: Cube): number {
  return (Math.abs(a.q - b.q) + Math.abs(a.r - b.r) + Math.abs(a.s - b.s)) / 2;
}

export function isAdjacent(a: Cube, b: Cube): boolean {
  return hexDistance(a, b) === 1;
}

export function hexLerp(a: Cube, b: Cube, t: number): Cube {
  return createHex(a.q * (1 - t) + b.q * t, a.r * (1 - t) + b.r * t, a.s * (1 - t) + b.s * t);
}

export function hexRound(cube: Cube): Cube {
  let q = Math.round(cube.q);
  let r = Math.round(cube.r);
  let s = Math.round(cube.s);

  const qDiff = Math.abs(q - cube.q);
  const rDiff = Math.abs(r - cube.r);
  const sDiff = Math.abs(s - cube.s);

  if (qDiff > rDiff && qDiff > sDiff) {
    q = -r - s;
  } else if (rDiff > sDiff) {
    r = -q - s;
  } else {
    s = -q - r;
  }

  return {
    q: q === 0 ? 0 : q,
    r: r === 0 ? 0 : r,
    s: s === 0 ? 0 : s,
  };
}

export function hexLine(a: Cube, b: Cube, nudge: 1 | -1 = 1): Cube[] {
  const dist = hexDistance(a, b);
  const results: Cube[] = [];
  const eps = 1e-6;
  for (let i = 0; i <= dist; i++) {
    const t = dist === 0 ? 0 : i / dist;
    const frac = hexLerp(a, b, t);
    const biased = {
      q: frac.q + eps * nudge, // coefficient +1
      s: frac.s + 2 * eps * nudge, // coefficient +2  (s = v = diagonal axis)
      r: frac.r - 3 * eps * nudge, // coefficient −3  (r = w = row-like axis)
    };
    results.push(hexRound(biased));
  }
  return results;
}

export function parseBoundaryId(id: string): { hexA: Cube; hexB: Cube | null; direction?: number } {
  const parts = id.split('|');
  if (parts.length === 3 && parts[1] === 'VOID') {
    return { hexA: hexFromId(parts[0]), hexB: null, direction: parseInt(parts[2], 10) };
  }
  if (parts.length === 2 && parts[1].startsWith('VOID/')) {
    return {
      hexA: hexFromId(parts[0]),
      hexB: null,
      direction: parseInt(parts[1].split('/')[1], 10),
    };
  }
  if (parts.length === 2 && parts[1].startsWith('dir/')) {
    return {
      hexA: hexFromId(parts[0]),
      hexB: null,
      direction: parseInt(parts[1].split('/')[1], 10),
    };
  }
  return { hexA: hexFromId(parts[0]), hexB: hexFromId(parts[1]) };
}

export function parseVertexId(id: string): Cube[] {
  const parts = id.split('^');
  return parts.map(hexFromId);
}

export function formatHexLabel(
  hex: Cube,
  labelFormat: string,
  orientation: Orientation,
  firstCol: number = 0,
  firstRow: number = 0
): string {
  const offset = cubeToOffset(hex, orientation);
  const col = offset.x + firstCol;
  const row = offset.y + firstRow;
  return writeLabel({ col, row }, labelFormat);
}

export function parseHexLabel(
  label: string,
  labelFormat: string,
  orientation: Orientation,
  firstCol: number = 0,
  firstRow: number = 0
): Cube {
  const coordinates = readLabel(label, labelFormat);
  if (!coordinates) throw new Error(`'${label}' is not a hex label in the format ${labelFormat}`);
  return offsetToCube(coordinates.col - firstCol, coordinates.row - firstRow, orientation);
}

export function vertexPoint(
  hex: Cube,
  corner: number,
  size: number,
  orientation: HexOrientation
): Point {
  const center = hexToPixel(hex, size, orientation);
  const corners = hexCorners(center, size, orientation);
  return corners[corner % 6];
}

/**
 * Corner indices (as used by `hexCorners` and `getCanonicalVertexId`) of the
 * edge facing `direction`, in the same winding order as `hexCorners`.
 */
export function edgeCorners(direction: number, orientation: HexOrientation): [number, number] {
  const corner1 = orientation === 'flat' ? (direction + 5) % 6 : (direction + 4) % 6;
  return [corner1, (corner1 + 1) % 6];
}

/**
 * Direction index (0-5) in which the boundary `boundaryId` lies as seen from
 * `hex`, or null when the boundary is not one of the hex's six edges.
 */
export function boundaryDirection(hex: Cube, boundaryId: string): number | null {
  for (let dir = 0; dir < 6; dir++) {
    if (
      getCanonicalBoundaryId(hex, hexNeighbor(hex, dir)) === boundaryId ||
      getCanonicalBoundaryId(hex, null, dir) === boundaryId
    ) {
      return dir;
    }
  }
  return null;
}

export function edgeEndpoints(
  hex: Cube,
  direction: number,
  size: number,
  orientation: HexOrientation
): [Point, Point] {
  const [corner1, corner2] = edgeCorners(direction, orientation);
  return [
    vertexPoint(hex, corner1, size, orientation),
    vertexPoint(hex, corner2, size, orientation),
  ];
}

/**
 * Get the 4 neighboring edges of a given edge (edges sharing a vertex).
 * Each edge endpoint is a vertex where 3 edges meet; the 2 other edges
 * at each vertex are neighbors. Returns canonical boundary IDs.
 */
export function getEdgeNeighbors(boundaryId: string): string[] {
  const parsed = parseBoundaryId(boundaryId);
  if (!parsed.hexB) return []; // map-edge boundary, no neighbors

  const { hexA, hexB } = parsed;

  // Find the direction index from hexA to hexB
  let dirFromA = -1;
  for (let d = 0; d < 6; d++) {
    if (hexId(hexNeighbor(hexA, d)) === hexId(hexB)) {
      dirFromA = d;
      break;
    }
  }
  if (dirFromA === -1) return [];

  // The two vertices of this edge are at corners dirFromA and (dirFromA+1)%6 of hexA.
  // At each vertex, 3 edges meet. We want the other 2 at each vertex.
  const neighbors: string[] = [];

  // Vertex 1: between directions (dirFromA-1) and dirFromA
  const prevDir = (dirFromA - 1 + 6) % 6;
  const prevNeighbor = hexNeighbor(hexA, prevDir);
  neighbors.push(getCanonicalBoundaryId(hexA, prevNeighbor, prevDir));
  neighbors.push(getCanonicalBoundaryId(hexB, prevNeighbor));

  // Vertex 2: between directions dirFromA and (dirFromA+1)
  const nextDir = (dirFromA + 1) % 6;
  const nextNeighbor = hexNeighbor(hexA, nextDir);
  neighbors.push(getCanonicalBoundaryId(hexA, nextNeighbor, nextDir));
  neighbors.push(getCanonicalBoundaryId(hexB, nextNeighbor));

  return neighbors;
}

/**
 * Both ends of an edge, in coordinates where each step along an edge changes one of them by one.
 * A vertex is the sum of its three hexes, which is a third of a unit off in each direction.
 */
function edgeEnds(boundaryId: string): Cube[] {
  const { hexA, hexB } = parseBoundaryId(boundaryId);
  const direction = boundaryDirection(hexA, boundaryId);
  if (!hexB || direction === null) throw new Error(`No route along the edge ${boundaryId}`);
  return [direction + 5, direction + 1].map((side) => {
    const sum = hexAdd(hexAdd(hexA, hexB), hexNeighbor(hexA, side % 6));
    return { q: Math.ceil(sum.q / 3), r: Math.ceil(sum.r / 3), s: Math.ceil(sum.s / 3) };
  });
}

/**
 * The shortest route along edges from one edge to another, both included, as boundary IDs.
 *
 * The distance left is known exactly, so each step just takes an edge that is nearer. Where several
 * are, it takes the first in the order of `getEdgeNeighbors`, or the last if `flip`.
 */
export function edgeLine(from: string, to: string, flip: boolean = false): string[] {
  const goals = edgeEnds(to);
  const distance = (edge: string): number => {
    if (edge === to) return 0;
    const gaps = edgeEnds(edge).flatMap((end) =>
      goals.map((goal) =>
        [end.q - goal.q, end.r - goal.r, end.s - goal.s].reduce((sum, d) => sum + Math.abs(d), 0)
      )
    );
    return Math.min(...gaps) + 1;
  };
  const route = [from];
  for (let left = distance(from); left > 0; left--) {
    const nearer = getEdgeNeighbors(route[route.length - 1]).filter((e) => distance(e) < left);
    route.push(nearer[flip ? nearer.length - 1 : 0]);
  }
  return route;
}
