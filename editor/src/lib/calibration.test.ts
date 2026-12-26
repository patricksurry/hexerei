import type { Point } from '@hexmap/renderer';
import { describe, expect, it } from 'vitest';
import {
  applyNudge,
  type Correspondence,
  imageToWorld,
  parseCalibration,
  type SimilarityTransform,
  serializeCalibration,
  solveCalibration,
  toCssMatrix,
  worldToImage,
} from './calibration';

/** A scan made from world space by a known similarity, to check the solver recovers it. */
function scanOf(truth: SimilarityTransform): (world: Point) => Point {
  return (world) => worldToImage(truth, world);
}

function expectClose(actual: Point, expected: Point, digits = 9): void {
  expect(actual.x).toBeCloseTo(expected.x, digits);
  expect(actual.y).toBeCloseTo(expected.y, digits);
}

const IDENTITY: SimilarityTransform = { scale: 1, rotationRad: 0, offsetX: 0, offsetY: 0 };

describe('imageToWorld / worldToImage', () => {
  it('leaves points alone under the identity', () => {
    expectClose(imageToWorld(IDENTITY, { x: 3, y: -4 }), { x: 3, y: -4 });
  });

  it('scales, then rotates clockwise in y-down space, then offsets', () => {
    const t = { scale: 2, rotationRad: Math.PI / 2, offsetX: 10, offsetY: 20 };
    // (1, 0) scaled to (2, 0), rotated a quarter turn to (0, 2), offset to (10, 22).
    expectClose(imageToWorld(t, { x: 1, y: 0 }), { x: 10, y: 22 });
  });

  it('are inverses of each other', () => {
    const t = { scale: 0.37, rotationRad: -0.4, offsetX: -120, offsetY: 55 };
    const p = { x: 812.5, y: -33 };
    expectClose(worldToImage(t, imageToWorld(t, p)), p);
  });
});

describe('solveCalibration', () => {
  const truth: SimilarityTransform = {
    scale: 0.42,
    rotationRad: (3.5 * Math.PI) / 180,
    offsetX: -37.25,
    offsetY: 112.5,
  };
  const scan = scanOf(truth);
  const worldA = { x: 120, y: 80 };
  const worldB = { x: 2140, y: 1460 };
  const a: Correspondence = { image: scan(worldA), world: worldA };
  const b: Correspondence = { image: scan(worldB), world: worldB };

  it('recovers scale, rotation and offset of a rotated scan exactly', () => {
    const solved = solveCalibration(a, b);
    expect(solved.scale).toBeCloseTo(truth.scale, 12);
    expect(solved.rotationRad).toBeCloseTo(truth.rotationRad, 12);
    expect(solved.offsetX).toBeCloseTo(truth.offsetX, 9);
    expect(solved.offsetY).toBeCloseTo(truth.offsetY, 9);
  });

  it('maps both anchors onto their hex centers', () => {
    const solved = solveCalibration(a, b);
    expectClose(imageToWorld(solved, a.image), worldA);
    expectClose(imageToWorld(solved, b.image), worldB);
  });

  it('maps intermediate hexes onto their hex centers', () => {
    const solved = solveCalibration(a, b);
    for (const world of [
      { x: 500, y: 900 },
      { x: 1700, y: 200 },
      { x: -40, y: 2000 },
    ]) {
      expectClose(imageToWorld(solved, scan(world)), world);
    }
  });

  it('handles an upside-down scan', () => {
    const flipped = { ...truth, rotationRad: Math.PI - 0.01 };
    const flippedScan = scanOf(flipped);
    const solved = solveCalibration(
      { image: flippedScan(worldA), world: worldA },
      { image: flippedScan(worldB), world: worldB }
    );
    expect(solved.rotationRad).toBeCloseTo(flipped.rotationRad, 12);
  });

  it('rejects anchors at the same spot on the scan', () => {
    expect(() => solveCalibration(a, { image: a.image, world: worldB })).toThrow(/distinct/);
  });

  it('rejects anchors on the same hex', () => {
    expect(() => solveCalibration(a, { image: b.image, world: worldA })).toThrow(/distinct/);
  });
});

