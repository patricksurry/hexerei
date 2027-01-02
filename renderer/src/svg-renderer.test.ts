// @vitest-environment jsdom
import { MapModel } from '@hexmap/canvas';
import { describe, expect, it, vi } from 'vitest';
import { buildRenderGraph } from './render-graph.js';
import { createStylePack, STYLE_PACKS } from './style-packs/index.js';
import { renderSvg, resolveDetailLevel } from './svg-renderer.js';
import { distance, graphOf, loadBattleForMoscow, SIZE } from './test-fixtures.js';
import type {
  DetailLevel,
  OutlineMode,
  Point,
  RenderGraph,
  RenderOptions,
  StylePack,
  TerrainVisualRecipe,
  WorldRect,
} from './types.js';

const moscow = loadBattleForMoscow();
const moscowGraph = buildRenderGraph(moscow);
const R = moscowGraph.hexSize;

/** Parses strictly as XML; jsdom reports malformed markup as a <parsererror>. */
function parse(svg: string): Document {
  const document = new DOMParser().parseFromString(svg, 'image/svg+xml');
  expect(document.querySelector('parsererror')?.textContent).toBeUndefined();
  expect(document.documentElement.tagName).toBe('svg');
  return document;
}

const render = (
  graph: RenderGraph = moscowGraph,
  style: StylePack | string = 'classic',
  options: RenderOptions = {}
) => parse(renderSvg(graph, style, options));

const countIn = (document: Document, selector: string) =>
  document.querySelectorAll(selector).length;
const layer = (document: Document, name: string) => document.querySelector(`[data-layer=${name}]`);
const layerNames = (document: Document) =>
  [...document.querySelectorAll('[data-layer]')].map((g) => g.getAttribute('data-layer'));
const textElementsIn = (document: Document, name: string) => [
  ...(layer(document, name)?.querySelectorAll('text') ?? []),
];

/** Runs `read` with the map on a page, where its stylesheet applies. */
function onPage<T>(map: Document, read: (svg: Element) => T): T {
  const style = document.createElement('style');
  // jsdom ignores a <style> within an SVG.
  style.textContent = map.querySelector('style')?.textContent ?? '';
  const svg = document.importNode(map.documentElement, true);
  document.body.append(style, svg);
  try {
    return read(svg);
  } finally {
    style.remove();
    svg.remove();
  }
}

/** The texts of a layer that the stylesheet does not hide. */
const textsIn = (map: Document, name: string) =>
  onPage(map, (svg) => {
    const isShown = (element: Element | null): boolean =>
      !element || (getComputedStyle(element).display !== 'none' && isShown(element.parentElement));
    return [...svg.querySelectorAll(`[data-layer=${name}] text`)]
      .filter(isShown)
      .map((text) => text.textContent);
  });

const labelNamed = (map: Document, name: string) =>
  textElementsIn(map, 'labels').find((text) => text.textContent === name);
/** The group that CSS styles. */
const styledAs = (map: Document, name: string) => labelNamed(map, name)?.closest('.label');

/** Origin and unit of the coordinates within an anchored group. */
function anchorOf(element: Element | null | undefined) {
  const transform = element?.closest('[transform^=translate]')?.getAttribute('transform') ?? '';
  const numbers = (name: string) =>
    transform
      .match(new RegExp(`${name}\\(([^)]*)\\)`))?.[1]
      .split(' ')
      .map(Number) ?? [];
  const [x = Number.NaN, y = Number.NaN] = numbers('translate');
  const [unit = Number.NaN] = numbers('scale');
  return { origin: { x, y }, unit };
}

/** Where a name stands on the map, by its anchor and the rule for its default position. */
function positionOf(map: Document, name: string): Point {
  const { origin, unit } = anchorOf(labelNamed(map, name));
  const offsetClass = [...(styledAs(map, name)?.classList ?? [])].find((c) => c.startsWith('at_'));
  const rule = map
    .querySelector('style')
    ?.textContent?.split(`.label.${offsetClass}{transform:translate(`)[1];
  const [dx = 0, dy = 0] = rule?.split(')')[0].split(',').map(Number.parseFloat) ?? [];
  return { x: origin.x + dx * unit, y: origin.y + dy * unit };
}

/** A square view of the given radius around a hex. */
function viewAround(label: string, radius: number): WorldRect {
  const center = moscowGraph.hexes.find((hex) => hex.label === label)?.center ?? { x: 0, y: 0 };
  return {
    minX: center.x - radius,
    minY: center.y - radius,
    maxX: center.x + radius,
    maxY: center.y + radius,
  };
}

describe('resolveDetailLevel', () => {
  it('returns an explicit level whatever the size', () => {
    expect(resolveDetailLevel({ detail: 'overview' }, 100)).toBe('overview');
    expect(resolveDetailLevel({ detail: 'tactical', renderedHexPx: 5 }, 5)).toBe('tactical');
  });

  it.each([
    [15.9, 'overview'],
    [16, 'operational'],
    [37.9, 'operational'],
    [38, 'tactical'],
  ])('derives the level from a hex radius of %d px: %s', (px, level) => {
    expect(resolveDetailLevel({ detail: 'auto', renderedHexPx: px }, 100)).toBe(level);
    expect(resolveDetailLevel({ renderedHexPx: px }, 100)).toBe(level);
    expect(resolveDetailLevel({}, px)).toBe(level);
  });
});

