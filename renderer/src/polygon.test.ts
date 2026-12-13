import { describe, expect, it } from 'vitest';
import { boundsOf, nearestOnRing, pointInRings, signedArea } from './polygon.js';

const square = [
  { x: 0, y: 0 },
  { x: 4, y: 0 },
  { x: 4, y: 4 },
  { x: 0, y: 4 },
];
const hole = [
  { x: 1, y: 1 },
  { x: 1, y: 3 },
  { x: 3, y: 3 },
  { x: 3, y: 1 },
];

describe('polygon', () => {
  it('signs the area by winding', () => {
    expect(signedArea(square)).toBe(16);
    expect(signedArea(hole)).toBe(-4);
  });

  it('bounds a set of points, collapsing to the origin when empty', () => {
    expect(boundsOf(square)).toEqual({ minX: 0, minY: 0, maxX: 4, maxY: 4 });
    expect(boundsOf([])).toEqual({ minX: 0, minY: 0, maxX: 0, maxY: 0 });
  });

  it('applies the even-odd rule across rings', () => {
    expect(pointInRings({ x: 0.5, y: 2 }, [square, hole])).toBe(true);
    expect(pointInRings({ x: 2, y: 2 }, [square, hole])).toBe(false);
    expect(pointInRings({ x: 5, y: 2 }, [square, hole])).toBe(false);
  });

  it('finds the nearest point on an edge, a corner and the closing edge', () => {
    expect(nearestOnRing({ x: 2, y: -1 }, square)).toEqual({ point: { x: 2, y: 0 }, distance: 1 });
    expect(nearestOnRing({ x: 7, y: 8 }, square)).toEqual({ point: { x: 4, y: 4 }, distance: 5 });
    expect(nearestOnRing({ x: -2, y: 2 }, square)).toEqual({ point: { x: 0, y: 2 }, distance: 2 });
  });
});
