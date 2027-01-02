import { MapModel } from '@hexmap/canvas';
import type { GeometryType } from '@hexmap/core';
import { buildRenderGraph } from '@hexmap/renderer';
import { describe, expect, it } from 'vitest';
import {
  atomAtPoint,
  featureHighlight,
  featuresAt,
  fitView,
  focusView,
  hexAtPoint,
  hexNearest,
  panView,
  parseViewBox,
  pickAt,
  stageToWorld,
  zoomView,
} from './map-geometry';
import { hexPathFor } from './yaml-mutations';

const MAP = `hexmap: "1.0"
layout:
  orientation: flat-down
  all: "0101 - 0501 - 0505 - 0105 fill"
terrain:
  hex:
    clear: {}
    forest: {}
    road: { kind: path }
    city: { kind: point }
  edge:
    river: {}
  vertex:
    ford: {}
features:
  - at: "@all"
    terrain: clear
  - at: "0202 0303"
    terrain: forest
  - at: "0303"
    terrain: city
  - at: "0303/N - 0303/NE"
    terrain: river
`;
const model = MapModel.load(MAP);
const graph = buildRenderGraph(model);
const hex = (label: string) => {
  const found = graph.hexes.find((h) => h.label === label);
  if (!found) throw new Error(label);
  return found;
};

describe('parseViewBox', () => {
  it('reads the world rectangle of a rendered map', () => {
    expect(parseViewBox('<svg xmlns="x" viewBox="-10 -20.5 300 200" width="300">')).toEqual({
      minX: -10,
      minY: -20.5,
      maxX: 290,
      maxY: 179.5,
    });
  });

  it('is undefined without a viewBox', () => {
    expect(parseViewBox('<svg>')).toBeUndefined();
  });
});

describe('view transforms', () => {
  const sheet = { minX: -100, minY: -50, maxX: 300, maxY: 150 };

  it('fit the whole sheet into the stage, centered, with a margin', () => {
    const view = fitView(sheet, { width: 820, height: 1000 }, 10);
    expect(view.scale).toBe(2);
    // 400 × 200 world units at scale 2 is 800 × 400 px, centered in 820 × 1000.
    expect(stageToWorld(view, sheet, { x: 10, y: 300 })).toEqual({ x: -100, y: -50 });
    expect(stageToWorld(view, sheet, { x: 810, y: 700 })).toEqual({ x: 300, y: 150 });
  });

  it('show one corner of the scan, a given width across', () => {
    const stage = { width: 800, height: 600 };
    const at = { x: 50, y: 20 };
    const topLeft = focusView(sheet, stage, { corner: 'top-left', at, width: 200 }, 10);
    expect(topLeft.scale).toBe(4);
    expect(stageToWorld(topLeft, sheet, { x: 10, y: 10 })).toEqual(at);
    const bottomRight = focusView(sheet, stage, { corner: 'bottom-right', at, width: 200 }, 10);
    expect(bottomRight.scale).toBe(4);
    expect(stageToWorld(bottomRight, sheet, { x: 790, y: 590 })).toEqual(at);
    expect(focusView(sheet, stage, { corner: 'top-left', at, width: 1e-6 }).scale).toBe(40);
  });

  it('zoom about the cursor, which stays over the same spot', () => {
    const view = fitView(sheet, { width: 820, height: 1000 }, 10);
    const cursor = { x: 333, y: 444 };
    const before = stageToWorld(view, sheet, cursor);
    const zoomed = zoomView(view, cursor, 1.5);
    expect(zoomed.scale).toBe(3);
    const after = stageToWorld(zoomed, sheet, cursor);
    expect(after.x).toBeCloseTo(before.x, 9);
    expect(after.y).toBeCloseTo(before.y, 9);
  });

  it('limit zooming', () => {
    const view = { scale: 1, x: 0, y: 0 };
    expect(zoomView(view, { x: 0, y: 0 }, 1e6).scale).toBe(40);
    expect(zoomView(view, { x: 0, y: 0 }, 1e-6).scale).toBe(0.02);
  });

  it('pan by screen pixels', () => {
    expect(panView({ scale: 2, x: 5, y: 6 }, 10, -4)).toEqual({ scale: 2, x: 15, y: 2 });
  });
});

describe('hexNearest', () => {
  it('finds the hex closest to a point, which may be off the map', () => {
    const { minX, minY, maxX, maxY } = graph.bounds;
    expect(hexNearest(graph, { x: minX, y: minY })?.label).toBe('0101');
    expect(hexNearest(graph, { x: maxX + 99, y: maxY + 99 })?.label).toBe('0505');
  });
});

describe('hexAtPoint', () => {
  it('finds the hex under a world point', () => {
    const center = hex('0303').center;
    expect(hexAtPoint(graph, { x: center.x + 3, y: center.y - 2 })?.label).toBe('0303');
  });

  it('is undefined off the map', () => {
    expect(hexAtPoint(graph, { x: -1e4, y: -1e4 })).toBeUndefined();
  });
});

const midpoint = (a: { x: number; y: number }, b: { x: number; y: number }) => ({
  x: (a.x + b.x) / 2,
  y: (a.y + b.y) / 2,
});
const toward = (from: { x: number; y: number }, to: { x: number; y: number }, share: number) => ({
  x: from.x + (to.x - from.x) * share,
  y: from.y + (to.y - from.y) * share,
});
const northSide = midpoint(hex('0303').center, hex('0302').center);
const hexPath = hexPathFor(model);
const atomOf = (text: string, geometry: GeometryType) => ({
  id: hexPath.resolve(text).items[0],
  geometry,
});