describe('applyNudge', () => {
  const base: SimilarityTransform = { scale: 0.5, rotationRad: 0.1, offsetX: 4, offsetY: 9 };
  const pivot = { x: 200, y: 100 };

  it('changes nothing without a nudge', () => {
    expect(applyNudge(base, {}, pivot)).toEqual(base);
  });

  it('shifts by whole world units', () => {
    const nudged = applyNudge(base, { dx: 1, dy: -2 }, pivot);
    const p = { x: 30, y: 40 };
    const before = imageToWorld(base, p);
    expectClose(imageToWorld(nudged, p), { x: before.x + 1, y: before.y - 2 });
  });

  it('rotates and scales about the pivot, which stays put', () => {
    const nudged = applyNudge(base, { dRotationDeg: 0.1, dScale: 0.01 }, pivot);
    expect(nudged.rotationRad).toBeCloseTo(base.rotationRad + (0.1 * Math.PI) / 180, 12);
    expect(nudged.scale).toBeCloseTo(base.scale * 1.01, 12);
    const pivotOnScan = worldToImage(base, pivot);
    expectClose(imageToWorld(nudged, pivotOnScan), pivot);
  });
});

describe('toCssMatrix', () => {
  it('writes the transform as a CSS matrix from image to world pixels', () => {
    const t = { scale: 2, rotationRad: Math.PI / 2, offsetX: 10, offsetY: 20 };
    const [a, b, c, d, e, f] = (toCssMatrix(t).match(/-?[\d.e-]+/g) ?? []).map(Number);
    // CSS maps (x, y) to (a x + c y + e, b x + d y + f).
    expectClose({ x: a * 1 + c * 0 + e, y: b * 1 + d * 0 + f }, imageToWorld(t, { x: 1, y: 0 }));
    expectClose({ x: a * 0 + c * 3 + e, y: b * 0 + d * 3 + f }, imageToWorld(t, { x: 0, y: 3 }));
    expect(toCssMatrix(t)).toMatch(/^matrix\(/);
  });

  it('writes no negative zeros', () => {
    expect(toCssMatrix({ scale: 2, rotationRad: 0, offsetX: 5, offsetY: 6 })).toBe(
      'matrix(2, 0, 0, 2, 5, 6)'
    );
  });
});

describe('sidecar JSON', () => {
  const t: SimilarityTransform = { scale: 0.42, rotationRad: 0.05, offsetX: -3, offsetY: 7.5 };

  it('round-trips the transform and image name', () => {
    const json = serializeCalibration(t, 'TRC5_Map_FINAL-150.jpg');
    const parsed = parseCalibration(json);
    expect(parsed.imageName).toBe('TRC5_Map_FINAL-150.jpg');
    expect(parsed.transform.scale).toBeCloseTo(t.scale, 12);
    expect(parsed.transform.rotationRad).toBeCloseTo(t.rotationRad, 12);
    expect(parsed.transform.offsetX).toBe(t.offsetX);
    expect(parsed.transform.offsetY).toBe(t.offsetY);
  });

  it('stores the rotation in degrees, as documented', () => {
    const sidecar = JSON.parse(serializeCalibration({ ...t, rotationRad: Math.PI / 4 }, 'x.png'));
    expect(Object.keys(sidecar).sort()).toEqual([
      'imageName',
      'offsetX',
      'offsetY',
      'rotationDeg',
      'scale',
    ]);
    expect(sidecar.rotationDeg).toBeCloseTo(45, 12);
  });

  it.each([
    ['not JSON', '{'],
    ['not an object', '[]'],
    ['missing a field', '{"imageName":"a","scale":1,"offsetX":0,"offsetY":0}'],
    ['a non-positive scale', '{"imageName":"a","scale":0,"offsetX":0,"offsetY":0,"rotationDeg":0}'],
    [
      'a non-numeric offset',
      '{"imageName":"a","scale":1,"offsetX":"0","offsetY":0,"rotationDeg":0}',
    ],
  ])('rejects %s', (_, json) => {
    expect(() => parseCalibration(json)).toThrow(/calibration/i);
  });
});
