import { MapModel } from '@hexmap/canvas';
import { Hex } from '@hexmap/core';
import { describe, expect, it } from 'vitest';
import { signedArea } from './polygon.js';
import { buildRenderGraph } from './render-graph.js';
import {
  distance,
  graphOf,
  loadBattleForMoscow,
  loadMap,
  loadRussianCampaign,
  SIZE,
} from './test-fixtures.js';
import type { Point, RenderEdgeChain, RenderGraph, RenderHexPath, RenderRegion } from './types.js';

const HEX_AREA = ((3 * Math.sqrt(3)) / 2) * SIZE ** 2;

function only<T>(items: T[]): T {
  expect(items).toHaveLength(1);
  return items[0];
}

const closePoint = ({ x, y }: Point) => ({
  x: expect.closeTo(x, 6),
  y: expect.closeTo(y, 6),
});

const regionsOf = (graph: RenderGraph, terrain: string): RenderRegion[] =>
  graph.regions.filter((r) => r.terrain === terrain);

/** Asserts that consecutive chain vertices are exactly the endpoints of each edge. */
function expectContiguous(chain: RenderEdgeChain) {
  expect(chain.vertices).toHaveLength(chain.edges.length + 1);
  expect(chain.vertexIds).toHaveLength(chain.vertices.length);
  chain.edges.forEach((edge, i) => {
    expect(distance(edge.a, chain.vertices[i])).toBeCloseTo(0);
    expect(distance(edge.b, chain.vertices[i + 1])).toBeCloseTo(0);
    expect(distance(edge.a, edge.b)).toBeCloseTo(SIZE);
  });
}

