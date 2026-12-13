import { noise2D } from './noise.js';
import { boundsOf, nearestOnRing, pointInRings, signedArea } from './polygon.js';
import { createRng, hashString } from './prng.js';
import type {
  Point,
  RenderEdgeChain,
  RenderHexPath,
  RenderHexside,
  RenderRegion,
  WorldRect,
} from './types.js';

// Amplitudes, offsets and limits in the options below are fractions of `hexSize`.

interface GeometryOptions {
  /** Hex circumradius in world units, as in the RenderGraph. */
  hexSize: number;
}

/** A smooth curve, as SVG path data and as densely sampled points. */
export interface OrganicCurve {
  d: string;
  points: Point[];
}

// --- Vector helpers ---------------------------------------------------------

function lerp(a: Point, b: Point, t: number): Point {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

function midpoint(a: Point, b: Point): Point {
  return lerp(a, b, 0.5);
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/** The point nearest to `p` that is at most `radius` from `anchor`. */
function clampToDisc(p: Point, anchor: Point, radius: number): Point {
  const distance = Math.hypot(p.x - anchor.x, p.y - anchor.y);
  return distance <= radius ? p : lerp(anchor, p, radius / distance);
}

/** Moves `p` by `distance` to the left-hand normal of the direction `from` -> `to`. */
function offsetAlongNormal(p: Point, from: Point, to: Point, distance: number): Point {
  const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
  return {
    x: p.x + ((to.y - from.y) / length) * distance,
    y: p.y - ((to.x - from.x) / length) * distance,
  };
}

/** Value noise rarely nears its limits, so it is stretched to use the whole of [-1, 1]. */
const NOISE_GAIN = 1.8;

/** Coherent displacement in [-1, 1] with features of about `wavelength` world units. */
function displacementNoise(p: Point, wavelength: number, seed: number): number {
  return clamp(NOISE_GAIN * noise2D(p.x / wavelength, p.y / wavelength, seed), -1, 1);
}

// --- Curves -----------------------------------------------------------------

const SAMPLES_PER_PIECE = 8;

/** One quadratic Bezier, starting where the previous piece ended. */
interface QuadraticPiece {
  control: Point;
  end: Point;
}

function formatPoint({ x, y }: Point): string {
  return `${Number(x.toFixed(3))} ${Number(y.toFixed(3))}`;
}

function traceQuadratics(start: Point, pieces: QuadraticPiece[]): OrganicCurve {
  const points = [start];
  let d = `M${formatPoint(start)}`;
  let from = start;
  for (const { control, end } of pieces) {
    d += `Q${formatPoint(control)} ${formatPoint(end)}`;
    for (let step = 1; step < SAMPLES_PER_PIECE; step++) {
      const t = step / SAMPLES_PER_PIECE;
      points.push(lerp(lerp(from, control, t), lerp(control, end, t), t));
    }
    points.push(end);
    from = end;
  }
  return { d, points };
}

/** Quadratic B-spline that starts and ends exactly on the first and last of `controls`. */
function openSpline(controls: Point[]): OrganicCurve {
  const last = controls.length - 1;
  const pieces = controls.slice(1, last).map((control, i): QuadraticPiece => {
    const next = controls[i + 2];
    return { control, end: i + 2 === last ? next : midpoint(control, next) };
  });
  return traceQuadratics(controls[0], pieces);
}

/** Closed quadratic B-spline around a ring of control points. */
function closedSpline(ring: Point[]): OrganicCurve {
  const pieces = ring.map(
    (control, i): QuadraticPiece => ({
      control,
      end: midpoint(control, ring[(i + 1) % ring.length]),
    })
  );
  const { d, points } = traceQuadratics(midpoint(ring[ring.length - 1], ring[0]), pieces);
  return { d: `${d}Z`, points };
}

// --- Polyline sampling ------------------------------------------------------

export interface PolylineSample {
  point: Point;
  /** Unit direction of travel. */
  tangent: Point;
  /** `tangent` turned by +90 degrees (clockwise on screen, where y grows downward). */
  normal: Point;
}

function polylineLength(points: Point[]): number {
  return points
    .slice(1)
    .reduce((sum, p, i) => sum + Math.hypot(p.x - points[i].x, p.y - points[i].y), 0);
}

/** Samples at arc lengths `first`, `first + step`, ... along a polyline. */
function sampleAtIntervals(
  points: Point[],
  first: number,
  step: number,
  count: number
): PolylineSample[] {
  const samples: PolylineSample[] = [];
  const tolerance = step * 1e-9;
  let travelled = 0;
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length === 0) continue;
    const tangent = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
    const normal = { x: -tangent.y, y: tangent.x };
    while (samples.length < count) {
      const along = first + samples.length * step - travelled;
      if (along > length + tolerance) break;
      samples.push({ point: lerp(a, b, Math.min(1, along / length)), tangent, normal });
    }
    travelled += length;
  }
  return samples;
}