describe('renderSvg', () => {
  describe.each(Object.keys(STYLE_PACKS))('Battle for Moscow in %s', (id) => {
    const svg = renderSvg(moscow, id);
    const document = parse(svg);

    it('has finite geometry throughout', () => {
      expect(svg).not.toMatch(/NaN|undefined|Infinity|\[object/);
    });

    it('stacks its layers in cartographic order', () => {
      const names = layerNames(document);
      const expected = ['substrate', 'modifiers', 'terrain', 'scatter', 'edges', 'routes'];
      expected.push('settlements', 'grid', 'coords', 'badges', 'labels', 'furniture');
      expect(names).toEqual(expected);
    });

    it('refers only to definitions it contains, and defines each once', () => {
      const ids = [...document.querySelectorAll('[id]')].map((e) => e.id);
      expect(new Set(ids).size).toBe(ids.length);
      const references = [...svg.matchAll(/url\(#([^)]+)\)/g)].map((match) => match[1]);
      expect(references.length).toBeGreaterThan(0);
      expect(ids).toEqual(expect.arrayContaining(references));
    });

    it('shows the title, credits, coordinates and names from the map', () => {
      const furniture = textsIn(document, 'furniture');
      expect(furniture).toContain('BATTLE FOR MOSCOW');
      expect(furniture).toContain("Frank Chadwick · Game Designers' Workshop · 1986");
      expect(textsIn(document, 'coords')).toHaveLength(140);
      expect(textsIn(document, 'labels')).toEqual(
        expect.arrayContaining(['Moscow', 'Smolensk', 'Oka', 'Moskva', 'Vyazma Defense Line'])
      );
    });

    it('is deterministic by seed', () => {
      expect(renderSvg(loadBattleForMoscow(), id)).toBe(svg);
      expect(renderSvg(moscow, id, { seed: 99 })).toBe(renderSvg(moscow, id, { seed: 99 }));
      expect(renderSvg(moscow, id, { seed: 99 })).not.toBe(svg);
    });

    it('renders a prebuilt graph exactly like its model', () => {
      expect(renderSvg(moscowGraph, id)).toBe(svg);
    });
  });

  it('letters rivers clear of cities and their names', () => {
    const map = render();
    const anchors = new Map(
      textElementsIn(map, 'labels')
        .map(({ textContent }) => textContent ?? '')
        .map((name) => [name, positionOf(map, name)])
    );
    const rivers = ['Oka', 'Dnieper', 'Moskva'];
    for (const river of rivers) {
      const at = anchors.get(river) ?? { x: 0, y: 0 };
      for (const { label, position } of moscowGraph.points) {
        if (!label) continue;
        expect(distance(at, position)).toBeGreaterThan(0.8 * R);
        expect(distance(at, anchors.get(label) ?? at)).toBeGreaterThan(0.8 * R);
      }
    }
  });

  it('moves badges aside where a city occupies the middle of the hex', () => {
    const graph = graphOf(['at: "0202 0404", terrain: german_setup', 'at: "0202", terrain: city']);
    const badges = layer(render(graph, 'classic', { detail: 'tactical' }), 'badges')?.children;
    const centerOf = (badge?: Element) => {
      const path = badge?.querySelector('path');
      const numbers = (path?.getAttribute('d')?.match(/-?[\d.]+/g) ?? []).map(Number);
      const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
      return {
        x: mean(numbers.filter((_, i) => i % 2 === 0)),
        y: mean(numbers.filter((_, i) => i % 2 === 1)),
      };
    };
    const offsets = ['0202', '0404'].map((label, i) => {
      const center = graph.hexes.find((hex) => hex.label === label)?.center ?? { x: 0, y: 0 };
      return distance(centerOf(badges?.[i]), center) / graph.hexSize;
    });
    expect(offsets[0]).toBeGreaterThan(0.45);
    expect(offsets[0]).toBeLessThan(0.7);
    expect(offsets[1]).toBeLessThan(0.01);
  });

  it('draws vertex features such as bridges at their vertex', () => {
    const graph = graphOf(['at: "0303.1", terrain: bridge, label: "Remagen"']);
    const [{ position }] = graph.points;
    const document = render(graph, 'classic', { detail: 'tactical' });
    const coordinates = layer(document, 'settlements')
      ?.querySelector('path')
      ?.getAttribute('d')
      ?.match(/-?[\d.]+/g)
      ?.map(Number);
    const xs = coordinates?.filter((_, i) => i % 2 === 0) ?? [];
    expect((Math.min(...xs) + Math.max(...xs)) / 2).toBeCloseTo(position.x, 1);
    expect(textsIn(document, 'labels')).toEqual(['Remagen']);
  });

  describe('inline atom labels', () => {
    const tactical = (features: string[]) =>
      render(graphOf(features), 'classic', { detail: 'tactical' });
    const centerOf = (graph: RenderGraph, label: string) =>
      graph.hexes.find((hex) => hex.label === label)?.center ?? { x: NaN, y: NaN };

    it('names every city of a single feature individually', () => {
      const document = tactical(['at: "0202[Rzhev] 0404[Tula] 0303", terrain: city']);
      expect(countIn(document, '[data-layer=settlements] > g')).toBe(3);
      expect(textsIn(document, 'labels')).toEqual(['Rzhev', 'Tula']);
    });

    it.each(
      Object.keys(STYLE_PACKS)
    )('draws one labeled feature exactly like one feature per city in %s', (id) => {
      const combined = graphOf(['at: "0202[Rzhev] 0404[St. Tula]", terrain: city']);
      const separate = graphOf([
        'at: "0202", terrain: city, label: "Rzhev"',
        'at: "0404", terrain: city, label: "St. Tula"',
      ]);
      const svg = renderSvg(combined, id, { detail: 'tactical' });
      expect(svg).toContain('St. Tula');
      expect(svg).toBe(renderSvg(separate, id, { detail: 'tactical' }));
    });

    it('letters an area name on the hex labeled inline', () => {
      const graph = graphOf([
        'at: "0202 - 0402 - 0404 - 0204 fill 0402[Pripet Marshes]", terrain: water',
      ]);
      const document = render(graph, 'classic', { detail: 'tactical' });
      expect(textsIn(document, 'labels')).toEqual(['Pripet Marshes']);
      const { x } = positionOf(document, 'Pripet Marshes');
      expect(x).toBeCloseTo(centerOf(graph, '0402').x);
    });

    it('letters each labeled atom of a label-only feature on the map', () => {
      const graph = graphOf(['at: "0202[Kiev] 0404[Minsk] 0303"']);
      const document = render(graph, 'classic', { detail: 'tactical' });
      expect(textsIn(document, 'labels')).toEqual(['Kiev', 'Minsk']);
      expect(positionOf(document, 'Minsk').x).toBeCloseTo(centerOf(graph, '0404').x);
    });
  });

  it('defaults to a built-in style and rejects unknown ones', () => {
    expect(renderSvg(moscowGraph)).toBe(renderSvg(moscowGraph, 'watercolor'));
    expect(() => renderSvg(moscowGraph, 'cubist')).toThrow(/cubist/);
  });

  it('scales a model to the requested hexSize', () => {
    const width = (svg: string) => parse(svg).documentElement.getAttribute('width');
    const small = Number(width(renderSvg(moscow, 'classic', { hexSize: 22 })));
    expect(Number(width(renderSvg(moscow, 'classic')))).toBeCloseTo(2 * small, 0);
  });

  it('renders an empty map', () => {
    const empty = MapModel.load('hexmap: "1.0"\nlayout: { orientation: flat-down, all: "" }');
    for (const id of Object.keys(STYLE_PACKS)) parse(renderSvg(empty, id));
  });

  it('shows text and colors from the map literally, never as markup', () => {
    const hostile = MapModel.load(`
hexmap: "1.0"
metadata: { title: "<script>alert(1)</script> & co" }
layout: { orientation: flat-down, all: "0101" }
terrain: { hex: { lava: { style: { color: '"/><script>' } } } }
features:
  - { at: "0101", terrain: lava }
  - { at: "0101", terrain: city, label: "</text><script>" }
`);
    const document = parse(renderSvg(hostile, 'classic'));
    expect(countIn(document, 'script')).toBe(0);
    expect(textsIn(document, 'labels')).toContain('</text><script>');
  });

  it('turns the compass to the bearing of true north', () => {
    const compass = (bearing: number) =>
      render({ ...moscowGraph, bearing }, 'topographic')
        .querySelector('[data-part=compass]')
        ?.getAttribute('transform');
    expect(compass(0)).toContain('rotate(0)');
    expect(compass(30)).toContain('rotate(30)');
  });

  describe('terrain binding', () => {
    const wooded = graphOf(['at: "0202 0203", terrain: forest', 'at: "0404/N", terrain: canal']);
    const style = createStylePack('classic', {
      terrain: { forest: { fill: '#00aa00' }, water: { fill: '#0000aa' } },
    });
    const fills = (options: RenderOptions) =>
      [...(layer(render(wooded, style, options), 'terrain')?.querySelectorAll('path') ?? [])].map(
        (path) => path.getAttribute('fill')
      );

    it('draws terrain with its own recipe, or the one terrainMap selects', () => {
      expect(fills({})).toContain('#00aa00');
      const mapped = fills({ terrainMap: { forest: 'water' } });
      expect(mapped).toContain('#0000aa');
      expect(mapped).not.toContain('#00aa00');
    });

    it('draws aliased terrain with the recipe of its synonym', () => {
      const red = createStylePack('classic', { terrain: { river: { stroke: '#ff0000' } } });
      expect(layer(render(wooded, red), 'edges')?.innerHTML).toContain('#ff0000');
    });

    it('draws unknown terrain in the colors the map suggests', () => {
      const volcanic = MapModel.load(`
hexmap: "1.0"
layout: { orientation: flat-down, all: "0101 - 0303" }
terrain:
  hex:
    lava: { style: { color: "#ff3300" } }
    tramway: { path: true, style: { stroke: "#00ff99" } }
    hut_setup: { modifier: true, style: { color: "#123456" } }
  edge: { wall: { style: { stroke: "#654321" } } }
  vertex: { beacon: { style: { color: "#abcdef" } } }
features:
  - { at: "0101", terrain: lava }
  - { at: "0101 - 0303", terrain: tramway }
  - { at: "0202", terrain: hut_setup }
  - { at: "0202/N", terrain: wall }
  - { at: "0202.0", terrain: beacon }
`);
      const document = parse(renderSvg(volcanic, 'classic'));
      expect(layer(document, 'terrain')?.innerHTML).toContain('fill="#ff3300"');
      expect(layer(document, 'routes')?.innerHTML).toContain('stroke="#00ff99"');
      expect(layer(document, 'badges')?.innerHTML).toContain('fill="#123456"');
      expect(layer(document, 'edges')?.innerHTML).toContain('stroke="#654321"');
      expect(layer(document, 'settlements')?.innerHTML).toContain('fill="#abcdef"');
    });

    it('draws rivers traced hex by hex beneath the roads, like any other river', () => {
      const traced = graphOf(['at: "0101 - 0404", terrain: river']);
      const document = render(traced);
      expect(layer(document, 'edges')).not.toBeNull();
      expect(layer(document, 'routes')).toBeNull();
    });
  });

  describe('style knobs', () => {
    const gridPath = (mode: StylePack['grid']['mode']) =>
      layer(render(moscowGraph, createStylePack('classic', { grid: { mode } })), 'grid')
        ?.querySelector('path')
        ?.getAttribute('d');

    it('draws each hexside once as a full line, two ticks or not at all', () => {
      const sides = new Set(
        moscowGraph.hexes.flatMap(({ corners }) =>
          corners.map((a, i) => {
            const b = corners[(i + 1) % 6];
            return `${(a.x + b.x).toFixed(1)},${(a.y + b.y).toFixed(1)}`;
          })
        )
      ).size;
      expect(gridPath('full')?.match(/M/g)).toHaveLength(sides);
      expect(gridPath('ticks')?.match(/M/g)).toHaveLength(2 * sides);
      expect(gridPath('none')).toBeUndefined();
    });

    it('draws a dot at every vertex', () => {
      const round = (n: number) => Math.round(n * 100) / 100 + 0;
      const vertices = new Set(
        moscowGraph.hexes.flatMap(({ corners }) =>
          corners.map((c) => `${round(c.x)} ${round(c.y)}`)
        )
      ).size;
      expect(gridPath('dots')?.match(/M/g)).toHaveLength(vertices);
    });

    it('omits coordinates and furniture on request', () => {
      const bare = createStylePack('watercolor', {
        substrate: { vignette: false, paperGrainOpacity: 0 },
        grid: { showCoords: false },
        furniture: { showTitle: false, showCompass: false },
      });
      const document = render(moscowGraph, bare);
      expect(layerNames(document)).not.toContain('coords');
      expect(layerNames(document)).not.toContain('furniture');
      const height = (d: Document) => Number(d.documentElement.getAttribute('height'));
      expect(height(document)).toBeLessThan(height(render(moscowGraph, 'watercolor')));
    });

    it('follows the geometry knobs', () => {
      const pack = (geometry: Partial<StylePack['geometry']>) =>
        render(moscowGraph, createStylePack('classic', { geometry }));
      const changed = (geometry: Partial<StylePack['geometry']>, name: string) =>
        layer(pack(geometry), name)?.innerHTML !== layer(pack({}), name)?.innerHTML;
      expect(changed({ regionNoiseLowAmp: 0 }, 'terrain')).toBe(true);
      expect(changed({ hexPathRelaxation: 0 }, 'routes')).toBe(true);
      expect(changed({ hexPathMeanderAmp: 0 }, 'routes')).toBe(true);
      expect(changed({ riverMeanderAmp: 0 }, 'edges')).toBe(true);
      expect(changed({ riverMeanderAmp: 0 }, 'routes')).toBe(false);
    });
  });

  describe('area styles', () => {
    const terrains = ['forest', 'swamp', 'water', 'hill', 'mountain', 'fortification'];
    const patchwork = graphOf(
      terrains.map(
        (terrain, i) => `at: "0${(i % 3) * 2 + 1}0${i < 3 ? 1 : 4}", terrain: ${terrain}`
      )
    );
    const areaOf = (terrain: string, recipe: TerrainVisualRecipe, detail?: DetailLevel) => {
      const pack = createStylePack('classic', {});
      pack.terrain = { clear: {}, [terrain]: recipe };
      return layer(
        render(graphOf([`at: "0202", terrain: ${terrain}`]), pack, { detail }),
        terrain === 'fortification' ? 'modifiers' : 'terrain'
      );
    };

    it.each(
      Object.keys(STYLE_PACKS)
    )('fills each terrain with its own vector pattern in %s', (id) => {
      const document = render(patchwork, id, { detail: 'tactical' });
      const patterns = [...document.querySelectorAll('defs pattern')];
      const tiles = patterns.map((pattern) => pattern.querySelector('path')?.getAttribute('d'));
      expect(new Set(tiles).size).toBe(terrains.length);
      for (const { id: patternId } of patterns) {
        expect(countIn(document, `[fill="url(#${patternId})"]`)).toBe(1);
      }
    });

    it('draws patterns in their own ink, without outlining the area', () => {
      const area = areaOf('forest', {
        fill: '#00ff00',
        pattern: 'canopy',
        patternStroke: '#ff00ff',
      });
      expect(area?.ownerDocument.querySelector('defs pattern')?.innerHTML).toContain('#ff00ff');
      expect(area?.querySelectorAll('path[stroke]')).toHaveLength(0);
      expect(area?.querySelectorAll('path')).toHaveLength(2);
    });

    it('draws outlines as faintly as the recipe asks', () => {
      const recipe = { fill: '#00ff00', stroke: '#0000ff', opacity: 0.9, strokeOpacity: 0.3 };
      const area = areaOf('forest', recipe);
      expect(area?.querySelector('[stroke="#0000ff"]')?.getAttribute('opacity')).toBe('0.3');
      expect(area?.querySelector('[fill="#00ff00"]')?.getAttribute('opacity')).toBe('0.9');
    });

    it('draws castellated outlines at every level of detail, but scallops only close up', () => {
      const isCurved = (outline: OutlineMode, detail: DetailLevel) =>
        areaOf('fortification', { fill: '#888888', outline }, detail)
          ?.querySelector('path')
          ?.getAttribute('d')
          ?.includes('Q');
      for (const detail of ['overview', 'operational', 'tactical'] as const) {
        expect(isCurved('castellated', detail)).toBe(false);
        expect(isCurved('scalloped', detail)).toBe(detail !== 'tactical');
        expect(isCurved('smooth', detail)).toBe(true);
      }
    });

    it('lets every stroke of a watercolor river bleed', () => {
      const strokes = [
        ...(layer(render(moscowGraph, 'watercolor'), 'edges')?.querySelectorAll('path') ?? []),
      ];
      expect(strokes.length).toBeGreaterThan(2);
      for (const stroke of strokes) expect(stroke.closest('[filter]')).not.toBeNull();
    });
  });

  describe('railroad junctions', () => {
    it.each(['2602', '2801'])('runs every line through %s exactly', (label) => {
      const center = moscowGraph.hexes.find((hex) => hex.label === label)?.center;
      const at = [center?.x, center?.y].map((n) => Number(n?.toFixed(3))).join(' ');
      const d = layer(render(), 'routes')?.querySelector('path')?.getAttribute('d') ?? '';
      // Once where the through line passes, and once where the branch begins or ends.
      expect(d.split(/[MQ]/).filter((piece) => piece.endsWith(at))).toHaveLength(2);
    });

    it('draws track shared by several lines once', () => {
      const line = 'at: "0101 - 0105", terrain: rail';
      const rails = createStylePack('watercolor', {});
      const once = renderSvg(graphOf(['at: "0101 - 0105", terrain: road']), rails);
      const twice = graphOf(['at: "0101 - 0105", terrain: road', line.replace('rail', 'road')]);
      // Shared hexes are pinned; on a straight line that changes nothing but the path data.
      expect(countIn(parse(renderSvg(twice, rails)), '[data-layer=routes] path')).toBe(
        countIn(parse(once), '[data-layer=routes] path')
      );
      const starts = layer(render(twice, rails), 'routes')
        ?.querySelector('path')
        ?.getAttribute('d')
        ?.match(/M/g);
      expect(starts).toHaveLength(1);
    });
  });

  describe('jittered settlements', () => {
    const jittered = (geometry: Partial<StylePack['geometry']> = {}) =>
      createStylePack('classic', { geometry: { pointJitter: 0.14, ...geometry } });
    const centerOf = (label: string) =>
      moscowGraph.points.find((point) => point.label === label)?.position ?? { x: 0, y: 0 };
    const nearestTo = (p: Point, candidates: Point[]) =>
      candidates.reduce((a, b) => (distance(b, p) < distance(a, p) ? b : a));
    /** Where the middle of a city's block is drawn. */
    const drawnAt = (document: Document, label: string) => {
      const blocks = [...(layer(document, 'settlements')?.querySelectorAll('rect') ?? [])];
      const middles = blocks.map((rect) => {
        const read = (name: string) => Number(rect.getAttribute(name));
        return { x: read('x') + read('width') / 2, y: read('y') + read('height') / 2 };
      });
      return nearestTo(centerOf(label), middles);
    };
    /** Distance from a city to the nearest joint of the routes; pinned hexes have one there. */
    const gapToRoutes = (document: Document, label: string) => {
      const joints = [...(layer(document, 'routes')?.querySelectorAll('path') ?? [])]
        .flatMap((path) => path.getAttribute('d')?.match(/[-\d.]+ [-\d.]+(?=[MQ]|$)/g) ?? [])
        .map((pair) => pair.split(' ').map(Number))
        .map(([x, y]) => ({ x, y }));
      const at = drawnAt(document, label);
      return distance(nearestTo(at, joints), at);
    };
    const onRails = ['Roslavl', 'Mozhaisk', 'Kaluga', 'Ryazan', 'Moscow', 'Tula', 'Rzhev', 'Orel'];
    const document = render(moscowGraph, jittered());

    it.each(
      onRails
    )('draws %s off the center of its hex, with the railroad through it', (label) => {
      const offset = distance(drawnAt(document, label), centerOf(label));
      expect(offset).toBeGreaterThan(0.03 * R);
      expect(offset).toBeLessThan(0.15 * R);
      expect(gapToRoutes(document, label)).toBeLessThan(0.02);
    });

    it('draws settlements on the center of their hex without jitter', () => {
      const still = render(moscowGraph, jittered({ pointJitter: 0 }));
      for (const label of onRails) {
        expect(distance(drawnAt(still, label), centerOf(label))).toBeLessThan(0.02);
      }
    });

    it('lets railroads pass beside a town when pinSettlements is off, except at junctions', () => {
      const loose = render(moscowGraph, jittered({ pinSettlements: false }));
      expect(gapToRoutes(loose, 'Mozhaisk')).toBeGreaterThan(0.1 * R);
      expect(gapToRoutes(loose, 'Moscow')).toBeLessThan(0.02);
    });

    it('leaves rivers traced hex by hex to find their own way past towns', () => {
      const river = 'at: "0101 - 0103 - 0303", terrain: river';
      const edges = (...features: string[]) =>
        layer(render(graphOf(features), jittered()), 'edges')?.innerHTML;
      expect(edges(river, 'at: "0103", terrain: city')).toBe(edges(river));
    });

    it('moves settlements in every built-in pack, most in the most hand-drawn', () => {
      const { watercolor, topographic, classic } = STYLE_PACKS;
      const jitters = [watercolor, topographic, classic].map((pack) => pack.geometry.pointJitter);
      expect(jitters).toEqual([0.14, 0.1, 0.06]);
    });
  });

  describe('bitmap textures', () => {
    const texture = { href: 'data:image/png;base64,AAAA', scale: 80, opacity: 0.6 };
    const textured = createStylePack('classic', { terrain: { forest: { texture } } });

    it('defines a tiled image and lays it over the organic outline', () => {
      const document = render(moscowGraph, textured);
      const image = document.querySelector('defs pattern image');
      expect(image?.getAttribute('href')).toBe(texture.href);
      expect(image?.getAttribute('width')).toBe('80');
      const pattern = image?.parentElement;
      expect(pattern?.getAttribute('width')).toBe('80');
      const overlay = document.querySelector(`[data-layer=terrain] [fill="url(#${pattern?.id})"]`);
      expect(overlay?.getAttribute('opacity')).toBe('0.6');
      // The overlay has the very outline of the wash beneath it, so nothing spills over.
      const wash = document.querySelector('[data-layer=terrain] [fill="#9ab878"]');
      expect(overlay?.getAttribute('d')).toBe(wash?.getAttribute('d'));
    });

    it('needs no images by default', () => {
      for (const id of Object.keys(STYLE_PACKS)) {
        expect(countIn(render(moscowGraph, id), 'image')).toBe(0);
      }
    });
  });

  describe('viewRect', () => {
    const viewRect = viewAround('2005', 3 * R);
    const full = render();
    const culled = render(moscowGraph, 'classic', { viewRect });

    it('becomes the viewBox', () => {
      const viewBox = culled.documentElement.getAttribute('viewBox')?.split(' ').map(Number);
      expect(viewBox?.[0]).toBeCloseTo(viewRect.minX, 1);
      expect(viewBox?.[1]).toBeCloseTo(viewRect.minY, 1);
      expect(viewBox?.slice(2).map(Math.round)).toEqual([6 * R, 6 * R]);
    });

    it('drops most off-screen elements', () => {
      expect(countIn(culled, '*')).toBeLessThan(countIn(full, '*') / 2);
      for (const name of ['coords', 'scatter', 'routes', 'edges', 'badges', 'labels']) {
        const size = (d: Document) => layer(d, name)?.innerHTML.length ?? 0;
        expect(size(culled)).toBeLessThan(size(full));
      }
      expect(textsIn(culled, 'labels')).toContain('Vyazma');
      expect(textsIn(culled, 'labels')).not.toContain('Moscow');
    });

    it('keeps what lies within the bleed margin, and no more', () => {
      const { x, y } = moscowGraph.hexes.find((hex) => hex.label === '2005')?.center ?? {
        x: 0,
        y: 0,
      };
      const coordsWithEdgeAt = (distance: number) =>
        textsIn(
          render(moscowGraph, 'classic', {
            viewRect: { minX: x + distance, minY: y - 10, maxX: x + distance + 50, maxY: y + 10 },
          }),
          'coords'
        );
      expect(coordsWithEdgeAt(1.4 * R)).toContain('2005');
      expect(coordsWithEdgeAt(1.6 * R)).not.toContain('2005');
    });

    it('never changes what it keeps, so panning is seamless', () => {
      const markup = (document: Document, name: string) =>
        [...(layer(document, name)?.children ?? [])].map((child) => child.outerHTML);
      for (const id of Object.keys(STYLE_PACKS)) {
        const whole = render(moscowGraph, id);
        const part = render(moscowGraph, id, { viewRect });
        for (const name of ['scatter', 'coords', 'settlements', 'badges', 'labels']) {
          expect(markup(whole, name)).toEqual(expect.arrayContaining(markup(part, name)));
        }
      }
    });

    it('draws nothing but paper far from the map', () => {
      const nowhere = { minX: 9e4, minY: 9e4, maxX: 9.1e4, maxY: 9.1e4 };
      const names = layerNames(render(moscowGraph, 'watercolor', { viewRect: nowhere }));
      expect(names).toEqual(['substrate']);
    });
  });

  describe('level of detail', () => {
    const at = (detail: RenderOptions['detail'], id = 'watercolor') =>
      render(moscowGraph, id, { detail });
    const trees = (document: Document) => layer(document, 'scatter')?.childElementCount ?? 0;

    it('reduces an overview to washes, lines and the most important cities', () => {
      for (const id of Object.keys(STYLE_PACKS)) {
        const overview = at('overview', id);
        expect(layerNames(overview)).toEqual(
          expect.arrayContaining(['terrain', 'edges', 'routes', 'settlements', 'labels'])
        );
        for (const omitted of ['coords', 'scatter', 'badges']) {
          expect(layerNames(overview)).not.toContain(omitted);
        }
        expect(countIn(overview, '[data-part=sleepers]')).toBe(0);
        // Moscow is a major city, Tula a victory city.
        const freeText = ['Battle for', 'FIRE & MOVEMENT', 'MOSCOW'];
        expect(textsIn(overview, 'labels').sort()).toEqual([...freeText, 'Moscow', 'Tula']);
      }
    });

    it('thins the scatter at operational detail, and names every city', () => {
      const operational = at('operational');
      const share = trees(operational) / trees(at('tactical'));
      expect(share).toBeGreaterThan(0.5);
      expect(share).toBeLessThan(0.7);
      expect(textsIn(operational, 'coords')).toHaveLength(140);
      const labels = textsIn(operational, 'labels');
      expect(labels).toEqual(expect.arrayContaining(['Moscow', 'Tula', 'Orel', 'Ryazan', 'Oka']));
      expect(labels).not.toContain('Vyazma Defense Line');
    });

    it('adds sleepers, bank ripples, scalloped woodlines and badges at tactical detail', () => {
      const tactical = at('tactical');
      const operational = at('operational');
      expect(countIn(tactical, '[data-part=sleepers]')).toBe(1);
      expect(countIn(operational, '[data-part=sleepers]')).toBe(0);
      expect(layer(tactical, 'badges')?.childElementCount).toBe(35);
      expect(layer(operational, 'badges')).toBeNull();
      const riverStrokes = (d: Document) => countIn(d, '[data-layer=edges] path');
      expect(riverStrokes(at('tactical', 'topographic'))).toBe(
        riverStrokes(at('operational', 'topographic')) + 4
      );
      const woodline = (d: Document) =>
        layer(d, 'terrain')?.querySelector('path')?.getAttribute('d') ?? '';
      // Scalloped outlines are drawn point by point, smooth ones as curves.
      expect(woodline(tactical)).not.toContain('Q');
      expect(woodline(operational)).toContain('Q');
    });

    it("derives 'auto' from the size on screen", () => {
      const auto = (renderedHexPx?: number) =>
        renderSvg(moscowGraph, 'classic', { detail: 'auto', renderedHexPx });
      const fixed = (detail: RenderOptions['detail']) =>
        renderSvg(moscowGraph, 'classic', { detail });
      expect(auto(8)).toBe(fixed('overview'));
      expect(auto(24)).toBe(fixed('operational'));
      expect(auto(60)).toBe(fixed('tactical'));
      expect(auto()).toBe(fixed('tactical'));
    });

    describe('per-layer breakpoints', () => {
      const withBreakpoints = (minHexPx: StylePack['minHexPx'], id = 'classic') =>
        createStylePack(id, { minHexPx });
      const auto = (style: StylePack, renderedHexPx: number) =>
        render(moscowGraph, style, { detail: 'auto', renderedHexPx });

      it('shows each layer from its own hex size on screen', () => {
        const style = withBreakpoints({ coords: 8 });
        expect(layerNames(auto(style, 10))).toContain('coords');
        expect(layerNames(auto(style, 7.9))).not.toContain('coords');
        // The other layers keep their usual breakpoints.
        expect(layerNames(auto(style, 10))).not.toContain('scatter');
      });

      it('lets badges and sleepers appear before tactical detail', () => {
        const style = withBreakpoints({ badges: 20, sleepers: 20 }, 'watercolor');
        expect(layer(auto(style, 24), 'badges')?.childElementCount).toBe(35);
        expect(countIn(auto(style, 24), '[data-part=sleepers]')).toBe(1);
        expect(layer(auto(STYLE_PACKS.watercolor, 24), 'badges')).toBeNull();
        expect(countIn(auto(STYLE_PACKS.watercolor, 24), '[data-part=sleepers]')).toBe(0);
        expect(countIn(auto(style, 19), '[data-part=sleepers]')).toBe(0);
      });

      it('holds back scatter until its breakpoint', () => {
        const style = withBreakpoints({ scatter: 60 }, 'watercolor');
        expect(layerNames(auto(style, 40))).not.toContain('scatter');
        expect(layerNames(auto(style, 60))).toContain('scatter');
      });

      it('scatters thinly below tactical detail and fully from it', () => {
        const style = withBreakpoints({ scatter: 8 }, 'watercolor');
        const trees = (px: number) => layer(auto(style, px), 'scatter')?.childElementCount ?? 0;
        expect(trees(10)).toBe(trees(24));
        expect(trees(10)).toBeLessThan(trees(40));
      });

      it('leaves explicit levels of detail as they are', () => {
        const style = withBreakpoints({ coords: 1000, badges: 1, sleepers: 1, scatter: 1 });
        const fixed = (detail: RenderOptions['detail'], pack: StylePack) =>
          renderSvg(moscowGraph, pack, { detail, renderedHexPx: 10 });
        for (const detail of ['overview', 'operational', 'tactical'] as const) {
          expect(fixed(detail, style)).toBe(fixed(detail, STYLE_PACKS.classic));
        }
      });
    });
  });

  describe('landmarks', () => {
    const at = (detail: DetailLevel, features: string[], id = 'classic') =>
      render(graphOf(features), id, { detail });
    /** Mean of the coordinates of the paths in an element. */
    const centerOfPaths = (element: Element | null | undefined): Point => {
      const numbers = [...(element?.querySelectorAll('path') ?? [])].flatMap(
        (path) =>
          path
            .getAttribute('d')
            ?.match(/-?[\d.]+/g)
            ?.map(Number) ?? []
      );
      const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
      return {
        x: mean(numbers.filter((_, i) => i % 2 === 0)),
        y: mean(numbers.filter((_, i) => i % 2 === 1)),
      };
    };

    it.each(Object.keys(STYLE_PACKS))('draws an oil field as a named derrick in %s', (id) => {
      const document = at('operational', ['at: "0202", terrain: oil_field, label: "Ploesti"'], id);
      expect(countIn(document, '[data-layer=settlements] [data-part=derrick]')).toBe(1);
      expect(textsIn(document, 'labels')).toEqual(['Ploesti']);
      expect(layer(document, 'terrain')).toBeNull();
      expect(layer(document, 'modifiers')).toBeNull();
    });

    it('keeps the derrick upright on its hex', () => {
      const graph = graphOf(['at: "0202", terrain: oil_field']);
      const center = graph.hexes.find((hex) => hex.label === '0202')?.center;
      const derrick = render(graph).querySelector('[data-part=derrick]');
      expect(distance(centerOfPaths(derrick), center ?? { x: 0, y: 0 })).toBeLessThan(0.1 * SIZE);
    });

    it('sets a landmark beside a settlement in the same hex', () => {
      const graph = graphOf([
        'at: "0202", terrain: city, label: "Grozny"',
        'at: "0202", terrain: oil_field',
      ]);
      const center = graph.hexes.find((hex) => hex.label === '0202')?.center;
      const derrick = render(graph).querySelector('[data-part=derrick]');
      expect(distance(centerOfPaths(derrick), center ?? { x: 0, y: 0 })).toBeGreaterThan(
        0.3 * SIZE
      );
    });

    it('names a landmark at overview only when it is an objective', () => {
      const plain = at('overview', ['at: "0202", terrain: oil_field, label: "Ploesti"']);
      expect(textsIn(plain, 'labels')).toEqual([]);
      const objective = at('overview', [
        'at: "0202", terrain: oil_field, label: "Ploesti", tags: victory',
      ]);
      expect(textsIn(objective, 'labels')).toEqual(['Ploesti']);
    });
  });

  describe('region labels', () => {
    const lake = 'at: "0202 - 0402 - 0404 - 0204 fill", terrain: water, label: "Lake"';
    it('letters a named lake in italic water blue at its deepest hex', () => {
      const graph = graphOf([lake]);
      const document = render(graph, 'classic', { detail: 'operational' });
      const label = styledAs(document, 'Lake');
      const anchor = graph.regions.find((r) => r.terrain === 'water')?.labelAnchor;
      expect(label?.getAttribute('fill')).toBe(STYLE_PACKS.classic.typography.waterLabelColor);
      expect(label?.getAttribute('font-style')).toBe('italic');
      const { x, y } = positionOf(document, 'Lake');
      expect(x).toBeCloseTo(anchor?.x ?? Number.NaN, 1);
      expect(y).toBeGreaterThan((anchor?.y ?? 0) - SIZE * 0.3);
      expect(y).toBeLessThan((anchor?.y ?? 0) + SIZE * 0.3);
    });

    it('letters named marshes, mountains and forests in the ink of the map', () => {
      const graph = graphOf([
        'at: "0101", terrain: swamp, label: "Fen"',
        'at: "0303", terrain: mountain, label: "Alps"',
        'at: "0505", terrain: forest, label: "Wood"',
      ]);
      const document = render(graph, 'classic', { detail: 'operational' });
      for (const name of ['Fen', 'Alps', 'Wood']) {
        const label = styledAs(document, name);
        expect(label?.getAttribute('fill')).toBe(STYLE_PACKS.classic.typography.labelColor);
        expect(label?.getAttribute('font-style')).toBe('italic');
      }
    });

    it('keeps only the names of large regions at overview detail', () => {
      const graph = graphOf([
        'at: "0101 - 0501 - 0505 - 0105 fill", terrain: water, label: "Sea"',
        'at: "0303", terrain: forest, label: "Copse"',
      ]);
      expect(textsIn(render(graph, 'classic', { detail: 'overview' }), 'labels')).toEqual(['Sea']);
      expect(textsIn(render(graph, 'classic', { detail: 'operational' }), 'labels')).toEqual(
        expect.arrayContaining(['Sea', 'Copse'])
      );
    });
  });

  describe('label-only features', () => {
    const textPathOf = (document: Document, text: string) =>
      [...document.querySelectorAll('[data-layer=labels] textPath')].find(
        (t) => t.textContent === text
      );
    const curveOf = (document: Document, textPath: Element | undefined) =>
      document.getElementById(textPath?.getAttribute('href')?.slice(1) ?? '');

    it('letters a line of hexes along a curve, left to right', () => {
      for (const at of ['0103 - 0503', '0503 - 0103']) {
        const graph = graphOf([`at: "${at}", label: "GERMANY"`]);
        const document = render(graph, 'classic', { detail: 'overview' });
        const textPath = textPathOf(document, 'GERMANY');
        expect(textPath?.getAttribute('startOffset')).toBe('50%');
        const d = curveOf(document, textPath)?.getAttribute('d') ?? '';
        const [startX] = d.match(/-?[\d.]+/g)?.map(Number) ?? [];
        const xs = graph.mapLabels[0].path?.map((p) => p.x) ?? [];
        const { origin, unit } = anchorOf(textPath);
        expect(origin.x + startX * unit).toBeCloseTo(Math.min(...xs), 1);
      }
    });

    it('centers the text of a single hex or area on it', () => {
      const graph = graphOf(['at: "0404", label: "Pripet Marshes"']);
      const center = graph.hexes.find((hex) => hex.label === '0404')?.center;
      const document = render(graph, 'classic', { detail: 'overview' });
      expect(textsIn(document, 'labels')).toEqual(['Pripet Marshes']);
      const { x } = positionOf(document, 'Pripet Marshes');
      expect(x).toBeCloseTo(center?.x ?? Number.NaN, 1);
    });

    it('leaves out labels outside the view', () => {
      const graph = graphOf(['at: "0505", label: "Far"']);
      const corner = graph.hexes.find((hex) => hex.label === '0101')?.center ?? { x: 0, y: 0 };
      const viewRect = {
        minX: corner.x - 1,
        minY: corner.y - 1,
        maxX: corner.x + 1,
        maxY: corner.y + 1,
      };
      expect(textsIn(render(graph, 'classic', { viewRect }), 'labels')).toEqual([]);
    });
  });

  describe('what CSS can reach', () => {
    const graph = graphOf([
      'at: "0202", terrain: city, label: "Tula", id: tula, tags: "victory rail"',
      'at: "0404", terrain: big_town, label: "Orel"',
      'at: "0303", terrain: german_setup, id: start',
      'at: "0101/N 0101/NE", terrain: river, label: "Oka", id: oka, tags: wide',
      'at: "0101 - 0501 - 0503 - 0103 fill", terrain: water, label: "Lake", id: lake',
      'at: "0505[Gap]", terrain: fortification',
      'at: "0105", label: "MAP", id: map-title',
      'at: "0105 - 0505", label: "GERMANY"',
      'at: "0303.NE", terrain: bridge, label: "Remagen"',
    ]);
    const map = render(graph, 'classic', { detail: 'tactical' });
    const classesOf = (element: Element | null | undefined) =>
      [...(element?.classList ?? [])].filter((name) => !name.startsWith('at_')).sort();

    it.each([
      ['Tula', 'hex-0202 id-tula label rank-1 tag-rail tag-victory terrain-city'],
      ['Orel', 'hex-0404 label rank-2 terrain-big_town'],
      ['Oka', 'id-oka label rank-2 tag-wide terrain-river'],
      ['Gap', 'hex-0505 label rank-3 terrain-fortification'],
      ['MAP', 'hex-0105 id-map-title label rank-1 terrain-none'],
      ['GERMANY', 'curved label rank-1 terrain-none'],
      ['Remagen', 'label rank-2 terrain-bridge'],
    ])('classes the name %s', (name, classes) => {
      expect(classesOf(styledAs(map, name)).join(' ')).toBe(classes);
    });

    it('ranks a landscape by its size', () => {
      expect(classesOf(styledAs(map, 'Lake'))).toContain('rank-1');
      const pond = render(graphOf(['at: "0202", terrain: water, label: "Pond"']));
      expect(classesOf(styledAs(pond, 'Pond'))).toContain('rank-2');
    });

    it('classes symbols and badges', () => {
      const symbols = [...map.querySelectorAll('.symbol')].map((s) => classesOf(s).join(' '));
      expect(symbols).toEqual([
        'hex-0202 id-tula symbol tag-rail tag-victory terrain-city',
        'hex-0404 symbol terrain-big_town',
        'symbol terrain-bridge',
        'hex-0303 id-start symbol terrain-german_setup',
      ]);
    });

    it('leaves the transform, and the text, to CSS', () => {
      expect(countIn(map, '.label[transform], .symbol[transform]')).toBe(0);
      for (const text of textElementsIn(map, 'labels')) {
        expect(text.getAttributeNames()).toEqual([]);
      }
    });

    it('measures in hundredths of a hex, whichever way the hexes point', () => {
      for (const orientation of ['flat-down', 'pointy-right'] as const) {
        const features = ['at: "0202", terrain: city, label: "Tula"'];
        const { unit } = anchorOf(labelNamed(render(graphOf(features, orientation)), 'Tula'));
        expect(unit).toBeCloseTo((Math.sqrt(3) * SIZE) / 100, 5);
      }
    });

    it('keeps the size of names to what the pack says', () => {
      const size = Number(styledAs(map, 'Orel')?.getAttribute('font-size'));
      const { unit } = anchorOf(labelNamed(map, 'Orel'));
      expect(size * unit).toBeCloseTo(0.26 * SIZE, 2);
    });

    it.each(['overview', 'operational', 'tactical'] as const)('marks the map as %s', (detail) => {
      const classes = render(graph, 'classic', { detail }).documentElement.classList;
      expect([...classes]).toEqual([`zoom-${detail}`]);
    });

    it('enlarges curved names on an overview without their curve', () => {
      const overview = render(graph, 'classic', { detail: 'overview' });
      const sizeIn = (document: Document) =>
        Number(styledAs(document, 'GERMANY')?.getAttribute('font-size'));
      expect(sizeIn(overview)).toBeCloseTo(2 * sizeIn(map), 1);
      const css = overview.querySelector('style')?.textContent;
      expect(css).toContain('.zoom-overview .label{scale:2}');
      expect(css).toContain('.zoom-overview .label.curved{scale:none}');
    });
  });

  describe('CSS of the pack and the map', () => {
    const graph = graphOf(['at: "0202", terrain: city, label: "Tula"']);
    const pack = createStylePack('classic', { css: '.label { fill: navy }' });
    const cssOf = (document: Document) => document.querySelector('style')?.textContent ?? '';

    it('follows the defaults: first the pack, then the map', () => {
      const css = cssOf(render(graph, pack, { css: '.label { fill: red }' }));
      const order = ['.label.at_', 'fill: navy', 'fill: red'].map((text) => css.indexOf(text));
      expect(order[0]).toBeGreaterThanOrEqual(0);
      expect(order).toEqual([...order].sort((a, b) => a - b));
    });

    it('can hide names, or show those that the zoom hides', () => {
      const shown = (css: string, detail: DetailLevel) =>
        textsIn(render(graph, 'classic', { css, detail }), 'labels');
      expect(shown('.label.hex-0202 { display: none }', 'tactical')).toEqual([]);
      expect(shown('', 'overview')).toEqual([]);
      expect(shown('.zoom-overview .label.hex-0202 { display: inline }', 'overview')).toEqual([
        'Tula',
      ]);
    });

    it('leaves out CSS that could load something, and keeps the rest', () => {
      const css = '.label { fill: url(//example.com/x) }';
      const document = render(graph, pack, { css, detail: 'operational' });
      expect(cssOf(document)).not.toContain('example.com');
      expect(cssOf(document)).toContain('fill: navy');
      expect(textsIn(document, 'labels')).toEqual(['Tula']);
    });

    it('stays text, whatever is in it', () => {
      const css = '</style><script>alert(1)</script> g > .label { fill: red } /* & */';
      const svg = renderSvg(graph, 'classic', { css });
      expect(cssOf(parse(svg))).toContain(css);
      // The editor's page parses it as HTML.
      const host = document.createElement('div');
      host.innerHTML = svg;
      expect(host.querySelector('script')).toBeNull();
      expect(host.querySelector('style')?.textContent).toContain(css);
    });
  });

  describe('a margin around the map', () => {
    const boxOf = (document: Document) =>
      document.documentElement.getAttribute('viewBox')?.split(' ').map(Number) ?? [];
    const titleX = (document: Document) =>
      Number(layer(document, 'furniture')?.querySelector('text')?.getAttribute('x'));

    it('makes the sheet larger by hundredths of a hex: top, right, bottom, left', () => {
      const plain = render(moscowGraph, 'watercolor');
      const wide = render(moscowGraph, 'watercolor', { margin: [100, 200, 300, 400] });
      const hex = Math.sqrt(3) * R;
      const [x, y, width, height] = boxOf(plain);
      const box = boxOf(wide);
      expect(box[0]).toBeCloseTo(x - 4 * hex, 1);
      expect(box[1]).toBeCloseTo(y - hex, 1);
      expect(box[2]).toBeCloseTo(width + 6 * hex, 1);
      expect(box[3]).toBeCloseTo(height + 4 * hex, 1);
      expect(titleX(wide)).toBe(titleX(plain));
    });
  });

  describe('river mouths', () => {
    const ends = (graph: RenderGraph, style: StylePack | string = 'classic') => {
      const d = layer(render(graph, style), 'edges')?.querySelector('path')?.getAttribute('d');
      const numbers = d?.match(/-?[\d.]+/g)?.map(Number) ?? [];
      return {
        start: { x: numbers[0], y: numbers[1] },
        end: { x: numbers[numbers.length - 2], y: numbers[numbers.length - 1] },
      };
    };
    const shore = (graph: RenderGraph, land: string, water: string): Point => {
      const centerOf = (l: string) => graph.hexes.find((hex) => hex.label === l)?.center;
      const [a, b] = [centerOf(land), centerOf(water)];
      return { x: ((a?.x ?? 0) + (b?.x ?? 0)) / 2, y: ((a?.y ?? 0) + (b?.y ?? 0)) / 2 };
    };

    it('runs a river on to the shore of the water it ends beside', () => {
      const graph = graphOf(['at: "0305", terrain: water', 'at: "0302 - 0304", terrain: river']);
      expect(distance(ends(graph).end, shore(graph, '0304', '0305'))).toBeLessThan(0.02 * SIZE);
    });

    it('runs a river from the shore of the water it starts beside', () => {
      const graph = graphOf(['at: "0305", terrain: water', 'at: "0304 - 0302", terrain: river']);
      expect(distance(ends(graph).start, shore(graph, '0304', '0305'))).toBeLessThan(0.02 * SIZE);
    });

    it('heads for the shore straight ahead when several are near', () => {
      const graph = graphOf([
        'at: "0305 0404 0405 0204 0205", terrain: water',
        'at: "0302 - 0304", terrain: river',
      ]);
      expect(distance(ends(graph).end, shore(graph, '0304', '0305'))).toBeLessThan(0.02 * SIZE);
    });

    it('leaves alone rivers with an explicit exit, rivers in the water, and other styles', () => {
      const away = (graph: RenderGraph, style?: StylePack) =>
        distance(ends(graph, style).end, shore(graph, '0304', '0305'));
      const exit = graphOf([
        'at: "0305", terrain: water',
        'at: "0302 - 0304 - 0304/SW", terrain: river',
      ]);
      expect(away(exit)).toBeGreaterThan(0.3 * SIZE);
      const wet = graphOf(['at: "0304 0305", terrain: water', 'at: "0302 - 0304", terrain: river']);
      expect(away(wet)).toBeGreaterThan(0.3 * SIZE);
      const plain = graphOf(['at: "0305", terrain: water', 'at: "0302 - 0304", terrain: river']);
      const unconnected = createStylePack('classic', { terrain: { river: { connectsTo: [] } } });
      expect(away(plain, unconnected)).toBeGreaterThan(0.3 * SIZE);
    });
  });

  describe('plugins', () => {
    it('adds the definitions and layers of each plugin, in order', () => {
      const renderDefs = vi.fn(() => '<linearGradient id="fog"/>');
      const renderLayer = vi.fn(() => '<rect fill="url(#fog)"/>');
      const options = { seed: 3 };
      const style = createStylePack('classic', {
        plugins: [
          { id: 'fog', renderDefs, renderLayer },
          { id: 'note', renderLayer: () => '<text>hi</text>' },
          { id: 'idle' },
        ],
      });
      const document = render(moscowGraph, style, options);
      expect(countIn(document, 'defs > #fog')).toBe(1);
      const last = document.documentElement.lastElementChild;
      expect(last?.getAttribute('data-plugin')).toBe('note');
      expect(last?.previousElementSibling?.getAttribute('data-plugin')).toBe('fog');
      expect(countIn(document, '[data-plugin=idle]')).toBe(0);
      expect(renderDefs).toHaveBeenCalledWith(moscowGraph, options);
      expect(renderLayer).toHaveBeenCalledWith(moscowGraph, options);
    });
  });
});
