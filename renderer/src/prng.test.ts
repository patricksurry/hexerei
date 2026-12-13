import { describe, expect, it } from 'vitest';
import { createRng, hashString } from './prng.js';

describe('hashString', () => {
  it('matches published 32-bit FNV-1a vectors', () => {
    expect(hashString('')).toBe(0x811c9dc5);
    expect(hashString('a')).toBe(0xe40c292c);
    expect(hashString('foobar')).toBe(0xbf9cf968);
  });

  it('distinguishes similar hex IDs', () => {
    const ids = ['1,0,-1', '0,1,-1', '1,-1,0', '-1,1,0', '-1,0,1', '0,-1,1'];
    expect(new Set(ids.map(hashString)).size).toBe(ids.length);
  });
});

describe('createRng', () => {
  const take = (seed: number, n: number) => {
    const rng = createRng(seed);
    return Array.from({ length: n }, rng);
  };

  it('is deterministic for a seed', () => {
    expect(take(42, 20)).toEqual(take(42, 20));
  });

  it('produces different sequences for different seeds', () => {
    expect(take(1, 5)).not.toEqual(take(2, 5));
  });

  it('is uniform over [0, 1)', () => {
    const values = take(7, 10_000);
    expect(Math.min(...values)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...values)).toBeLessThan(1);
    const deciles = new Array(10).fill(0);
    for (const v of values) deciles[Math.floor(v * 10)]++;
    for (const count of deciles) {
      expect(count).toBeGreaterThan(850);
      expect(count).toBeLessThan(1150);
    }
  });
});