/**
 * Evenly spaced positions and directions along a curve, e.g. for railroad sleepers.
 * Samples are centered on the curve, leaving equal gaps of under half a spacing at both ends.
 */
export function samplePolyline(points: Point[], spacing: number): PolylineSample[] {
  const length = polylineLength(points);
  if (spacing <= 0 || length === 0) return [];
  const intervals = Math.floor(length / spacing);
  return sampleAtIntervals(points, (length - intervals * spacing) / 2, spacing, intervals + 1);
}

/** Resamples a closed ring at equal intervals as close as possible to `spacing`. */
function resampleRing(ring: Point[], spacing: number): Point[] {
  const loop = [...ring, ring[0]];
  const length = polylineLength(loop);
  const count = Math.max(3, Math.round(length / spacing));
  return sampleAtIntervals(loop, 0, length / count, count).map(({ point }) => point);
}

// --- Hex paths --------------------------------------------------------------

export interface HexPathOptions extends GeometryOptions {
  /** 0 keeps rigid hex centers; 1 allows full relaxation (default 1). */
  relaxation?: number;
  /** Hexsides are crossed at t in [edgeMargin, 1 - edgeMargin] (default 0.22). */
  edgeMargin?: number;
  /** Hexes whose center the curve must pass through, e.g. junctions where another path ends. */
  pinnedHexIds?: ReadonlySet<string>;
}

export interface HexPathCrossing {
  edgeId: string;
  /** Position along the hexside, from its `a` (0) to its `b` (1). */
  t: number;
  point: Point;
}

export interface OrganicHexPath extends OrganicCurve {
  /** Where the curve crosses each hexside of the path, in order. */
  crossings: HexPathCrossing[];
}

/** How far the control point of a hex may stray from its center; inside the inradius (0.87). */
const MAX_CONTROL_OFFSET = 0.55;
const HEX_PATH_ITERATIONS = 60;
const HEX_PATH_STEP = 0.6;
const MAX_STEP_HALVINGS = 4;

/** Parameter along hexside `a` -> `b` at which the line through `p` and `q` crosses it. */
function crossingParameter(p: Point, q: Point, { a, b }: RenderHexside): number {
  const dx = q.x - p.x;
  const dy = q.y - p.y;
  return ((p.x - a.x) * dy - (p.y - a.y) * dx) / ((b.x - a.x) * dy - (b.y - a.y) * dx);
}

/** The point at which the line through `p` and `q` crosses a hexside. */
function crossingPoint(p: Point, q: Point, side: RenderHexside): Point {
  return lerp(side.a, side.b, crossingParameter(p, q, side));
}

/**
 * Pulls each hex's control point toward the line between its neighbors or, in a pinned hex, to
 * where a smooth curve runs through the center. Moves are only accepted if both adjacent hexsides
 * are still crossed within the margin. Centers cross at t = 0.5, so the path satisfies that
 * constraint from the first iteration to the last.
 */
