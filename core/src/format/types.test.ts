import { describe, expect, it, test } from 'vitest';
import {
  type Feature,
  type GeoReference,
  type HexMapLayout,
  type HexMapMetadata,
  isTerrainModifier,
  resolveTerrainKind,
  type TerrainKind,
  type TerrainStyle,
  type TerrainTypeDef,
  type TerrainVocabulary,
} from './types.js';

test('Envelope types are correctly exported', () => {
  const layout: HexMapLayout = { orientation: 'flat-down', all: 'base' };
  const meta: HexMapMetadata = { title: 'Test Map' };
  const geo: GeoReference = { scale: 1000 };

  expect(layout.all).toBe('base');
  expect(meta.title).toBe('Test Map');
  expect(geo.scale).toBe(1000);
});

test('Terrain and Feature types are correctly exported', () => {
  const style: TerrainStyle = { color: '#ff0000' };
  const terrain: TerrainTypeDef = { name: 'Mountain', style };
  const vocab: TerrainVocabulary = { hex: { M: terrain } };
  const feature: Feature = { at: '0101', terrain: 'M' };

  expect(vocab.hex?.M.name).toBe('Mountain');
  expect(feature.at).toBe('0101');
});

describe('resolveTerrainKind', () => {
  it('defaults to area, including for a missing definition', () => {
    expect(resolveTerrainKind()).toBe('area');
    expect(resolveTerrainKind({})).toBe('area');
  });

  it.each<TerrainKind>(['area', 'path', 'point'])('honours an explicit kind: %s', (kind) => {
    expect(resolveTerrainKind({ kind })).toBe(kind);
  });

  it('falls back to the legacy path flags', () => {
    expect(resolveTerrainKind({ path: true })).toBe('path');
    expect(resolveTerrainKind({ properties: { path: true } })).toBe('path');
    expect(resolveTerrainKind({ path: false })).toBe('area');
    expect(resolveTerrainKind({ properties: { path: 'yes' } })).toBe('area');
  });

  it('prefers an explicit kind over the legacy flags', () => {
    expect(resolveTerrainKind({ kind: 'point', path: true })).toBe('point');
  });
});

describe('isTerrainModifier', () => {
  it('defaults to false for areas and true for paths and points', () => {
    expect(isTerrainModifier()).toBe(false);
    expect(isTerrainModifier({ kind: 'area' })).toBe(false);
    expect(isTerrainModifier({ kind: 'path' })).toBe(true);
    expect(isTerrainModifier({ kind: 'point' })).toBe(true);
    expect(isTerrainModifier({ path: true })).toBe(true);
  });

  it('honours an explicit modifier flag', () => {
    expect(isTerrainModifier({ modifier: true })).toBe(true);
    expect(isTerrainModifier({ kind: 'point', modifier: false })).toBe(false);
    expect(isTerrainModifier({ kind: 'path', modifier: false })).toBe(false);
  });
});
