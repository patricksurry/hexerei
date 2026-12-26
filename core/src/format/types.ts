import type { Orientation } from '../math/hex-math.js';

export type LayoutOrigin = 'top-left' | 'bottom-left' | 'top-right' | 'bottom-right';
export type FeatureSide = 'both' | 'in' | 'out' | 'left' | 'right';

/** RFC terrain vocabulary key pattern: lowercase snake_case starting with a letter. */
export const TERRAIN_KEY_REGEX = /^[a-z][a-z0-9_]*$/;

export function isValidTerrainKey(key: string): boolean {
  return TERRAIN_KEY_REGEX.test(key);
}

export interface GeoReference {
  scale?: number;
  anchor?: { lat: number; lng: number };
  anchor_hex?: string;
  bearing?: number;
  projection?: string;
}

export interface HexMapLayout {
  orientation: Orientation;
  all: string;
  label?: string;
  origin?: LayoutOrigin;
  georeference?: GeoReference;
}

export interface HexMapMetadata {
  id?: string;
  version?: string;
  title?: string;
  description?: string;
  designer?: string;
  publisher?: string;
  date?: string;
  source?: { url?: string; notes?: string };
}

export interface TerrainStyle {
  color?: string;
  pattern?: string;
  stroke?: string;
  stroke_width?: number;
}

/**
 * What kind of spatial entity a terrain is: an `area` filling hexes and merging across them, a
 * `path` connecting consecutive hexes, or a `point` of interest within a hex.
 */
export const TERRAIN_KINDS = ['area', 'path', 'point'] as const;
export type TerrainKind = (typeof TERRAIN_KINDS)[number];

export interface TerrainTypeDef {
  name?: string;
  /** Default `'area'`. */
  kind?: TerrainKind;
  /**
   * Whether the terrain stacks on top of others rather than replacing the earlier terrain of the
   * same kind. Defaults to false for areas and true for paths and points.
   */
  modifier?: boolean;
  /** @deprecated Use `kind: 'path'`. */
  path?: boolean;
  onesided?: boolean;
  style?: TerrainStyle;
  properties?: Record<string, unknown>;
}

/** The kind of a terrain, honoring the legacy `path: true` and `properties.path: true` flags. */
export function resolveTerrainKind(def?: TerrainTypeDef): TerrainKind {
  return def?.kind ?? (def?.path || def?.properties?.path === true ? 'path' : 'area');
}

/** Whether a terrain stacks: explicitly, or by default for paths and points. */
export function isTerrainModifier(def?: TerrainTypeDef): boolean {
  return def?.modifier ?? resolveTerrainKind(def) !== 'area';
}

export interface TerrainVocabulary {
  hex?: Record<string, TerrainTypeDef>;
  edge?: Record<string, TerrainTypeDef>;
  vertex?: Record<string, TerrainTypeDef>;
}

export interface Feature {
  at: string;
  terrain?: string;
  elevation?: number;
  label?: string;
  id?: string;
  tags?: string;
  side?: FeatureSide;
  properties?: Record<string, unknown>;
}
