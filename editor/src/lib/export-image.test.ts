import { describe, expect, it } from 'vitest';
import { pngExportScale } from './export-image';

describe('pngExportScale', () => {
  it('exports at double resolution', () => {
    expect(pngExportScale({ width: 1200, height: 900 })).toBe(2);
  });

  it('shrinks maps whose bitmap would be too large for a canvas', () => {
    expect(pngExportScale({ width: 8192, height: 2000 })).toBe(1);
    expect(pngExportScale({ width: 1000, height: 16384 })).toBe(0.5);
  });
});
