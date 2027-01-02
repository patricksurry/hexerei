import { describe, expect, it } from 'vitest';
import * as renderer from './index.js';
import { pointInRings } from './polygon.js';
import { loadBattleForMoscow } from './test-fixtures.js';

describe('@hexmap/renderer', () => {
  it('exposes only the pipeline stages at runtime', () => {
    expect(Object.keys(renderer).sort()).toEqual([
      'STYLE_PACKS',
      'buildOrganicRegionPath',
      'buildRenderGraph',
      'classicStyle',
      'createStylePack',
      'findForbiddenCss',
      // Not a stage: the editor asks it which terrain is drawn as a line.
      'hexTerrainRole',
      'renderSvg',
      'samplePolyline',
      'scatterAcrossRegions',
      'solveEdgeChain',
      'solveHexPath',
      'topographicStyle',
      'watercolorStyle',
    ]);
  });

  it('renders a real map in a customized style', () => {
    const terrainMap = { forest: 'swamp' };
    const style = renderer.createStylePack(renderer.STYLE_PACKS.classic, { id: 'custom' });
    const svg = renderer.renderSvg(loadBattleForMoscow(), style, { terrainMap });
    expect(svg).toMatch(/^<svg [^>]*>.*<\/svg>$/s);
    expect(svg).toContain(String(renderer.classicStyle.terrain.swamp.fill));
    expect(svg).not.toContain(String(renderer.classicStyle.terrain.forest.fill));
  });

  it('takes a real map from model to organic geometry', () => {
    const graph = renderer.buildRenderGraph(loadBattleForMoscow());
    const { hexSize, bounds } = graph;

    const curves = [
      ...graph.hexPaths.map((path) => renderer.solveHexPath(path, { hexSize })),
      ...graph.edgeChains.map((chain) => renderer.solveEdgeChain(chain, { hexSize })),
    ];
    expect(curves.length).toBeGreaterThan(0);
    for (const { d, points } of curves) {
      expect(d).not.toMatch(/NaN|undefined/);
      expect(renderer.samplePolyline(points, 0.2 * hexSize).length).toBeGreaterThan(0);
      // Roads end at the map border and rivers may meander just beyond it.
      for (const { x, y } of points) {
        expect(x).toBeGreaterThan(bounds.minX - 0.4 * hexSize);
        expect(x).toBeLessThan(bounds.maxX + 0.4 * hexSize);
        expect(y).toBeGreaterThan(bounds.minY - 0.4 * hexSize);
        expect(y).toBeLessThan(bounds.maxY + 0.4 * hexSize);
      }
    }

    const forests = graph.regions
      .filter((region) => region.terrain === 'forest')
      .flatMap((region) => renderer.buildOrganicRegionPath(region, { hexSize }).rings);
    const trees = renderer.scatterAcrossRegions(forests, { spacing: 0.3 * hexSize });
    // Every one of the 25 forest hexes gets its share of trees.
    expect(trees.length).toBeGreaterThan(25 * 10);
    expect(trees.every((tree) => pointInRings(tree, forests))).toBe(true);
  });
});
