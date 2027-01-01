/**
 * The styles the editor offers: the renderer's built-in packs plus an X-Ray / Audit view for
 * comparing a map with its scan, each adjusted by the live knobs.
 */
import {
  type BuiltInStyleId,
  createStylePack,
  type GridMode,
  type RenderGraph,
  STYLE_PACKS,
  type StylePack,
  type StylePackPlugin,
  type TerrainVisualRecipe,
} from '@hexmap/renderer';
import { auditMap } from './audit';

export const GRID_MODES: readonly GridMode[] = ['full', 'ticks', 'dots', 'none'];

export const XRAY_STYLE_ID = 'xray';
export type EditorStyleId = BuiltInStyleId | typeof XRAY_STYLE_ID;

/** Rendering knobs, kept in the editor and never written to the map file. */
export interface StyleKnobs {
  regionNoise: number;
  pathRelaxation: number;
  riverMeander: number;
  seed: number;
  gridMode: GridMode;
}

/** The recipe of the areas rivers run into. */
const WATER_RECIPE = 'water';
const FLAG_COLORS = { 'dangling-endpoint': '#e000e0', 'unlabeled-settlement': '#ff7a00' };

function escapeText(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Draws a ring around each issue the audit finds, with the issue as its tooltip. */
function auditPlugin(terrainAliases: Record<string, string>): StylePackPlugin {
  const isWater = (terrain: string) => (terrainAliases[terrain] ?? terrain) === WATER_RECIPE;
  return {
    id: 'audit',
    renderLayer(graph: RenderGraph): string {
      const radius = graph.hexSize * 0.32;
      return auditMap(graph, { isWater })
        .map(
          ({ kind, position, message }) =>
            `<g class="audit-flag ${kind}"><title>${escapeText(message)}</title>` +
            `<circle cx="${position.x}" cy="${position.y}" r="${radius}" fill="none" ` +
            `stroke="${FLAG_COLORS[kind]}" stroke-width="${radius / 4}"/></g>`
        )
        .join('');
    },
  };
}

/** Area washes faint, lines bold and opaque, so both the scan and the map read clearly. */
function xrayRecipe(recipe: TerrainVisualRecipe): TerrainVisualRecipe {
  const isLine = recipe.fill === undefined && recipe.stroke !== undefined;
  if (isLine) {
    return { ...recipe, strokeWidth: (recipe.strokeWidth ?? 0.05) * 1.8, opacity: 1, bleed: false };
  }
  if (recipe.symbol) return { ...recipe, opacity: 1 };
  return { ...recipe, opacity: 0.25, strokeOpacity: 1, scatterDensity: 0, bleed: false };
}

function buildXrayStyle(): StylePack {
  const classic = STYLE_PACKS.classic;
  const terrain = Object.fromEntries(
    Object.entries(classic.terrain).map(([key, recipe]) => [key, xrayRecipe(recipe)])
  );
  return {
    ...createStylePack(classic, {
      substrate: { background: 'none', landFill: 'none', paperGrainOpacity: 0, vignette: false },
      grid: { mode: 'full', stroke: '#000000', strokeWidth: 0.025, opacity: 1, showCoords: true },
      furniture: { showTitle: false, showCompass: false },
    }),
    id: XRAY_STYLE_ID,
    name: 'X-Ray / Audit',
    terrain: { ...terrain, clear: { ...terrain.clear, fill: 'none' } },
    plugins: [auditPlugin(classic.terrainAliases ?? {})],
  };
}

const BASE_STYLES: Readonly<Record<EditorStyleId, StylePack>> = {
  ...STYLE_PACKS,
  [XRAY_STYLE_ID]: buildXrayStyle(),
};

export const EDITOR_STYLES: readonly { id: EditorStyleId; name: string }[] = Object.entries(
  BASE_STYLES
).map(([id, { name }]) => ({ id: id as EditorStyleId, name }));

export function isEditorStyleId(id: string): id is EditorStyleId {
  return Object.hasOwn(BASE_STYLES, id);
}

/** Knobs that leave a style exactly as it is. */
export function defaultKnobs(id: EditorStyleId): StyleKnobs {
  const { geometry, grid, seed = 0 } = BASE_STYLES[id];
  return {
    regionNoise: geometry.regionNoiseLowAmp,
    pathRelaxation: geometry.hexPathRelaxation,
    riverMeander: geometry.riverMeanderAmp,
    seed,
    gridMode: grid.mode,
  };
}

/** The style with the knobs applied; one noise knob scales both octaves of outline noise. */
export function styleFor(id: EditorStyleId, knobs: StyleKnobs): StylePack {
  const base = BASE_STYLES[id];
  const { regionNoiseLowAmp, regionNoiseMedAmp } = base.geometry;
  const octaveRatio = regionNoiseLowAmp === 0 ? 0 : regionNoiseMedAmp / regionNoiseLowAmp;
  return createStylePack(base, {
    seed: knobs.seed,
    geometry: {
      regionNoiseLowAmp: knobs.regionNoise,
      regionNoiseMedAmp: knobs.regionNoise * octaveRatio,
      hexPathRelaxation: knobs.pathRelaxation,
      riverMeanderAmp: knobs.riverMeander,
    },
    grid: { mode: knobs.gridMode },
  });
}
