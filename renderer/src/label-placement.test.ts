import { describe, expect, it } from 'vitest';
import { placeAlongCurve } from './label-placement.js';
import type { Point } from './types.js';

const line = (from: Point, to: Point): Point[] =>
  Array.from({ length: 101 }, (_, i) => ({
    x: from.x + ((to.x - from.x) * i) / 100,
    y: from.y + ((to.y - from.y) * i) / 100,
  }));
const EAST = line({ x: 0, y: 0 }, { x: 200, y: 0 });
const options = { hexSize: 10, obstacles: [], share: 0.5 };

describe('placeAlongCurve', () => {
  it('centers a label just above a straight curve', () => {
    const { position, angle } = placeAlongCurve(EAST, options);
    expect(angle).toBeCloseTo(0);
    expect(Math.abs(position.x - 100)).toBeLessThan(10);
    expect(position.y).toBeLessThan(0);
    expect(position.y).toBeGreaterThan(-5);
  });

  it('never turns a label upside down, whichever way the curve runs', () => {
    const { position, angle } = placeAlongCurve([...EAST].reverse(), options);
    expect(angle).toBeCloseTo(0);
    expect(position.y).toBeLessThan(0);
    const steep = placeAlongCurve(line({ x: 100, y: 100 }, { x: 0, y: 0 }), options);
    expect(steep.angle).toBeCloseTo(45);
  });

  it('keeps clear of obstacles', () => {
    const { position } = placeAlongCurve(EAST, { ...options, obstacles: [{ x: 100, y: 5 }] });
    expect(Math.abs(position.x - 100)).toBeGreaterThan(15);
  });

  it('scores a long, straight, uncluttered curve best', () => {
    const score = (points: Point[], obstacles: Point[] = []) =>
      placeAlongCurve(points, { ...options, obstacles }).score;
    const short = line({ x: 0, y: 0 }, { x: 12, y: 0 });
    expect(score(EAST)).toBeGreaterThan(score(short));
    expect(score(short)).toBeGreaterThan(score(short, [{ x: 6, y: 0 }]));
  });

  it('aims for the requested share of the curve', () => {
    expect(placeAlongCurve(EAST, { ...options, share: 0.25 }).position.x).toBeLessThan(80);
    expect(placeAlongCurve(EAST, { ...options, share: 0.75 }).position.x).toBeGreaterThan(120);
  });

  it('copes with a curve shorter than the sampling interval', () => {
    const { position } = placeAlongCurve(line({ x: 0, y: 0 }, { x: 1, y: 0 }), options);
    expect(position.x).toBeCloseTo(0.5);
  });
});