describe('buildRenderGraph', () => {
  describe('hex cells and bounds', () => {
    it('emits every hex with world-space geometry and its map label', () => {
      const graph = graphOf([]);
      expect(graph.hexes).toHaveLength(25);
      const cell = graph.hexes.find((h) => h.label === '0203');
      expect(cell?.id).toBe(Hex.hexId(Hex.offsetToCube(2, 3, 'flat-down')));
      expect(cell?.corners).toHaveLength(6);
      for (const corner of cell?.corners ?? []) {
        expect(distance(corner, cell?.center ?? corner)).toBeCloseTo(SIZE);
      }
    });

    it('bounds exactly enclose all corners', () => {
      const { bounds, hexes } = graphOf([]);
      const xs = hexes.flatMap((h) => h.corners.map((c) => c.x));
      const ys = hexes.flatMap((h) => h.corners.map((c) => c.y));
      expect(bounds).toEqual({
        minX: Math.min(...xs),
        maxX: Math.max(...xs),
        minY: Math.min(...ys),
        maxY: Math.max(...ys),
      });
    });

    it('scales linearly with hexSize and has a usable default', () => {
      const model = loadMap([]);
      const small = buildRenderGraph(model, { hexSize: 10 });
      const large = buildRenderGraph(model, { hexSize: 20 });
      expect(large.bounds.maxX).toBeCloseTo(small.bounds.maxX * 2);
      // renderedHexPx defaults to hexSize, and detail is 'tactical' from 38px (design §4.3).
      expect(buildRenderGraph(model).hexSize).toBeGreaterThanOrEqual(38);
    });

    it('separates base terrain, modifiers and elevation', () => {
      const graph = graphOf([
        'at: "0202", terrain: forest, elevation: 3',
        'at: "0202", terrain: fortification',
        'at: "0202 0303", terrain: german_setup',
        'at: "0202", terrain: fortification',
        'at: "0202 - 0204", terrain: road',
      ]);
      const cell = graph.hexes.find((h) => h.label === '0202');
      expect(cell?.baseTerrain).toBe('forest');
      expect(cell?.modifiers).toEqual(['fortification', 'german_setup']);
      expect(cell?.elevation).toBe(3);
      expect(graph.hexes.find((h) => h.label === '0204')?.baseTerrain).toBe('clear');
    });

    it('lets a later base terrain replace an earlier one', () => {
      const graph = graphOf(['at: "0202", terrain: forest', 'at: "0202", terrain: water']);
      expect(graph.hexes.find((h) => h.label === '0202')?.baseTerrain).toBe('water');
      expect(regionsOf(graph, 'forest')).toEqual([]);
    });

    it('handles a map without hexes', () => {
      const graph = buildRenderGraph(
        MapModel.load('hexmap: "1.0"\nlayout: { orientation: flat-down, all: "" }')
      );
      expect(graph.hexes).toEqual([]);
      expect(graph.bounds).toEqual({ minX: 0, minY: 0, maxX: 0, maxY: 0 });
    });
  });

  describe('map information', () => {
    const informed = (metadata: string, layout = '') =>
      buildRenderGraph(
        MapModel.load(`
hexmap: "1.0"
metadata: { ${metadata} }
layout: { orientation: flat-down, all: "0101 0303"${layout} }
terrain:
  hex: { forest: { style: { color: "#9ab878" } }, clear: {} }
  edge: { river: { style: { stroke: "#2c6b96", stroke_width: 3 } } }
`)
      );

    it('takes the title, and a subtitle from whichever credits are known', () => {
      const credited = informed('title: Moscow, designer: Chadwick, publisher: GDW, date: "1986"');
      expect(credited.title).toBe('Moscow');
      expect(credited.subtitle).toBe('Chadwick · GDW · 1986');
      expect(informed('title: Moscow, date: "1986"').subtitle).toBe('1986');
      expect(informed('title: Moscow').subtitle).toBeUndefined();
      expect(informed('id: untitled').title).toBeUndefined();
    });

    it('carries the advisory style of every terrain that has one', () => {
      const { hex, edge, vertex } = informed('').terrainStyles;
      expect(hex).toEqual({ forest: { color: '#9ab878' } });
      expect(edge.river.stroke).toBe('#2c6b96');
      expect(edge.river.stroke_width).toBe(3);
      expect(vertex).toEqual({});
    });

    it('reads the bearing of true north, which is up by default', () => {
      expect(informed('').bearing).toBe(0);
      expect(informed('', ', georeference: { bearing: 30 }').bearing).toBe(30);
    });

    it('outlines each contiguous land mass', () => {
      const { land, hexes } = informed('');
      expect(land).toHaveLength(2);
      expect(land.map(({ outer }) => outer.length)).toEqual([6, 6]);
      expect(land[0].outer).toEqual(expect.arrayContaining(hexes[0].corners.map(closePoint)));
      const around = graphOf([]).land;
      expect(only(around).holes).toEqual([]);
    });
  });

  describe.each(['flat-down', 'pointy-right'] as Hex.Orientation[])('regions (%s)', (o) => {
    it('outlines a single hex with its own corners', () => {
      const graph = graphOf(['at: "0303", terrain: forest'], o);
      const region = only(regionsOf(graph, 'forest'));
      const cell = graph.hexes.find((h) => h.label === '0303');
      expect(region.outer).toHaveLength(6);
      expect(region.holes).toEqual([]);
      for (const corner of cell?.corners ?? []) {
        expect(Math.min(...region.outer.map((p) => distance(p, corner)))).toBeCloseTo(0);
      }
      expect(signedArea(region.outer)).toBeCloseTo(HEX_AREA);
    });

    it('merges adjacent hexes, dropping the shared hexside', () => {
      const region = only(regionsOf(graphOf(['at: "0302 0303", terrain: forest'], o), 'forest'));
      expect(region.hexIds).toHaveLength(2);
      expect(region.outer).toHaveLength(10);
      expect(signedArea(region.outer)).toBeCloseTo(2 * HEX_AREA);
    });

    it('keeps a ring with an interior hole, wound the opposite way', () => {
      // All of the 5x5 except the center and one other isolated hex.
      const graph = graphOf(
        ['at: "0101 - 0501 - 0505 - 0105 fill exclude 0202 0404", terrain: forest'],
        o
      );
      const region = only(regionsOf(graph, 'forest'));
      expect(region.hexIds).toHaveLength(23);
      expect(region.holes).toHaveLength(2);
      for (const hole of region.holes) {
        expect(hole).toHaveLength(6);
        expect(signedArea(hole)).toBeCloseTo(-HEX_AREA);
      }
      expect(signedArea(region.outer)).toBeCloseTo(25 * HEX_AREA);
    });

    it('splits disconnected hexes into separate regions', () => {
      const regions = regionsOf(graphOf(['at: "0101 0505", terrain: forest'], o), 'forest');
      expect(regions).toHaveLength(2);
      expect(new Set(regions.map((r) => r.id)).size).toBe(2);
    });
  });

  describe('region membership', () => {
    it('merges contiguous hexes contributed by different features and collects labels', () => {
      const graph = graphOf([
        'at: "0302", terrain: forest, label: "North Wood"',
        'at: "0303", terrain: forest, label: "South Wood"',
        'at: "0101", terrain: forest, label: "Elsewhere"',
      ]);
      const merged = regionsOf(graph, 'forest').find((r) => r.hexIds.length === 2);
      expect(merged?.labels).toEqual(['North Wood', 'South Wood']);
    });

    it('builds modifier regions alongside the base terrain they overlay', () => {
      const graph = graphOf([
        'at: "0302 0303", terrain: forest',
        'at: "0303 0304", terrain: fortification',
      ]);
      expect(only(regionsOf(graph, 'forest'))).toMatchObject({ modifier: false });
      expect(only(regionsOf(graph, 'fortification'))).toMatchObject({ modifier: true });
      expect(only(regionsOf(graph, 'forest')).hexIds).toHaveLength(2);
    });

    it('does not build regions for paths, settlements or setup badges', () => {
      const graph = graphOf([
        'at: "0201", terrain: city',
        'at: "0202", terrain: german_setup',
        'at: "0301 - 0303", terrain: road',
      ]);
      expect(new Set(graph.regions.map((r) => r.terrain))).toEqual(new Set(['clear']));
    });

    it('ignores feature hexes outside the map', () => {
      const graph = graphOf(['at: "0505 0506 0909", terrain: forest']);
      expect(only(regionsOf(graph, 'forest')).hexIds).toHaveLength(1);
    });

    it('treats undeclared terrain as a base area', () => {
      const graph = graphOf(['at: "0202", terrain: moor']);
      expect(only(regionsOf(graph, 'moor')).modifier).toBe(false);
    });
  });

  describe('edge chains', () => {
    it('orders scattered edges vertex-to-vertex', () => {
      // N, NE, SE, S of one hex, listed out of order.
      const graph = graphOf(['at: "0303/N 0303/S 0303/NE 0303/SE", terrain: river, label: "Dee"']);
      const chain = only(graph.edgeChains);
      expect(chain).toMatchObject({ terrain: 'river', labels: ['Dee'], closed: false });
      expect(chain.startJunction || chain.endJunction).toBe(false);
      expect(chain.edges).toHaveLength(4);
      expectContiguous(chain);
    });

    it('runs in authored order, whichever end is listed first', () => {
      const idsOf = (at: string) =>
        only(graphOf([`at: "${at}", terrain: river`]).edgeChains).edges.map((e) => e.edgeId);
      const forward = idsOf('0303/N 0303/NE 0303/SE');
      expect(idsOf('0303/SE 0303/NE 0303/N')).toEqual([...forward].reverse());
    });

    it('joins touching features of the same terrain but not of different terrains', () => {
      const graph = graphOf([
        'at: "0303/N", terrain: river, label: "Upper"',
        'at: "0303/NE", terrain: river, label: "Lower"',
        'at: "0303/SE", terrain: canal',
      ]);
      const river = only(graph.edgeChains.filter((c) => c.terrain === 'river'));
      expect(river.edges).toHaveLength(2);
      expect(river.labels).toEqual(['Upper', 'Lower']);
      expect(graph.edgeChains.filter((c) => c.terrain === 'canal')).toHaveLength(1);
    });

    it('splits at a confluence and marks the junction ends', () => {
      // The three hexsides meeting at 0303's E corner, two of them extended by an extra edge.
      const graph = graphOf(['at: "0303/NE 0303/SE 0303/N 0403/S 0403/SE", terrain: river']);
      const junctionEnds = graph.edgeChains.flatMap((c) => [
        ...(c.startJunction ? [c.vertexIds[0]] : []),
        ...(c.endJunction ? [c.vertexIds[c.vertexIds.length - 1]] : []),
      ]);
      expect(graph.edgeChains).toHaveLength(3);
      expect(junctionEnds).toHaveLength(3);
      expect(new Set(junctionEnds).size).toBe(1);
      expect(graph.edgeChains.flatMap((c) => c.edges)).toHaveLength(5);
      graph.edgeChains.forEach(expectContiguous);
    });

    it('closes a loop around a hex', () => {
      const graph = graphOf([
        'at: "0303/N 0303/NE 0303/SE 0303/S 0303/SW 0303/NW", terrain: river',
      ]);
      const chain = only(graph.edgeChains);
      expect(chain.closed).toBe(true);
      expect(chain.vertexIds[0]).toBe(chain.vertexIds[6]);
      expectContiguous(chain);
    });

    it('works along the map border and deduplicates repeated edges', () => {
      const graph = graphOf(['at: "0101/N 0101/NW 0101/N", terrain: river']);
      expect(only(graph.edgeChains).edges).toHaveLength(2);
    });

    it('is contiguous on pointy-top maps', () => {
      const graph = graphOf(['at: "0303/NE 0303/E 0303/SE", terrain: river'], 'pointy-right');
      expectContiguous(only(graph.edgeChains));
    });
  });

  describe('hex paths', () => {
    const roadOf = (at: string, o?: Hex.Orientation): RenderHexPath =>
      only(graphOf([`at: "${at}", terrain: road, label: "A1"`], o).hexPaths);

    it.each([
      'flat-down',
      'pointy-right',
    ] as Hex.Orientation[])('records the shared hexside between consecutive hexes (%s)', (o) => {
      const path = roadOf('0101 - 0304', o);
      expect(path).toMatchObject({ terrain: 'road', label: 'A1' });
      expect(path.centers).toHaveLength(path.hexIds.length);
      expect(path.crossings).toHaveLength(path.hexIds.length - 1);
      path.crossings.forEach((crossing, i) => {
        const [from, to] = [path.centers[i], path.centers[i + 1]];
        expect(crossing.midpoint.x).toBeCloseTo((from.x + to.x) / 2);
        expect(crossing.midpoint.y).toBeCloseTo((from.y + to.y) / 2);
        for (const v of [crossing.a, crossing.b]) {
          expect(distance(v, from)).toBeCloseTo(SIZE);
          expect(distance(v, to)).toBeCloseTo(SIZE);
        }
      });
    });

    it('has no exits by default', () => {
      const path = roadOf('0101 - 0103');
      expect(path.startEdge).toBeUndefined();
      expect(path.endEdge).toBeUndefined();
    });

    it('carries border exits with hexside midpoints', () => {
      const path = roadOf('0101/N - 0101 - 0105 - 0105/S');
      const inradius = (Math.sqrt(3) / 2) * SIZE;
      expect(path.startEdge?.midpoint.x).toBeCloseTo(path.centers[0].x);
      expect(path.startEdge?.midpoint.y).toBeCloseTo(path.centers[0].y - inradius);
      expect(path.endEdge?.midpoint.y).toBeCloseTo(path.centers[4].y + inradius);
    });

    it('keeps a single-hex path only when it has an exit', () => {
      expect(roadOf('0101/N - 0101').hexIds).toHaveLength(1);
      expect(graphOf(['at: "0101", terrain: road']).hexPaths).toEqual([]);
    });

    it('emits one path per segment with unique IDs', () => {
      const { hexPaths } = graphOf(['at: "0101 - 0103, 0301 - 0303", terrain: road']);
      expect(hexPaths).toHaveLength(2);
      expect(new Set(hexPaths.map((p) => p.id)).size).toBe(2);
    });

    it('treats edge terrain traced through hexes as a path', () => {
      const graph = graphOf(['at: "0101 - 0103", terrain: river']);
      expect(only(graph.hexPaths).terrain).toBe('river');
      expect(regionsOf(graph, 'river')).toEqual([]);
    });
  });

  describe('point features', () => {
    it('extracts settlements, badges and vertex features', () => {
      const graph = graphOf([
        'at: "0202", terrain: city, label: "Rzhev", tags: "victory rail"',
        'at: "0301 0302", terrain: german_setup, label: "Setup"',
        'at: "0303.1", terrain: bridge',
      ]);
      expect(graph.points.map((p) => [p.kind, p.terrain, p.label])).toEqual([
        ['settlement', 'city', 'Rzhev'],
        ['badge', 'german_setup', 'Setup'],
        ['badge', 'german_setup', undefined], // a label is shown once per feature
        ['vertex', 'bridge', undefined],
      ]);
      const [city, , , bridge] = graph.points;
      expect(city.tags).toEqual(['victory', 'rail']);
      const at = (label: string) => graph.hexes.find((h) => h.label === label);
      expect(city.position).toEqual(at('0202')?.center);
      expect(distance(bridge.position, at('0303')?.corners[1] ?? city.position)).toBeCloseTo(0);
    });

    it('deduplicates repeated placements and skips off-map hexes', () => {
      const graph = graphOf(['at: "0202 0909", terrain: city', 'at: "0202", terrain: city']);
      expect(graph.points).toHaveLength(1);
    });

    it('keeps a label supplied by a later placement of the same feature', () => {
      const graph = graphOf([
        'at: "0202", terrain: city',
        'at: "0202", terrain: city, label: "Tula"',
      ]);
      expect(only(graph.points).label).toBe('Tula');
    });

    it('recognizes settlements that are declared as base terrain', () => {
      const graph = graphOf(['at: "0202", terrain: forest', 'at: "0202", terrain: major_city']);
      expect(only(graph.points).kind).toBe('settlement');
      expect(graph.hexes.find((h) => h.label === '0202')?.baseTerrain).toBe('forest');
    });
  });

  describe('semantic terrain kinds', () => {
    it('draws a point terrain that is not a settlement or badge as a landmark', () => {
      const graph = graphOf(['at: "0202", terrain: oil_field, label: "Ploesti"']);
      expect(only(graph.points)).toMatchObject({
        kind: 'landmark',
        terrain: 'oil_field',
        label: 'Ploesti',
      });
      expect(regionsOf(graph, 'oil_field')).toEqual([]);
      expect(graph.hexes.find((h) => h.label === '0202')?.modifiers).toEqual([]);
    });

    it('tells settlements and badges apart among point terrain by name', () => {
      const graph = graphOf([
        'at: "0202", terrain: minor_town',
        'at: "0303", terrain: supply_setup',
      ]);
      expect(graph.points.map((p) => [p.terrain, p.kind])).toEqual([
        ['minor_town', 'settlement'],
        ['supply_setup', 'badge'],
      ]);
    });

    it('takes an explicit area kind over the settlement naming convention', () => {
      const graph = graphOf(['at: "0202", terrain: lone_city']);
      expect(graph.points).toEqual([]);
      expect(only(regionsOf(graph, 'lone_city')).modifier).toBe(false);
    });

    it('traces terrain of kind path through hexes', () => {
      const graph = graphOf(['at: "0101 - 0103", terrain: trail']);
      expect(only(graph.hexPaths).terrain).toBe('trail');
      expect(regionsOf(graph, 'trail')).toEqual([]);
    });

    it('lets a later non-modifier point replace an earlier one in the same hex', () => {
      const graph = graphOf([
        'at: "0202 0303", terrain: minor_town, label: "Old"',
        'at: "0202", terrain: oil_field',
        'at: "0202", terrain: big_town, label: "New"',
      ]);
      const at = (label: string) => graph.hexes.find((h) => h.label === label)?.id;
      expect(graph.points.map((p) => [p.terrain, p.locationId, p.label])).toEqual([
        ['minor_town', at('0303'), undefined],
        ['oil_field', at('0202'), undefined],
        ['big_town', at('0202'), 'New'],
      ]);
    });
  });

  describe('label-only features', () => {
    it('follows a line of hexes in order', () => {
      const graph = graphOf(['at: "0203 - 0503", label: "GERMANY"']);
      const label = only(graph.mapLabels);
      const centerOf = (l: string) => graph.hexes.find((h) => h.label === l)?.center;
      expect(label.text).toBe('GERMANY');
      expect(label.path).toHaveLength(4);
      expect(label.path?.[0]).toEqual(centerOf('0203'));
      expect(label.path?.[3]).toEqual(centerOf('0503'));
    });

    it('centers on a single hex, or within an area', () => {
      const graph = graphOf([
        'at: "1120 0404", label: "Off and on"',
        'at: "0202 - 0402 - 0404 - 0204 fill", label: "Block"',
      ]);
      const centerOf = (l: string) => graph.hexes.find((h) => h.label === l)?.center;
      const [single, block] = graph.mapLabels;
      expect(single).toMatchObject({ text: 'Off and on', position: centerOf('0404') });
      expect(single.path).toBeUndefined();
      expect(block).toMatchObject({ text: 'Block', position: centerOf('0303') });
      expect(block.path).toBeUndefined();
    });

    it('leaves out labels of terrain features and labels without hexes on the map', () => {
      const graph = graphOf([
        'at: "0202", terrain: forest, label: "Wood"',
        'at: "0909", label: "X"',
      ]);
      expect(graph.mapLabels).toEqual([]);
    });
  });

  describe('inline atom labels', () => {
    const centerOf = (graph: RenderGraph, label: string) =>
      graph.hexes.find((h) => h.label === label)?.center;

    it('names each point after its own atom label', () => {
      const graph = graphOf([
        'at: "0202[Rzhev] 0404[Tula] 0303", terrain: city',
        'at: "0201[Ploesti] 0401[Maikop]", terrain: oil_field',
        'at: "0301[HQ] 0302", terrain: german_setup',
      ]);
      expect(graph.points.map((p) => [p.terrain, p.label])).toEqual([
        ['city', 'Rzhev'],
        ['city', 'Tula'],
        ['city', undefined],
        ['oil_field', 'Ploesti'],
        ['oil_field', 'Maikop'],
        ['german_setup', 'HQ'],
        ['german_setup', undefined],
      ]);
    });

    it('falls back to the feature label on its first location', () => {
      const graph = graphOf(['at: "0202 0404[Tula] 0303", terrain: city, label: "Towns"']);
      expect(graph.points.map((p) => p.label)).toEqual(['Towns', 'Tula', undefined]);
    });

    it('names vertex points after their atom labels', () => {
      const graph = graphOf(['at: "0303.1[Old Bridge] 0202.1", terrain: bridge']);
      expect(graph.points.map((p) => [p.kind, p.label])).toEqual([
        ['vertex', 'Old Bridge'],
        ['vertex', undefined],
      ]);
    });

    it('names a region after a labeled hex inside it, anchored on that hex', () => {
      const graph = graphOf([
        'at: "0202 - 0402 - 0404 - 0204 fill 0402[Pripet Marshes]", terrain: water',
      ]);
      const marsh = only(regionsOf(graph, 'water'));
      expect(marsh.labels).toEqual(['Pripet Marshes']);
      expect(marsh.labelAnchor).toEqual(centerOf(graph, '0402'));
    });

    it('adds atom labels after the feature labels of a region', () => {
      const graph = graphOf([
        'at: "0202 - 0402 - 0404 - 0204 fill 0303[Heart]", terrain: forest, label: "Wood"',
      ]);
      const wood = only(regionsOf(graph, 'forest'));
      expect(wood.labels).toEqual(['Wood', 'Heart']);
      expect(wood.labelAnchor).toEqual(centerOf(graph, '0303'));
    });

    it('keeps each atom label with the part of the region that holds its hex', () => {
      const graph = graphOf([
        'at: "0101[North] 0404 - 0405[South]", terrain: forest',
        'at: "0405", terrain: water',
      ]);
      const [north, south] = regionsOf(graph, 'forest');
      expect(north.labels).toEqual(['North']);
      expect(north.labelAnchor).toEqual(centerOf(graph, '0101'));
      // 0405 became water, so the southern wood is unnamed and keeps its own anchor.
      expect(south.labels).toEqual([]);
      expect(south.labelAnchor).toEqual(centerOf(graph, '0404'));
    });

    it('places each labeled atom of a label-only feature as a map label', () => {
      const graph = graphOf(['at: "0202[Kiev] 0404[Minsk] 0303"']);
      expect(
        graph.mapLabels.map(({ text, hexIds, position, path }) => [text, hexIds, position, path])
      ).toEqual([
        [
          'Kiev',
          [graph.hexes.find((h) => h.label === '0202')?.id],
          centerOf(graph, '0202'),
          undefined,
        ],
        [
          'Minsk',
          [graph.hexes.find((h) => h.label === '0404')?.id],
          centerOf(graph, '0404'),
          undefined,
        ],
      ]);
      expect(new Set(graph.mapLabels.map(({ id }) => id)).size).toBe(2);
    });

    it('keeps the feature label of a label-only feature alongside its atom labels', () => {
      const graph = graphOf(['at: "0203 - 0503[Border]", label: "GERMANY"']);
      expect(graph.mapLabels.map(({ text }) => text)).toEqual(['GERMANY', 'Border']);
      expect(graph.mapLabels[1].position).toEqual(centerOf(graph, '0503'));
    });

    it('places labeled hexsides and vertices of label-only features', () => {
      const graph = graphOf(['at: "0303/N[Gap]"', 'at: "0303.1[Pass]"', 'at: "0909[Nowhere]"']);
      const [gap, pass] = graph.mapLabels;
      expect(graph.mapLabels).toHaveLength(2);
      const hex0303 = graph.hexes.find((h) => h.label === '0303');
      const corners = hex0303?.corners ?? [];
      const nearestCorner = (p: Point) => Math.min(...corners.map((c) => distance(c, p)));
      expect(gap.text).toBe('Gap');
      expect(distance(gap.position, hex0303?.center ?? gap.position)).toBeCloseTo(
        (SIZE * Math.sqrt(3)) / 2
      );
      expect(gap.hexIds).toContain(hex0303?.id);
      expect(pass.text).toBe('Pass');
      expect(nearestCorner(pass.position)).toBeCloseTo(0);
      expect(pass.hexIds).toContain(hex0303?.id);
    });
  });

  describe('region label anchors', () => {
    it('anchors a region label at the hex deepest inside it', () => {
      const graph = graphOf([
        'at: "0202 - 0402 - 0404 - 0204 fill", terrain: water, label: "Lake"',
        'at: "0405 0505", terrain: water',
      ]);
      const lake = only(regionsOf(graph, 'water'));
      expect(lake.labels).toEqual(['Lake']);
      expect(lake.labelAnchor).toEqual(graph.hexes.find((h) => h.label === '0303')?.center);
    });

    it('anchors a thin region on the hex nearest its middle', () => {
      const graph = graphOf(['at: "0201 - 0205", terrain: forest']);
      const wood = only(regionsOf(graph, 'forest'));
      expect(wood.labelAnchor).toEqual(graph.hexes.find((h) => h.label === '0203')?.center);
    });
  });

  describe('Battle for Moscow', () => {
    const graph = buildRenderGraph(loadBattleForMoscow(), { hexSize: SIZE });

    it('extracts the full set of primitives', () => {
      expect(graph.hexes).toHaveLength(140);
      const forestHexes = regionsOf(graph, 'forest').flatMap((r) => r.hexIds);
      expect(forestHexes).toHaveLength(25);
      expect(regionsOf(graph, 'fortification').flatMap((r) => r.labels)).toContain(
        'Mozhaisk Defense Line'
      );
      expect(graph.points.filter((p) => p.kind === 'settlement')).toHaveLength(11);
      expect(graph.points.filter((p) => p.terrain === 'soviet_setup')).toHaveLength(13);
      expect(graph.edgeChains.flatMap((c) => c.labels)).toContain('Moskva');
      graph.edgeChains.forEach(expectContiguous);
    });

    it('names every city', () => {
      const cities = graph.points.filter((p) => p.kind === 'settlement');
      const named = Object.fromEntries(
        cities.map(({ locationId, label }) => [
          graph.hexes.find((h) => h.id === locationId)?.label,
          label,
        ])
      );
      expect(named).toEqual({
        '1804': 'Smolensk',
        '1907': 'Roslavl',
        '2109': 'Bryansk',
        '2201': 'Rzhev',
        '2203': 'Vyazma',
        '2403': 'Mozhaisk',
        '2405': 'Kaluga',
        '2409': 'Orel',
        '2707': 'Tula',
        '3005': 'Ryazan',
        '2703': 'Moscow',
      });
    });

    it('places all 11 railroad exits on the outer border', () => {
      const exits = graph.hexPaths.flatMap((p) => [p.startEdge, p.endEdge]).filter(Boolean);
      expect(exits).toHaveLength(11);
      // A border hexside belongs to exactly one on-map hex.
      for (const exit of exits) {
        const touching = graph.hexes.filter(
          (h) => exit && distance(h.center, exit.midpoint) < SIZE * 0.9
        );
        expect(touching).toHaveLength(1);
      }
    });

    it('is deterministic', () => {
      expect(buildRenderGraph(loadBattleForMoscow(), { hexSize: SIZE })).toEqual(graph);
    });
  });

  describe('The Russian Campaign', () => {
    const graph = buildRenderGraph(loadRussianCampaign(), { hexSize: SIZE });

    it('marks its oil fields as named landmarks rather than areas', () => {
      const oil = graph.points.filter((p) => p.terrain === 'oil_field');
      expect(oil.map((p) => p.kind)).toEqual(['landmark', 'landmark', 'landmark']);
      expect(oil.map((p) => p.label)).toEqual(expect.arrayContaining(['Ploesti']));
      expect(regionsOf(graph, 'oil_field')).toEqual([]);
    });

    it('names its seas, marshes and mountains', () => {
      const named = graph.regions.flatMap((r) => r.labels.map((label) => [label, r.terrain]));
      expect(named).toEqual(
        expect.arrayContaining([
          ['Baltic Sea', 'water'],
          ['Black Sea', 'water'],
          ['Caspian Sea', 'water'],
          ['Pripet Marshes', 'swamp'],
          ['Caucasus', 'mountain'],
        ])
      );
      expect(named).toHaveLength(5);
    });
  });
});

