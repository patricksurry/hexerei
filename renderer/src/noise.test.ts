import { describe, expect, it } from 'vitest';
import { fbm2D, noise2D } from './noise.js';

/** Irregularly spaced sample positions, including negative coordinates. */
const SAMPLES = Array.from({ length: 4000 }, (_, i) => ({
  x: ((i * 0.737) % 91) - 45,
  y: ((i * 1.313) % 77) - 38,
}));

describe.each([
  ['noise2D', noise2D],
  ['fbm2D', (x: number, y: number, seed: number) => fbm2D(x, y, seed)],
])('%s', (_name, noise) => {
  it('is deterministic', () => {
    for (const { x, y } of SAMPLES.slice(0, 50)) {
      expect(noise(x, y, 5)).toBe(noise(x, y, 5));
    }
  });

  it('depends on the seed', () => {
    const differing = SAMPLES.filter(({ x, y }) => noise(x, y, 1) !== noise(x, y, 2));
    expect(differing.length).toBeGreaterThan(SAMPLES.length * 0.99);
  });

  it('stays within [-1, 1], is roughly centered, and uses a useful share of the range', () => {
    const values = SAMPLES.map(({ x, y }) => noise(x, y, 3));
    expect(Math.min(...values)).toBeGreaterThanOrEqual(-1);
    expect(Math.max(...values)).toBeLessThanOrEqual(1);
    expect(Math.min(...values)).toBeLessThan(-0.5);
    expect(Math.max(...values)).toBeGreaterThan(0.5);
    const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
    expect(Math.abs(mean)).toBeLessThan(0.1);
  });

  it('is continuous, including across lattice cell boundaries', () => {
    const step = 1e-4;
    for (const { x, y } of [...SAMPLES.slice(0, 500), { x: 3, y: 4 }, { x: -2, y: 0 }]) {
      const here = noise(x, y, 9);
      expect(Math.abs(noise(x - step, y, 9) - here)).toBeLessThan(0.01);
      expect(Math.abs(noise(x, y - step, 9) - here)).toBeLessThan(0.01);
    }
  });
});

describe('fbm2D', () => {
  it('equals plain noise for a single octave', () => {
    expect(fbm2D(1.3, 2.7, 4, { octaves: 1 })).toBe(noise2D(1.3, 2.7, 4));
  });

  it('adds finer detail with more octaves', () => {
    const roughness = (octaves: number) =>
      SAMPLES.slice(0, 1000).reduce((sum, { x, y }) => {
        const opts = { octaves };
        return sum + Math.abs(fbm2D(x + 0.1, y, 4, opts) - fbm2D(x, y, 4, opts));
      }, 0);
    expect(roughness(4)).toBeGreaterThan(roughness(1));
  });
});
