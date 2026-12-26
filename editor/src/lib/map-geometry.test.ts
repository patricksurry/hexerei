import { MapModel } from '@hexmap/canvas';
import { buildRenderGraph } from '@hexmap/renderer';
import { describe, expect, it } from 'vitest';
import {
  featureAtHex,
  featureHighlight,
  fitView,
  hexAtPoint,
  panView,
  parseViewBox,
  stageToWorld,
  zoomView,
} from './map-geometry';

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

describe('hexAtPoint', () => {
  it('finds the hex under a world point', () => {
    const center = hex('0303').center;
    expect(hexAtPoint(graph, { x: center.x + 3, y: center.y - 2 })?.label).toBe('0303');
  });

  it('is undefined off the map', () => {
    expect(hexAtPoint(graph, { x: -1e4, y: -1e4 })).toBeUndefined();
  });
});

describe('featureAtHex', () => {
  it('picks the topmost feature that names the hex, before the @all base', () => {
    expect(featureAtHex(model, hex('0303').id)).toBe(2);
    expect(featureAtHex(model, hex('0202').id)).toBe(1);
  });

  it('falls back to the base feature', () => {
    expect(featureAtHex(model, hex('0505').id)).toBe(0);
  });

  it('is undefined for hexes no feature covers', () => {
    expect(featureAtHex(MapModel.load(MAP.split('features:')[0]), hex('0505').id)).toBeUndefined();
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

  it('is empty without a feature', () => {
    expect(featureHighlight(graph, undefined)).toEqual({ hexes: [], edges: [] });
  });
});