describe('which feature a name belongs to', () => {
  const ownersOf = (graph: RenderGraph, terrain: string, label: string) =>
    graph.labelOwners.get(terrain)?.get(label);

  it('gathers the features of a river named in parts', () => {
    const graph = graphOf([
      'at: "0202/N", terrain: river, label: "Oka", id: upper, tags: "deep wide"',
      'at: "0404/N", terrain: river, label: "Oka", id: lower, tags: "wide slow"',
      'at: "0303/N", terrain: river, label: "Don"',
    ]);
    expect(ownersOf(graph, 'river', 'Oka')).toEqual({
      ids: ['upper', 'lower'],
      tags: ['deep', 'wide', 'slow'],
    });
    expect(ownersOf(graph, 'river', 'Don')).toEqual({ ids: [], tags: [] });
  });

  it('knows the feature that names an area inline', () => {
    const graph = graphOf(['at: "0202 0203[Fen]", terrain: water, id: marsh']);
    expect(ownersOf(graph, 'water', 'Fen')?.ids).toEqual(['marsh']);
  });

  it('gives the hex at which an area is named', () => {
    const graph = graphOf(['at: "0202 - 0402 - 0404 - 0204 fill", terrain: water']);
    const lake = graph.regions.find(({ terrain }) => terrain === 'water');
    const hex = graph.hexes.find(({ id }) => id === lake?.labelHexId);
    expect(hex?.center).toEqual(lake?.labelAnchor);
  });

  it('keeps the ids of every feature that makes up a place', () => {
    const graph = graphOf([
      'at: "0202 0303", terrain: city, id: towns',
      'at: "0202", terrain: city, label: "Tula", id: tula',
    ]);
    expect(graph.points.map(({ ids }) => ids)).toEqual([['towns', 'tula'], ['towns']]);
  });

  it('gives free text its feature, and its hex where it has just one', () => {
    const graph = graphOf([
      'at: "0202", label: "MOSCOW", id: map-title, tags: big',
      'at: "0303.NE[Pass] 0404.E[Ford]"',
      'at: "0101 - 0501", label: "GERMANY"',
    ]);
    const hexLabelOf = (hexId?: string) => graph.hexes.find(({ id }) => id === hexId)?.label;
    expect(
      graph.mapLabels.map(({ text, ids, tags, hexId }) => [text, ids, tags, hexLabelOf(hexId)])
    ).toEqual([
      ['MOSCOW', ['map-title'], ['big'], '0202'],
      ['Pass', [], [], undefined],
      ['Ford', [], [], undefined],
      ['GERMANY', [], [], undefined],
    ]);
  });
});