function relaxControls(path: RenderHexPath, options: HexPathOptions): Point[] {
  const { hexSize, relaxation = 1, edgeMargin = 0.22, pinnedHexIds } = options;
  const { hexIds, centers, crossings, startEdge, endEdge } = path;
  const maxOffset = MAX_CONTROL_OFFSET * hexSize * clamp(relaxation, 0, 1);
  const controls = [...centers];

  const crossesWithinMargin = (index: number, from?: Point, to?: Point): boolean => {
    const side = crossings[index];
    if (!(side && from && to)) return true;
    const t = crossingParameter(from, to, side);
    return t >= edgeMargin && t <= 1 - edgeMargin;
  };

  /** Where the curve enters (or leaves) hex `i` if its neighbor's control is `neighbor`. */
  const gateway = (i: number, neighbor: Point | undefined, index: number, exit?: RenderHexside) =>
    neighbor ? crossingPoint(controls[i], neighbor, crossings[index]) : exit?.midpoint;

  /** Where control `i` would ideally be; undefined at ends, which stay at their hex center. */
  const idealControl = (i: number): Point | undefined => {
    const isPinned = pinnedHexIds?.has(hexIds[i]);
    const before = isPinned
      ? gateway(i, controls[i - 1], i - 1, startEdge)
      : (controls[i - 1] ?? startEdge?.midpoint);
    const after = isPinned
      ? gateway(i, controls[i + 1], i, endEdge)
      : (controls[i + 1] ?? endEdge?.midpoint);
    if (!(before && after)) return undefined;
    // A quadratic passes halfway between its control point and the middle of its ends.
    return isPinned ? lerp(midpoint(before, after), centers[i], 2) : midpoint(before, after);
  };

  /** Where to move control `i` next: the longest acceptable step, or where it is already. */
  const relaxed = (i: number): Point => {
    const target = idealControl(i);
    if (!target) return controls[i];
    for (let halvings = 0; halvings <= MAX_STEP_HALVINGS; halvings++) {
      const moved = lerp(controls[i], target, HEX_PATH_STEP / 2 ** halvings);
      const candidate = clampToDisc(moved, centers[i], maxOffset);
      const isAcceptable =
        crossesWithinMargin(i - 1, controls[i - 1], candidate) &&
        crossesWithinMargin(i, candidate, controls[i + 1]);
      if (isAcceptable) return candidate;
    }
    return controls[i];
  };

  for (let iteration = 0; iteration < HEX_PATH_ITERATIONS; iteration++) {
    for (let i = 0; i < controls.length; i++) controls[i] = relaxed(i);
  }
  return controls;
}

/**
 * The way from `entry` to `exit` running exactly through `center`. If `control` could move to its
 * ideal position, this is just the single piece that it defines, split in two. If not, the curve
 * turns more tightly near the center, but still leaves `entry` and reaches `exit` in the same
 * direction as the single piece, so neighboring hexes join smoothly.
 */
function piecesThroughCenter(
  entry: Point,
  control: Point,
  center: Point,
  exit: Point
): QuadraticPiece[] {
  const chord = { x: exit.x - entry.x, y: exit.y - entry.y };
  const distanceFromChord = (p: Point) => (p.x - entry.x) * chord.y - (p.y - entry.y) * chord.x;
  const height = distanceFromChord(control);
  // Both inner controls lie on the parallel to the chord through the center: the tangent there.
  const isStraight = Math.abs(height) <= 1e-9 * (chord.x ** 2 + chord.y ** 2);
  const share = isStraight ? 0.5 : clamp(distanceFromChord(center) / height, 0, 1);
  return [
    { control: lerp(entry, control, share), end: center },
    { control: lerp(exit, control, share), end: exit },
  ];
}