describe('atomAtPoint', () => {
  it('finds the hex, hexside or vertex nearest a click', () => {
    const center = hex('0303').center;
    expect(atomAtPoint(model, graph, center)).toEqual(atomOf('0303', 'hex'));
    expect(atomAtPoint(model, graph, toward(northSide, center, 0.1))).toEqual(
      atomOf('0303/N', 'edge')
    );
    const corner = hex('0303').corners[0];
    expect(atomAtPoint(model, graph, toward(corner, center, 0.05))?.geometry).toBe('vertex');
  });

  it('finds the nearest atom of a given geometry, however far from it', () => {
    const nearCenter = toward(hex('0303').center, northSide, 0.2);
    expect(atomAtPoint(model, graph, nearCenter, 'edge')).toEqual(atomOf('0303/N', 'edge'));
    expect(atomAtPoint(model, graph, northSide, 'hex')?.geometry).toBe('hex');
    const vertex = atomAtPoint(model, graph, nearCenter, 'vertex');
    expect(vertex?.geometry).toBe('vertex');
    expect(vertex && hexPath.idToAtom(vertex.id, 'vertex')).toMatch(/^030[23]\.[NESW]{1,2}$/);
  });

  it('finds the hexsides along the edge of the map', () => {
    const top = hex('0301');
    const outside = { x: top.center.x, y: top.center.y - graph.hexSize * 0.8 };
    expect(atomAtPoint(model, graph, outside, 'edge')).toEqual(atomOf('0301/N', 'edge'));
  });

  it('is undefined off the map', () => {
    expect(atomAtPoint(model, graph, { x: -1e4, y: -1e4 })).toBeUndefined();
    expect(atomAtPoint(model, graph, { x: -1e4, y: -1e4 }, 'edge')).toBeUndefined();
  });
});

describe('featuresAt', () => {
  it('lists the features at an atom, topmost first, without the @all base', () => {
    expect(featuresAt(model, atomOf('0303', 'hex'))).toEqual([2, 1]);
    expect(featuresAt(model, atomOf('0505', 'hex'))).toEqual([]);
    expect(featuresAt(model, atomOf('0303/N', 'edge'))).toEqual([3]);
    expect(featuresAt(model, atomOf('0303.1', 'vertex'))).toEqual([]);
  });
});

describe('pickAt', () => {
  it('picks the features under a click, and cycles through them on the next click', () => {
    const center = hex('0303').center;
    const first = pickAt(model, graph, center);
    expect(first).toMatchObject({ features: [2, 1], position: 0 });
    expect(pickAt(model, graph, center, first)).toMatchObject({ position: 1 });
    const third = pickAt(model, graph, center, pickAt(model, graph, center, first));
    expect(third).toMatchObject({ position: 0 });
  });

  it('starts over at a different atom', () => {
    const first = pickAt(model, graph, hex('0303').center);
    expect(pickAt(model, graph, hex('0202').center, first)).toMatchObject({
      features: [1],
      position: 0,
    });
  });

  it('falls back to the hex when no feature runs along a clicked hexside', () => {
    const southSide = midpoint(hex('0202').center, hex('0203').center);
    const pick = pickAt(model, graph, toward(southSide, hex('0202').center, 0.1));
    expect(pick).toMatchObject({ atom: atomOf('0202', 'hex'), features: [1] });
  });

  it('picks hexside features', () => {
    expect(pickAt(model, graph, toward(northSide, hex('0303').center, 0.1))).toMatchObject({
      features: [3],
    });
  });

  it('picks nothing on a bare hex or off the map', () => {
    expect(pickAt(model, graph, hex('0505').center)?.features).toEqual([]);
    expect(pickAt(model, graph, { x: -1e4, y: -1e4 })).toBeUndefined();
  });
});

describe('featureHighlight', () => {
  it('outlines the hexes of a hex feature', () => {
    const outline = featureHighlight(graph, model.features[1]);
    expect(outline.hexes).toEqual([hex('0202').corners, hex('0303').corners]);
    expect(outline.edges).toEqual([]);
  });

  it('traces the hexsides of an edge feature', () => {
    const outline = featureHighlight(graph, model.features[3]);
    expect(outline.hexes).toEqual([]);
    expect(outline.edges).toHaveLength(2);
    // Both hexsides belong to 0303.
    for (const [a, b] of outline.edges) {
      for (const p of [a, b]) {
        expect(
          hex('0303').corners.some((c) => Math.hypot(c.x - p.x, c.y - p.y) < 1e-6),
          JSON.stringify(p)
        ).toBe(true);
      }
    }
  });

  it('marks the vertices of a vertex feature', () => {
    const vertices = MapModel.load(`${MAP}  - at: "0303.1"\n    terrain: ford\n`);
    const outline = featureHighlight(buildRenderGraph(vertices), vertices.features[4]);
    expect(outline.vertices).toHaveLength(1);
    const [p] = outline.vertices;
    expect(hex('0303').corners.some((c) => Math.hypot(c.x - p.x, c.y - p.y) < 1e-6)).toBe(true);
  });

  it('is empty without a feature', () => {
    expect(featureHighlight(graph, undefined)).toEqual({ hexes: [], edges: [], vertices: [] });
  });
});
