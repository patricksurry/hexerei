import type { Point, WorldRect } from './types.js';

/** Shoelace area of a closed ring: positive when wound like `Hex.hexCorners`. */
export function signedArea(ring: Point[]): number {
  return ring.reduce((sum, p, i) => {
    const q = ring[(i + 1) % ring.length];
    return sum + (p.x * q.y - q.x * p.y) / 2;
  }, 0);
}

/** Bounding box of `points`; all zeros when there are none. */
export function boundsOf(points: Point[]): WorldRect {
  if (points.length === 0) return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const { x, y } of points) {
    bounds.minX = Math.min(bounds.minX, x);
    bounds.minY = Math.min(bounds.minY, y);
    bounds.maxX = Math.max(bounds.maxX, x);
    bounds.maxY = Math.max(bounds.maxY, y);
  }
  return bounds;
}

/** Even-odd test across all rings, so holes and disjoint outlines both work. */
export function pointInRings(p: Point, rings: Point[][]): boolean {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i];
      const b = ring[j];
      if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
        inside = !inside;
      }
    }
  }
  return inside;
}

/** The point of a closed ring nearest to `p`, and its distance. */
export function nearestOnRing(p: Point, ring: Point[]): { point: Point; distance: number } {
  let point = ring[0];
  let distance = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[j];
    const dx = ring[i].x - a.x;
    const dy = ring[i].y - a.y;
    const along = ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1);
    const t = Math.max(0, Math.min(1, along));
    const candidate = { x: a.x + t * dx, y: a.y + t * dy };
    const gap = Math.hypot(p.x - candidate.x, p.y - candidate.y);
    if (gap < distance) {
      point = candidate;
      distance = gap;
    }
  }
  return { point, distance };
}
