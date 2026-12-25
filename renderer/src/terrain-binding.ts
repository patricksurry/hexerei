import type { GeometryType, TerrainStyle } from '@hexmap/core';
import { ownValue } from './own-value.js';
import type { RenderGraph, RenderOptions, StylePack, TerrainVisualRecipe } from './types.js';

/** Finds the recipe for a terrain key, as used by features of any of the given geometries. */
export type TerrainBinder = (terrain: string, geometries: GeometryType[]) => TerrainVisualRecipe;

/** Hex radius at which a map's advisory stroke widths, given in pixels, look as intended. */
const ADVISORY_HEX_SIZE = 44;
const ADVISORY_DASHES: Record<string, number[]> = {
  dashed: [0.16, 0.1],
  dotted: [0.04, 0.08],
};

/** For terrain that neither the style pack nor the map says anything about. */
const NEUTRAL_RECIPE: TerrainVisualRecipe = { fill: '#888888', stroke: '#888888', opacity: 0.5 };

function advisoryRecipe(style: TerrainStyle): TerrainVisualRecipe {
  const { color, stroke, stroke_width: width, pattern } = style;
  if (!(color || stroke)) return NEUTRAL_RECIPE;
  return {
    fill: color ?? stroke,
    stroke: stroke ?? color,
    strokeWidth: width === undefined ? undefined : width / ADVISORY_HEX_SIZE,
    strokeDash: pattern === undefined ? undefined : ownValue(ADVISORY_DASHES, pattern),
  };
}

/** Finds the key of the style pack's recipe for a terrain key, if the pack has one. */
export type RecipeKeyBinder = (terrain: string) => string | undefined;

/** Binds terrain keys to recipe keys: by terrainMap first, then the pack itself, then aliases. */
export function bindRecipeKeys(
  { terrain: recipes, terrainAliases }: StylePack,
  { terrainMap }: RenderOptions
): RecipeKeyBinder {
  const packKey = (key: string): string | undefined => {
    if (ownValue(recipes, key)) return key;
    const alias = ownValue(terrainAliases, key);
    return alias !== undefined && ownValue(recipes, alias) ? alias : undefined;
  };
  return (terrain) => packKey(ownValue(terrainMap, terrain) ?? '') ?? packKey(terrain);
}

/** Binds a map's own terrain vocabulary to the recipes of a style pack. */
export function bindTerrain(
  graph: RenderGraph,
  style: StylePack,
  options: RenderOptions
): TerrainBinder {
  const recipeKeyOf = bindRecipeKeys(style, options);

  return (terrain, geometries) => {
    const mapped = ownValue(style.terrain, recipeKeyOf(terrain) ?? '');
    if (mapped) return mapped;
    const advisory = geometries
      .map((geometry) => ownValue(graph.terrainStyles[geometry], terrain))
      .find((style) => style !== undefined);
    return advisory ? advisoryRecipe(advisory) : NEUTRAL_RECIPE;
  };
}