/**
 * Relaxes a hex path into a sweeping curve that still crosses each shared hexside well clear of
 * its vertices.
 *
 * The curve is a quadratic B-spline with one control point per hex, whose pieces join exactly
 * where the control polygon crosses the hexsides. Each piece therefore lies within its own
 * (convex) hex, and tangents match across every hexside. Pinned hexes take two pieces, under the
 * same guarantees, to run through their center.
 */
export function solveHexPath(path: RenderHexPath, options: HexPathOptions): OrganicHexPath {
  const controls = relaxControls(path, options);
  const crossings = path.crossings.map((side, i): HexPathCrossing => {
    const t = crossingParameter(controls[i], controls[i + 1], side);
    return { edgeId: side.edgeId, t, point: lerp(side.a, side.b, t) };
  });

  const start = path.startEdge?.midpoint ?? controls[0];
  const end = path.endEdge?.midpoint ?? controls[controls.length - 1];
  const pieces = controls.flatMap((control, i): QuadraticPiece[] => {
    const entry = crossings[i - 1]?.point ?? start;
    const exit = crossings[i]?.point ?? end;
    // A path that ends in this hex reaches its center anyway.
    const passesThrough = entry !== control && exit !== control;
    return passesThrough && options.pinnedHexIds?.has(path.hexIds[i])
      ? piecesThroughCenter(entry, control, path.centers[i], exit)
      : [{ control, end: exit }];
  });
  return { ...traceQuadratics(start, pieces), crossings };
}

// --- Edge chains ------------------------------------------------------------

export interface EdgeChainOptions extends GeometryOptions {
  /** 0 keeps the exact hex vertices; 1 allows the full `maxVertexOffset` (default 1). */
  relaxation?: number;
  /** Furthest a vertex may move from its true position (default 0.22). */
  maxVertexOffset?: number;
  /** Furthest an edge midpoint may meander along the edge's normal (default 0.18). */
  maxMeander?: number;
  seed?: number;
}

export interface OrganicEdgeChain extends OrganicCurve {
  /** Relaxed positions matching the chain's `vertices`. */
  vertices: Point[];
  /** Meandered midpoints: `midpoints[i]` lies between `vertices[i]` and `vertices[i + 1]`. */
  midpoints: Point[];
}

const EDGE_CHAIN_ITERATIONS = 12;
const MEANDER_WAVELENGTH = 1.3;

/** Smooths a vertex chain, keeping each vertex within `maxOffset` of its true position. */
function relaxVertices(vertices: Point[], isRing: boolean, maxOffset: number): Point[] {
  const count = vertices.length;
  let relaxed = vertices;
  for (let iteration = 0; iteration < EDGE_CHAIN_ITERATIONS; iteration++) {
    const current = relaxed;
    relaxed = current.map((p, i) => {
      // Open ends stay put, so that tributaries still meet at their confluence.
      if (!isRing && (i === 0 || i === count - 1)) return p;
      const target = midpoint(current[(i + count - 1) % count], current[(i + 1) % count]);
      return clampToDisc(midpoint(p, target), vertices[i], maxOffset);
    });
  }
  return relaxed;
}

/**
 * Relaxes a river (or cliff, coastline...) into a meandering curve that still hugs its hexsides:
 * a quadratic B-spline controlled by alternating relaxed vertices and displaced edge midpoints.
 */
export function solveEdgeChain(
  chain: RenderEdgeChain,
  options: EdgeChainOptions
): OrganicEdgeChain {
  const { hexSize, relaxation = 1, maxVertexOffset = 0.22, maxMeander = 0.18, seed = 0 } = options;
  const maxOffset = maxVertexOffset * hexSize * clamp(relaxation, 0, 1);
  // A loop that hangs off a junction keeps its common end fixed, like any open chain.
  const isRing = chain.closed && !chain.startJunction;

  const distinct = isRing ? chain.vertices.slice(0, -1) : chain.vertices;
  const relaxed = relaxVertices(distinct, isRing, maxOffset);
  const vertices = isRing ? [...relaxed, relaxed[0]] : relaxed;
  const midpoints = vertices.slice(1).map((to, i) => {
    const from = vertices[i];
    const middle = midpoint(from, to);
    const meander = displacementNoise(middle, MEANDER_WAVELENGTH * hexSize, seed);
    return offsetAlongNormal(middle, from, to, meander * maxMeander * hexSize);
  });

  const controls = midpoints.flatMap((middle, i) => [vertices[i], middle]);
  const curve = isRing
    ? closedSpline(controls)
    : openSpline([...controls, vertices[vertices.length - 1]]);
  return { ...curve, vertices, midpoints };
}

