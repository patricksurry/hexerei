import { MapModel } from '@hexmap/canvas';
import { buildRenderGraph, renderSvg, STYLE_PACKS } from '@hexmap/renderer';
import { describe, expect, it } from 'vitest';
import { defaultKnobs, EDITOR_STYLES, isEditorStyleId, styleFor, XRAY_STYLE_ID } from './styles';

const MAP = `hexmap: "1.0"
layout:
  orientation: flat-down
  all: "0101 - 0501 - 0505 - 0105 fill"
terrain:
  hex:
    clear: {}
    sea: {}
    railroad: { kind: path }
features:
  - at: "@all"
    terrain: clear
  - at: "0505"
    terrain: sea
  - at: "0202 - 0403"
    terrain: railroad
`;

describe('EDITOR_STYLES', () => {
  it('offers the three built-in packs and the X-Ray audit view', () => {
    expect(EDITOR_STYLES.map((s) => s.name)).toEqual([
      'Watercolor & Ink',
      '19th-Century Topographic',
      'Classic Operational',
      'X-Ray / Audit',
    ]);
  });

  it('recognises its own IDs', () => {
    expect(isEditorStyleId('xray')).toBe(true);
    expect(isEditorStyleId('classic')).toBe(true);
    expect(isEditorStyleId('toString')).toBe(false);
  });
});

describe('styleFor', () => {
  it('leaves a built-in pack as it is under its default knobs', () => {
    expect(styleFor('topographic', defaultKnobs('topographic'))).toEqual(STYLE_PACKS.topographic);
  });

  it('applies the knobs', () => {
    const style = styleFor('watercolor', {
      ...defaultKnobs('watercolor'),
      regionNoise: 0,
      pathRelaxation: 0.2,
      riverMeander: 0.05,
      seed: 99,
      gridMode: 'dots',
    });
    expect(style.geometry.regionNoiseLowAmp).toBe(0);
    expect(style.geometry.regionNoiseMedAmp).toBe(0);
    expect(style.geometry.hexPathRelaxation).toBe(0.2);
    expect(style.geometry.riverMeanderAmp).toBe(0.05);
    expect(style.seed).toBe(99);
    expect(style.grid.mode).toBe('dots');
  });
});

describe('the X-Ray / Audit style', () => {
  const xray = styleFor(XRAY_STYLE_ID, defaultKnobs(XRAY_STYLE_ID));

  it('lets the scan show through clear terrain and the paper', () => {
    expect(xray.terrain.clear.fill).toBe('none');
    expect(xray.substrate.landFill).toBe('none');
    expect(xray.substrate.background).toBe('none');
  });

  it('draws a bold full hex grid', () => {
    expect(xray.grid.mode).toBe('full');
    expect(xray.grid.opacity).toBe(1);
    expect(xray.grid.strokeWidth).toBeGreaterThan(STYLE_PACKS.classic.grid.strokeWidth);
  });

  it('draws rails and rivers bolder than the classic style', () => {
    for (const key of ['railroad', 'river']) {
      expect(xray.terrain[key].strokeWidth, key).toBeGreaterThan(
        STYLE_PACKS.classic.terrain[key].strokeWidth ?? 0
      );
      expect(xray.terrain[key].opacity, key).toBe(1);
    }
  });

  it('marks dangling path ends on the render', () => {
    const graph = buildRenderGraph(MapModel.load(MAP));
    const svg = renderSvg(graph, xray);
    expect(svg.match(/class="audit-flag dangling-endpoint"/g)).toHaveLength(2);
    expect(svg).toContain('<title>railroad ends at 0202 without meeting anything</title>');
  });

  it('treats terrain the pack knows as water as water', () => {
    // The sea moves beside the end of the railroad at 0403.
    const graph = buildRenderGraph(MapModel.load(MAP.replace('"0505"', '"0404"')));
    expect(renderSvg(graph, xray).match(/dangling-endpoint/g)).toHaveLength(1);
  });

  it('does not mark anything in the other styles', () => {
    const graph = buildRenderGraph(MapModel.load(MAP));
    expect(renderSvg(graph, styleFor('classic', defaultKnobs('classic')))).not.toContain(
      'audit-flag'
    );
  });
});
