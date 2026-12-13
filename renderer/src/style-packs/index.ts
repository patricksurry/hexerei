import { ownValue } from '../own-value.js';
import type { BuiltInStyleId, DeepPartial, StylePack } from '../types.js';
import { classicStyle } from './classic.js';
import { topographicStyle } from './topographic.js';
import { watercolorStyle } from './watercolor.js';

export { classicStyle, topographicStyle, watercolorStyle };

/** The built-in style packs by ID. */
export const STYLE_PACKS: Readonly<Record<BuiltInStyleId, StylePack>> = {
  watercolor: watercolorStyle,
  topographic: topographicStyle,
  classic: classicStyle,
};

/** Looks up a built-in pack by ID; a pack passes through unchanged. */
export function resolveStylePack(style: StylePack | string): StylePack {
  if (typeof style !== 'string') return style;
  const builtIn = ownValue<StylePack>(STYLE_PACKS, style);
  if (builtIn) return builtIn;
  throw new Error(
    `Unknown style pack "${style}"; expected one of ${Object.keys(STYLE_PACKS).join(', ')}`
  );
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A deep copy of `base` with `overrides` applied; arrays are replaced rather than merged. */
function mergeDeep(base: unknown, overrides: unknown): unknown {
  if (overrides !== undefined && !(isPlainObject(base) && isPlainObject(overrides))) {
    return mergeDeep(overrides, undefined);
  }
  if (Array.isArray(base)) return base.map((item) => mergeDeep(item, undefined));
  if (!isPlainObject(base)) return base;

  const changes = isPlainObject(overrides) ? overrides : {};
  const keys = new Set([...Object.keys(base), ...Object.keys(changes)]);
  return Object.fromEntries(
    [...keys].map((key) => [key, mergeDeep(ownValue(base, key), ownValue(changes, key))])
  );
}

/**
 * Derives a new style pack from a pack, or from the ID of a built-in one. The base is never
 * modified, and the result shares no data with it. Undefined overrides are ignored.
 */
export function createStylePack(
  base: StylePack | string,
  overrides: DeepPartial<StylePack>
): StylePack {
  return mergeDeep(resolveStylePack(base), overrides) as StylePack;
}
