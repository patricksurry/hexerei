/**
 * Locks a reference scan onto the rendered map: a similarity transform (uniform scale, rotation
 * and offset) from image pixels to world units, solved from two hexes whose centers are known on
 * both. Calibration is editor state only and never touches the `.hexmap.yaml` file.
 */
import type { Point } from '@hexmap/renderer';

/** world = R(rotationRad) · scale · image + offset, with y growing downward as in SVG. */
export interface SimilarityTransform {
  scale: number;
  rotationRad: number;
  offsetX: number;
  offsetY: number;
}

/** A spot on the scan and the hex center (from the RenderGraph) it shows. */
export interface Correspondence {
  image: Point;
  world: Point;
}

/** Fine-tuning after a two-point solve, for scans that are slightly off. */
export interface CalibrationNudge {
  /** World units. */
  dx?: number;
  dy?: number;
  dRotationDeg?: number;
  /** Fractional change of scale, e.g. 0.01 for 1% larger. */
  dScale?: number;
}

/** The sidecar file a calibration is shared in. */
interface CalibrationSidecar {
  imageName: string;
  scale: number;
  offsetX: number;
  offsetY: number;
  rotationDeg: number;
}

const DEGREES = 180 / Math.PI;

export function imageToWorld(t: SimilarityTransform, p: Point): Point {
  const cos = Math.cos(t.rotationRad) * t.scale;
  const sin = Math.sin(t.rotationRad) * t.scale;
  return { x: cos * p.x - sin * p.y + t.offsetX, y: sin * p.x + cos * p.y + t.offsetY };
}

export function worldToImage(t: SimilarityTransform, p: Point): Point {
  const cos = Math.cos(t.rotationRad) / t.scale;
  const sin = Math.sin(t.rotationRad) / t.scale;
  const x = p.x - t.offsetX;
  const y = p.y - t.offsetY;
  return { x: cos * x + sin * y, y: -sin * x + cos * y };
}

/** Solves the transform mapping both anchors exactly onto their hex centers. */
export function solveCalibration(a: Correspondence, b: Correspondence): SimilarityTransform {
  const imageDx = b.image.x - a.image.x;
  const imageDy = b.image.y - a.image.y;
  const worldDx = b.world.x - a.world.x;
  const worldDy = b.world.y - a.world.y;
  const imageLength = Math.hypot(imageDx, imageDy);
  const worldLength = Math.hypot(worldDx, worldDy);
  if (imageLength === 0 || worldLength === 0) {
    throw new Error('Calibration needs two distinct hexes at two distinct spots on the scan');
  }
  const scale = worldLength / imageLength;
  const rotationRad = Math.atan2(worldDy, worldDx) - Math.atan2(imageDy, imageDx);
  const rotated = imageToWorld({ scale, rotationRad, offsetX: 0, offsetY: 0 }, a.image);
  return { scale, rotationRad, offsetX: a.world.x - rotated.x, offsetY: a.world.y - rotated.y };
}

/** Rotates and scales the transform about a world-space pivot, then shifts it. */
export function applyNudge(
  t: SimilarityTransform,
  { dx = 0, dy = 0, dRotationDeg = 0, dScale = 0 }: CalibrationNudge,
  pivot: Point
): SimilarityTransform {
  const factor = 1 + dScale;
  const angle = dRotationDeg / DEGREES;
  const cos = Math.cos(angle) * factor;
  const sin = Math.sin(angle) * factor;
  // The old offset, relative to the pivot, turns and grows with everything else.
  const relX = t.offsetX - pivot.x;
  const relY = t.offsetY - pivot.y;
  return {
    scale: t.scale * factor,
    rotationRad: t.rotationRad + angle,
    offsetX: pivot.x + cos * relX - sin * relY + dx,
    offsetY: pivot.y + sin * relX + cos * relY + dy,
  };
}

/** The transform as a CSS `matrix()`, for an image element with `transform-origin: 0 0`. */
export function toCssMatrix(t: SimilarityTransform): string {
  const cos = Math.cos(t.rotationRad) * t.scale;
  const sin = Math.sin(t.rotationRad) * t.scale;
  return `matrix(${[cos, sin, -sin, cos, t.offsetX, t.offsetY].join(', ')})`;
}

export function serializeCalibration(t: SimilarityTransform, imageName: string): string {
  const sidecar: CalibrationSidecar = {
    imageName,
    scale: t.scale,
    offsetX: t.offsetX,
    offsetY: t.offsetY,
    rotationDeg: t.rotationRad * DEGREES,
  };
  return JSON.stringify(sidecar, null, 2);
}

function isSidecar(value: unknown): value is CalibrationSidecar {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const v = value as Record<keyof CalibrationSidecar, unknown>;
  const numbers = [v.scale, v.offsetX, v.offsetY, v.rotationDeg];
  return (
    typeof v.imageName === 'string' &&
    numbers.every((n) => typeof n === 'number' && Number.isFinite(n)) &&
    (v.scale as number) > 0
  );
}

export function parseCalibration(json: string): {
  imageName: string;
  transform: SimilarityTransform;
} {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    throw new Error('Calibration file is not valid JSON');
  }
  if (!isSidecar(value)) {
    throw new Error(
      'Calibration file needs imageName, a positive scale, offsetX, offsetY and rotationDeg'
    );
  }
  const { imageName, scale, offsetX, offsetY, rotationDeg } = value;
  return { imageName, transform: { scale, rotationRad: rotationDeg / DEGREES, offsetX, offsetY } };
}
