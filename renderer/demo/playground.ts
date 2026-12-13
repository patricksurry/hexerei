import {
  type BuiltInStyleId,
  createStylePack,
  type DetailLevel,
  type GridMode,
  STYLE_PACKS,
  type StylePack,
} from '@hexmap/renderer';

/** Everything the controls of the playground adjust, apart from the choice of map. */
export interface PlaygroundSettings {
  styleId: BuiltInStyleId;
  detail: DetailLevel;
  regionNoise: number;
  pathRelaxation: number;
  riverMeander: number;
  gridMode: GridMode;
  gridOpacity: number;
  seed: number;
}

export function isStyleId(id: string): id is BuiltInStyleId {
  return Object.hasOwn(STYLE_PACKS, id);
}

/** Settings that leave a built-in style exactly as it is. */
export function defaultSettings(styleId: BuiltInStyleId): PlaygroundSettings {
  const { geometry, grid, seed = 0 } = STYLE_PACKS[styleId];
  return {
    styleId,
    detail: 'auto',
    regionNoise: geometry.regionNoiseLowAmp,
    pathRelaxation: geometry.hexPathRelaxation,
    riverMeander: geometry.riverMeanderAmp,
    gridMode: grid.mode,
    gridOpacity: grid.opacity,
    seed,
  };
}

/** The base style with the settings applied. */
export function styleFor(settings: PlaygroundSettings): StylePack {
  const { regionNoiseLowAmp, regionNoiseMedAmp } = STYLE_PACKS[settings.styleId].geometry;
  return createStylePack(settings.styleId, {
    seed: settings.seed,
    geometry: {
      regionNoiseLowAmp: settings.regionNoise,
      // One slider drives both octaves, so that 0 gives perfectly smooth outlines.
      regionNoiseMedAmp: (settings.regionNoise / regionNoiseLowAmp) * regionNoiseMedAmp,
      hexPathRelaxation: settings.pathRelaxation,
      riverMeanderAmp: settings.riverMeander,
    },
    grid: { mode: settings.gridMode, opacity: settings.gridOpacity },
  });
}

const PREFERRED_EXPORT_SCALE = 2;
/** Larger canvases come out blank in some browsers. */
const MAX_EXPORT_PIXELS = 8192;

/** Pixels per world unit for exporting a map of the given size as a bitmap. */
export function exportScale(width: number, height: number): number {
  return Math.min(PREFERRED_EXPORT_SCALE, MAX_EXPORT_PIXELS / Math.max(width, height));
}
