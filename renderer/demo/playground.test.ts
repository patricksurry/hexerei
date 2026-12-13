import { STYLE_PACKS } from '@hexmap/renderer';
import { describe, expect, it } from 'vitest';
import { defaultSettings, exportScale, isStyleId, styleFor } from './playground.js';

describe('defaultSettings', () => {
  it.each(Object.values(STYLE_PACKS))('starts from the knobs of $id', (pack) => {
    if (!isStyleId(pack.id)) throw new Error('not a built-in style');
    const settings = defaultSettings(pack.id);
    expect(settings).toEqual({
      styleId: pack.id,
      detail: 'auto',
      regionNoise: pack.geometry.regionNoiseLowAmp,
      pathRelaxation: pack.geometry.hexPathRelaxation,
      riverMeander: pack.geometry.riverMeanderAmp,
      gridMode: pack.grid.mode,
      gridOpacity: pack.grid.opacity,
      seed: pack.seed,
    });
    expect(styleFor(settings)).toEqual(pack);
  });
});

describe('styleFor', () => {
  it('applies every knob to the base pack', () => {
    const style = styleFor({
      ...defaultSettings('classic'),
      regionNoise: 0.24,
      pathRelaxation: 0.5,
      riverMeander: 0.3,
      gridMode: 'dots',
      gridOpacity: 0.9,
      seed: 42,
    });
    expect(style.geometry.regionNoiseLowAmp).toBe(0.24);
    expect(style.geometry.hexPathRelaxation).toBe(0.5);
    expect(style.geometry.riverMeanderAmp).toBe(0.3);
    expect(style.grid).toMatchObject({ mode: 'dots', opacity: 0.9 });
    expect(style.seed).toBe(42);
    expect(style.terrain).toEqual(STYLE_PACKS.classic.terrain);
  });

  it('scales fine detail along with the main region noise', () => {
    const { geometry } = STYLE_PACKS.classic;
    const noisy = (regionNoise: number) =>
      styleFor({ ...defaultSettings('classic'), regionNoise }).geometry.regionNoiseMedAmp;
    expect(noisy(2 * geometry.regionNoiseLowAmp)).toBeCloseTo(2 * geometry.regionNoiseMedAmp);
    expect(noisy(0)).toBe(0);
  });
});

describe('isStyleId', () => {
  it('recognizes built-in styles only', () => {
    expect(isStyleId('watercolor')).toBe(true);
    expect(isStyleId('cubist')).toBe(false);
    expect(isStyleId('constructor')).toBe(false);
  });
});

describe('exportScale', () => {
  it('doubles the resolution, within the size that browsers can draw', () => {
    expect(exportScale(1000, 800)).toBe(2);
    expect(exportScale(1000, 8000)).toBe(1.024);
    expect(exportScale(16384, 100)).toBe(0.5);
  });
});
