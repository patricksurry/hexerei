import { samplePolyline } from './organic-geometry.js';
import type { Point } from './types.js';

export interface CurveLabelOptions {
  hexSize: number;
  /** Places to keep clear of, e.g. cities with labels of their own. */
  obstacles: Point[];
  /** Preferred position along the curve, 0..1. */
  share: number;
}

export interface CurveLabel {
  position: Point;
  /** Rotation in degrees, within a quarter turn of upright. */
  angle: number;
  /** Suitability of the stretch, for choosing between curves; higher is better. */
  score: number;
}

// Distances are fractions of hexSize.
const SAMPLE_SPACING = 0.35;
/** Samples on either side that a label spans. */
const LABEL_REACH = 3;
const LABEL_OFFSET = 0.24;
/** Distance at which an obstacle no longer matters. */
const CLEARANCE = 2.5;

const STRAIGHTNESS_WEIGHT = 2;
const CLEARANCE_WEIGHT = 1.5;

/** Finds a fairly straight, uncluttered stretch of a curve to letter a name along. */
export function placeAlongCurve(points: Point[], options: CurveLabelOptions): CurveLabel {
  const { hexSize, obstacles, share } = options;
  const samples = samplePolyline(points, SAMPLE_SPACING * hexSize);
  const last = samples.length - 1;

  const candidates = samples.map(({ point, tangent }, i) => {
    const from = samples[Math.max(0, i - LABEL_REACH)].point;
    const to = samples[Math.min(last, i + LABEL_REACH)].point;
    const span = Math.hypot(to.x - from.x, to.y - from.y);
    const direction = span > 0 ? { x: (to.x - from.x) / span, y: (to.y - from.y) / span } : tangent;
    const clearance = Math.min(
      CLEARANCE,
      ...obstacles.map((o) => Math.hypot(o.x - point.x, o.y - point.y) / hexSize)
    );
    const score =
      (STRAIGHTNESS_WEIGHT * span) / (2 * LABEL_REACH * SAMPLE_SPACING * hexSize) +
      (CLEARANCE_WEIGHT * clearance) / CLEARANCE -
      Math.abs(i / (last || 1) - share);
    return { point, direction, score };
  });
  const { point, direction, score } = candidates.reduce((a, b) => (b.score > a.score ? b : a));

  const isBackward = direction.x < 0 || (direction.x === 0 && direction.y > 0);
  const reading = isBackward ? { x: -direction.x, y: -direction.y } : direction;
  return {
    position: {
      x: point.x + reading.y * LABEL_OFFSET * hexSize,
      y: point.y - reading.x * LABEL_OFFSET * hexSize,
    },
    angle: (Math.atan2(reading.y, reading.x) * 180) / Math.PI,
    score,
  };
}
