import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as Hex from '../math/hex-math.js';
import { HexMapLoader } from './loader.js';

describe('HexMapLoader - Battle for Moscow', () => {
  // Read the actual map file from the sibling directory
  const mapPath = join(__dirname, '../../../maps/definitions/battle-for-moscow.hexmap.yaml');
  const mapSource = readFileSync(mapPath, 'utf-8');

  const mesh = HexMapLoader.load(mapSource);

  it('should have some hexes', () => {
    const allHexes = Array.from(mesh.getAllHexes());
    expect(allHexes.length).toBeGreaterThan(0);
  });

  it('should include valid corner hexes', () => {
    const allIds = new Set(Array.from(mesh.getAllHexes()).map((h) => h.id));

    // Battle for Moscow v2.0 uses the printed coordinates: 14x10 grid, hexes 1701-3010 (flat-up)
    for (const [col, row] of [
      [17, 1],
      [30, 1],
      [30, 10],
      [17, 10],
    ]) {
      expect(allIds).toContain(Hex.hexId(Hex.offsetToCube(col, row, 'flat-up')));
    }
    expect(allIds.size).toBe(140);
  });

  it('should exclude hexes beyond the last row', () => {
    const phantom = Hex.hexId(Hex.offsetToCube(18, 11, 'flat-up'));
    expect(mesh.getHex(phantom)).toBeUndefined();
  });
});

describe('HexMapLoader - Format Compatibility', () => {
  it('should load layout: with all: successfully', () => {
    const source = `
hexmap: "1.0"
layout:
  orientation: flat-down
  all: "0101 - 0301 - 0303 - 0103 fill"
`;
    const mesh = HexMapLoader.load(source);
    expect(Array.from(mesh.getAllHexes())).toHaveLength(9);
  });

  it('should throw error if layout is not present', () => {
    const source = 'hexmap: "1.0"\nmetadata: { title: "nothing" }';
    expect(() => HexMapLoader.load(source)).toThrow(/Missing mandatory 'layout' section/);
  });
});