// --- Regions ----------------------------------------------------------------

export interface RegionOptions extends GeometryOptions {
  /** Chaikin corner-cutting passes (default 1); more passes turn lone hexes into circles. */
  smoothing?: number;
  /** Amplitude of the broad lobes and coves (default 0.18). */
  lowAmplitude?: number;
  /** Amplitude of the shoreline or treeline detail (default 0.06). */
  mediumAmplitude?: number;
  /** Furthest the outline may retreat inside the true hex boundary (default 0.18). */
  maxInset?: number;
  /** Furthest the outline may spill over the true hex boundary (default 0.14). */
  maxOutset?: number;
  /** Draw the outline as overlapping tree crowns. */
  scalloped?: boolean;
  seed?: number;
}

export interface OrganicRegion {
  /** SVG path data for all rings, to be filled with the even-odd rule. */
  d: string;
  /** Dense outlines: the outer ring followed by any holes. */
  rings: Point[][];
}

const LOW_WAVELENGTH = 1.2;
const MEDIUM_WAVELENGTH = 0.4;
const MEDIUM_SEED_OFFSET = 101;
const OUTLINE_SPACING = 0.08;
const SETTLING_PASSES = 3;
/** Share of the corridor that noise alone may fill. */
const SOFT_LIMIT = 0.85;
const CROWN_SPACING = 0.3;
const CROWN_HEIGHT = 0.07;
const SAMPLES_PER_CROWN = 6;

/** One pass of Chaikin corner cutting on a closed ring. */
function cutCorners(ring: Point[]): Point[] {
  return ring.flatMap((p, i) => {
    const next = ring[(i + 1) % ring.length];
    return [lerp(p, next, 0.25), lerp(p, next, 0.75)];
  });
}

/** Compresses `value` smoothly into (-limit, limit), leaving small values almost unchanged. */
function easeToLimit(value: number, limit: number): number {
  return limit > 0 ? limit * Math.tanh(value / limit) : 0;
}

/** Rescales `values` linearly so that they span [-1, 1]. */
function stretchToUnitRange(values: number[]): number[] {
  const min = values.reduce((a, b) => Math.min(a, b));
  const max = values.reduce((a, b) => Math.max(a, b));
  return max > min ? values.map((value) => (2 * (value - min)) / (max - min) - 1) : values;
}

/** Moves every point halfway toward the midpoint of its neighbors. */
function averageNeighbors(ring: Point[]): Point[] {
  const count = ring.length;
  return ring.map((p, i) =>
    midpoint(p, midpoint(ring[(i + count - 1) % count], ring[(i + 1) % count]))
  );
}

function isInsideRegion(p: Point, boundary: Point[], isHole: boolean): boolean {
  return pointInRings(p, [boundary]) !== isHole;
}

/** Signed distance from `boundary` to `p`: negative inside the region. */
function boundaryOffset(p: Point, boundary: Point[], isHole: boolean): number {
  const { distance } = nearestOnRing(p, boundary);
  return isInsideRegion(p, boundary, isHole) ? -distance : distance;
}

/** Pulls `p` back toward `boundary` if it strays too far to either side of it. */
function clampToCorridor(
  p: Point,
  boundary: Point[],
  isHole: boolean,
  maxInset: number,
  maxOutset: number
): Point {
  const { point: nearest } = nearestOnRing(p, boundary);
  return clampToDisc(p, nearest, isInsideRegion(p, boundary, isHole) ? maxInset : maxOutset);
}

