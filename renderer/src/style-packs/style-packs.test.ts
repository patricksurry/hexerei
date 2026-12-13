import { describe, expect, it } from 'vitest';
import type { StylePack } from '../types.js';
import {
  classicStyle,
  createStylePack,
  STYLE_PACKS,
  topographicStyle,
  watercolorStyle,
} from './index.js';

const packs = Object.values(STYLE_PACKS);

describe('STYLE_PACKS', () => {
  it('holds the three built-in packs by ID', () => {
    expect(STYLE_PACKS).toEqual({
      watercolor: watercolorStyle,
      topographic: topographicStyle,
      classic: classicStyle,
    });
    for (const [id, pack] of Object.entries(STYLE_PACKS)) expect(pack.id).toBe(id);
  });

  describe.each(packs)('$id', (pack) => {
    it('has a recipe for the common wargame terrain', () => {
      expect(Object.keys(pack.terrain)).toEqual(
        expect.arrayContaining([
          ...['clear', 'forest', 'swamp', 'water', 'hill', 'mountain', 'fortification'],
          ...['road', 'railroad', 'river', 'city', 'major_city', 'german_setup', 'soviet_setup'],
        ])
      );
    });

    it('aliases common synonyms', () => {
      const aliases = new Map(Object.entries(pack.terrainAliases ?? {}));
      expect(aliases.get('woods')).toBe('forest');
      expect(aliases.get('trees')).toBe('forest');
      expect(aliases.get('highway')).toBe('road');
      expect(aliases.get('rail')).toBe('railroad');
      expect(aliases.get('major_river')).toBe('river');
      expect(aliases.get('town')).toBe('city');
    });

    it('only aliases names without a recipe to names with one', () => {
      for (const [alias, target] of Object.entries(pack.terrainAliases ?? {})) {
        expect(pack.terrain).not.toHaveProperty(alias);
        expect(pack.terrain).toHaveProperty(target);
      }
    });

    it('loads no external assets', () => {
      expect(JSON.stringify(pack)).not.toMatch(/href|url\(|https?:/);
    });
  });
});

describe('createStylePack', () => {
  it('overrides deeply, keeping everything else', () => {
    const pack = createStylePack(classicStyle, {
      id: 'mine',
      geometry: { riverMeanderAmp: 0.3 },
      terrain: { forest: { fill: '#123456' }, lava: { fill: 'red' } },
    });
    expect(pack).toEqual({
      ...classicStyle,
      id: 'mine',
      geometry: { ...classicStyle.geometry, riverMeanderAmp: 0.3 },
      terrain: {
        ...classicStyle.terrain,
        forest: { ...classicStyle.terrain.forest, fill: '#123456' },
        lava: { fill: 'red' },
      },
    });
  });

  it('shares nothing with its base, so changing one never changes the other', () => {
    const before = structuredClone(watercolorStyle);
    const pack = createStylePack(watercolorStyle, { grid: { opacity: 1 } });
    pack.terrain.forest.fill = 'red';
    pack.terrain.forest.glyphFills?.push('red');
    expect(watercolorStyle).toEqual(before);
  });

  it('accepts the ID of a built-in pack and rejects unknown ones', () => {
    expect(createStylePack('topographic', {})).toEqual(topographicStyle);
    expect(() => createStylePack('cubist', {})).toThrow(/cubist.*watercolor, topographic, classic/);
    expect(() => createStylePack('constructor', {})).toThrow(/constructor/);
  });

  it('is not confused by terrain named like an object member', () => {
    const lava = { fill: 'red' };
    const base = createStylePack('classic', { terrain: { constructor: lava } });
    expect(base.terrain.constructor).toEqual(lava);
    expect(createStylePack(base, { terrain: {} }).terrain.constructor).toEqual(lava);
  });

  it('replaces arrays whole and ignores undefined overrides', () => {
    const plugins: NonNullable<StylePack['plugins']> = [{ id: 'p', renderLayer: () => '' }];
    const pack = createStylePack('classic', {
      grid: { stroke: undefined },
      terrain: { forest: { glyphFills: ['red'] } },
      plugins,
    });
    expect(pack.grid.stroke).toBe(classicStyle.grid.stroke);
    expect(pack.terrain.forest.glyphFills).toEqual(['red']);
    expect(pack.plugins?.[0].renderLayer).toBe(plugins[0].renderLayer);
  });
});
