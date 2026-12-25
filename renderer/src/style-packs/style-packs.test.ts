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
const landscapes = ['clear', 'forest', 'swamp', 'water', 'hill', 'mountain', 'fortification'];

/** Hue of a `#rrggbb` color in degrees. */
function hueOf(color: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(color.slice(i, i + 2), 16));
  return (Math.atan2(Math.sqrt(3) * (g - b), 2 * r - g - b) * 180) / Math.PI;
}

function hueGap(a: string, b: string): number {
  const gap = Math.abs(hueOf(a) - hueOf(b)) % 360;
  return Math.min(gap, 360 - gap);
}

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

    it('marks oil fields with a derrick, under their common names', () => {
      expect(pack.terrain.oil_field?.symbol).toBe('derrick');
      const aliases = new Map(Object.entries(pack.terrainAliases ?? {}));
      for (const alias of ['oil', 'oil_well', 'oilfield', 'refinery']) {
        expect(aliases.get(alias)).toBe('oil_field');
      }
    });

    it('lets rivers run on into seas and lakes', () => {
      expect(pack.terrain.river.connectsTo).toEqual(['water']);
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

    it('gives every kind of landscape a texture and a color of its own', () => {
      const textured = landscapes.filter((terrain) => terrain !== 'clear');
      const patterns = textured.map((terrain) => pack.terrain[terrain].pattern);
      expect(patterns).not.toContain(undefined);
      expect(new Set(patterns).size).toBe(textured.length);
      const fills = textured.map((terrain) => pack.terrain[terrain].fill);
      expect(fills).not.toContain(undefined);
      expect(new Set(fills).size).toBe(textured.length);
      expect(pack.terrain.clear.pattern).toBeUndefined();
    });

    it('marks fortifications by a castellated perimeter, and nothing else', () => {
      const castellated = Object.entries(pack.terrain).filter(
        ([, { outline }]) => outline === 'castellated'
      );
      expect(castellated.map(([terrain]) => terrain)).toEqual(['fortification']);
    });

    it('outlines landscapes no more heavily than a thin, translucent line', () => {
      for (const terrain of landscapes.filter((name) => name !== 'fortification')) {
        const { stroke, strokeWidth = 0.03, strokeOpacity = 1 } = pack.terrain[terrain];
        if (stroke) expect(strokeWidth * strokeOpacity).toBeLessThan(0.02);
      }
    });

    it('loads no external assets', () => {
      expect(JSON.stringify(pack)).not.toMatch(/href|url\(|https?:/);
    });
  });
});

describe('watercolorStyle', () => {
  it('edges its washes by pooled pigment of the same hue, never by an ink line', () => {
    for (const terrain of landscapes.filter((name) => name !== 'clear')) {
      const { fill = '', stroke, bleed, under = [] } = watercolorStyle.terrain[terrain];
      expect(stroke).toBeUndefined();
      expect(bleed).toBe(true);
      expect(under.length).toBeGreaterThan(0);
      for (const edge of under) {
        expect(edge.opacity).toBeLessThanOrEqual(0.5);
        expect(hueGap(edge.stroke ?? '', fill)).toBeLessThan(20);
      }
    }
  });

  it('builds rivers up from translucent washes, each narrower than the one beneath', () => {
    const { under = [], strokeWidth = 0, opacity = 1 } = watercolorStyle.terrain.river;
    const washes = [...under, { width: strokeWidth, opacity }];
    expect(washes.length).toBeGreaterThanOrEqual(4);
    washes.slice(1).forEach(({ width }, i) => {
      expect(width).toBeLessThan(washes[i].width);
    });
    for (const wash of washes) expect(wash.opacity).toBeLessThanOrEqual(0.5);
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