/** Replaces a ring by convex arcs that bulge away from the region. */
function scallop(ring: Point[], hexSize: number): Point[] {
  const anchors = resampleRing(ring, CROWN_SPACING * hexSize);
  return anchors.flatMap((from, i) => {
    const to = anchors[(i + 1) % anchors.length];
    // A quadratic rises to half the height of its control point.
    const control = offsetAlongNormal(midpoint(from, to), from, to, 2 * CROWN_HEIGHT * hexSize);
    return Array.from({ length: SAMPLES_PER_CROWN }, (_, step) => {
      const t = step / SAMPLES_PER_CROWN;
      return lerp(lerp(from, control, t), lerp(control, to, t), t);
    });
  });
}

function organicRing(boundary: Point[], options: RegionOptions): Point[] {
  const { hexSize, smoothing = 1, lowAmplitude = 0.18, mediumAmplitude = 0.06 } = options;
  const { maxInset = 0.18, maxOutset = 0.14, scalloped = false, seed = 0 } = options;
  const isHole = signedArea(boundary) < 0;
  const clampRing = (ring: Point[], outset: number) =>
    ring.map((p) => clampToCorridor(p, boundary, isHole, maxInset * hexSize, outset * hexSize));
  // Clamping alone leaves kinks where the outline meets the corridor's limits, so it alternates
  // with averaging. It comes last, so the corridor still holds exactly.
  const settleRing = (ring: Point[], outset: number) => {
    let settled = clampRing(ring, outset);
    for (let pass = 0; pass < SETTLING_PASSES; pass++) {
      settled = clampRing(averageNeighbors(settled), outset);
    }
    return settled;
  };

  let smoothed = boundary;
  for (let pass = 0; pass < smoothing; pass++) smoothed = cutCorners(smoothed);

  const outline = resampleRing(smoothed, OUTLINE_SPACING * hexSize);
  const count = outline.length;
  // Noise can be almost flat around a lone hex, which would leave it looking like a circle.
  // Stretching the broad octave to its full range gives every outline both lobes and coves.
  const lobes = stretchToUnitRange(
    outline.map((p) => displacementNoise(p, LOW_WAVELENGTH * hexSize, seed))
  );
  const displaced = outline.map((p, i) => {
    const detail = displacementNoise(p, MEDIUM_WAVELENGTH * hexSize, seed + MEDIUM_SEED_OFFSET);
    const shift = lowAmplitude * lobes[i] + mediumAmplitude * detail;
    // Normals taken over a wide base turn gradually, so corners do not fold over themselves.
    const from = outline[(i + count - 2) % count];
    const to = outline[(i + 2) % count];
    // Corner cutting has used up part of the corridor already, so noise eases into what is left.
    // Stopping short of the limits, which turn sharply at corners, leaves room for rounding them.
    const offset = boundaryOffset(p, boundary, isHole) / hexSize;
    const room = shift < 0 ? SOFT_LIMIT * maxInset + offset : SOFT_LIMIT * maxOutset - offset;
    const eased = easeToLimit(shift, room);
    return offsetAlongNormal(p, from, to, eased * hexSize);
  });

  if (!scalloped) return settleRing(displaced, maxOutset);
  // Leave room for the crowns, which bulge outward from here.
  const canopy = settleRing(displaced, Math.max(0, maxOutset - CROWN_HEIGHT));
  return clampRing(scallop(canopy, hexSize), maxOutset);
}

/**
 * Turns a region's hex boundary into a natural outline. Light corner cutting removes the hex
 * sawteeth, world-space noise breaks up the circles that would otherwise result, and a corridor
 * around the true boundary keeps every hex recognizably in or out.
 */
