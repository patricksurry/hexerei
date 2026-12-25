import { MapModel } from '@hexmap/canvas';
import { describe, expect, it } from 'vitest';
import { buildRenderGraph } from './render-graph.js';
import { createStylePack } from './style-packs/index.js';
import { bindRecipeKeys, bindTerrain } from './terrain-binding.js';
import type { RenderOptions } from './types.js';

const graph = buildRenderGraph(
  MapModel.load(`
hexmap: "1.0"
layout: { orientation: flat-down, all: "0101" }
terrain:
  hex:
    forest: { style: { color: "#010101" } }
    woods: { style: { color: "#020202" } }
    lava: { style: { color: "#ff3300" } }
    plainest: {}
  edge:
    wall: { style: { stroke: "#333333", stroke_width: 4.4, pattern: dashed } }
    lava: { style: { color: "#aa0000" } }
`)
);
const style = createStylePack('classic', {});
const recipeFor = (terrain: string, options: RenderOptions = {}) =>
  bindTerrain(graph, style, options)(terrain, ['hex', 'edge']);

describe('bindTerrain', () => {
  it('prefers terrainMap, then the pack itself, then its aliases', () => {
    expect(recipeFor('forest', { terrainMap: { forest: 'water' } })).toBe(style.terrain.water);
    expect(recipeFor('forest')).toBe(style.terrain.forest);
    expect(recipeFor('woods')).toBe(style.terrain.forest);
  });

  it('lets terrainMap name an alias, and ignores targets the pack does not know', () => {
    expect(recipeFor('lava', { terrainMap: { lava: 'marsh' } })).toBe(style.terrain.swamp);
    expect(recipeFor('forest', { terrainMap: { forest: 'nonsense' } })).toBe(style.terrain.forest);
  });

  it("falls back to the map's advisory style, for the first geometry that has one", () => {
    expect(recipeFor('lava')).toMatchObject({ fill: '#ff3300', stroke: '#ff3300' });
    expect(bindTerrain(graph, style, {})('lava', ['edge'])).toMatchObject({ stroke: '#aa0000' });
    const wall = recipeFor('wall');
    expect(wall.stroke).toBe('#333333');
    expect(wall.strokeWidth).toBeCloseTo(0.1);
    expect(wall.strokeDash?.length).toBeGreaterThan(0);
  });

  it('keeps terrain without any style visible in a neutral color', () => {
    expect(recipeFor('plainest').fill).toMatch(/^#/);
    expect(recipeFor('undeclared')).toEqual(recipeFor('plainest'));
    expect(recipeFor('constructor')).toEqual(recipeFor('plainest'));
  });
});

describe('bindRecipeKeys', () => {
  const keyOf = (terrain: string, options: RenderOptions = {}) =>
    bindRecipeKeys(style, options)(terrain);

  it('names the recipe of the pack that a terrain is drawn with', () => {
    expect(keyOf('forest')).toBe('forest');
    expect(keyOf('woods')).toBe('forest');
    expect(keyOf('forest', { terrainMap: { forest: 'lake' } })).toBe('water');
  });

  it('names nothing for terrain the pack does not know', () => {
    expect(keyOf('lava')).toBeUndefined();
    expect(keyOf('constructor')).toBeUndefined();
  });
});