export function buildOrganicRegionPath(
  region: Pick<RenderRegion, 'outer' | 'holes'>,
  options: RegionOptions
): OrganicRegion {
  const rings = [region.outer, ...region.holes].map((ring) => organicRing(ring, options));
  const outlines = rings.map((ring) =>
    // Crowns are drawn point by point: a spline would round off the cusps between them.
    options.scalloped ? `M${ring.map(formatPoint).join('L')}Z` : closedSpline(ring).d
  );
  return { d: outlines.join(''), rings };
}

// --- Region scatter ---------------------------------------------------------

export interface ScatterOptions {
  /** Distance between neighboring points before jitter, in world units. */
  spacing: number;
  /** Minimum distance from the region's outline, in world units (default 0). */
  edgeMargin?: number;
  /** Probability of leaving out a point, for a natural uneven density (default 0.14). */
  clearing?: number;
  seed?: number;
}

export interface ScatterPoint extends Point {
  /** Distance to the region's outline, e.g. to taper tree sizes. */
  edgeDistance: number;
  /** Stable random value in [0, 1) for varying the symbol. */
  variation: number;
}

/** Largest displacement on either axis; keeps points at least a quarter spacing apart. */
const MAX_JITTER = 0.3;

interface BoundedRing {
  ring: Point[];
  bounds: WorldRect;
}

function distanceToBounds(p: Point, { minX, minY, maxX, maxY }: WorldRect): number {
  return Math.hypot(Math.max(minX - p.x, 0, p.x - maxX), Math.max(minY - p.y, 0, p.y - maxY));
}

/** Distance from `p` to the enclosing outline, or undefined when `p` is outside the rings. */
function interiorDistance(p: Point, rings: BoundedRing[]): number | undefined {
  const enclosing = rings.filter(({ bounds }) => distanceToBounds(p, bounds) === 0);
  if (
    !pointInRings(
      p,
      enclosing.map(({ ring }) => ring)
    )
  )
    return undefined;
  let distance = Infinity;
  for (const { ring, bounds } of rings) {
    if (distanceToBounds(p, bounds) < distance) {
      distance = Math.min(distance, nearestOnRing(p, ring).distance);
    }
  }
  return distance;
}

/**
 * Scatters points over the area enclosed by `rings` (even-odd) on a jittered triangular lattice.
 * The lattice ignores the hex grid, so no gutters appear along interior hexsides. It is fixed in
 * world space with per-node randomness, so editing one region never reshuffles another.
 */
export function scatterAcrossRegions(rings: Point[][], options: ScatterOptions): ScatterPoint[] {
  const { spacing, edgeMargin = 0, clearing = 0.14, seed = 0 } = options;
  if (spacing <= 0) return [];

  const boundedRings = rings.map((ring): BoundedRing => ({ ring, bounds: boundsOf(ring) }));
  const { minX, minY, maxX, maxY } = boundsOf(rings.flat());
  const rowHeight = (spacing * Math.sqrt(3)) / 2;
  const points: ScatterPoint[] = [];
  // Start and end one node beyond the bounds, since jitter may carry a point back inside.
  for (let row = Math.floor(minY / rowHeight) - 1; row <= maxY / rowHeight + 1; row++) {
    const shift = row % 2 === 0 ? 0 : 0.5;
    for (let col = Math.floor(minX / spacing) - 1; col <= maxX / spacing + 1; col++) {
      const random = createRng(hashString(`${seed}:${row}:${col}`));
      const p = {
        x: (col + shift + (2 * random() - 1) * MAX_JITTER) * spacing,
        y: row * rowHeight + (2 * random() - 1) * MAX_JITTER * spacing,
      };
      const isClearing = random() < clearing;
      const variation = random();
      const edgeDistance = isClearing ? undefined : interiorDistance(p, boundedRings);
      if (edgeDistance !== undefined && edgeDistance >= edgeMargin) {
        points.push({ ...p, edgeDistance, variation });
      }
    }
  }
  return points;
}
