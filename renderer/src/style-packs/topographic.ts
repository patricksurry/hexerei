import type { StylePack, TerrainVisualRecipe } from '../types.js';
import { commonAliases } from './aliases.js';

const SERIF = 'Georgia, "Times New Roman", serif';
const INK = '#24221f';
const MUTED_INK = '#575249';
const GREEN_INK = '#2c3828';
const BLUE_INK = '#1e3c54';
const IVORY = '#f5efe0';

const CITY: TerrainVisualRecipe = {
  symbol: 'survey',
  fill: INK,
  stroke: INK,
  pattern: 'cross-hatch',
  symbolSize: 0.15,
};

/** 19th-century engraved survey sheet: ink hatching and woodcut glyphs on ivory stock. */
export const topographicStyle: StylePack = {
  id: 'topographic',
  name: '19th-Century Topographic',
  seed: 23,

  substrate: {
    background: '#f1eadb',
    landFill: IVORY,
    landStroke: MUTED_INK,
    paperGrainOpacity: 0.16,
    vignette: false,
    neatline: 'double',
  },

  geometry: {
    regionNoiseLowAmp: 0.15,
    regionNoiseMedAmp: 0.05,
    regionSmoothing: 1,
    hexPathRelaxation: 1,
    hexPathEdgeMargin: 0.22,
    hexPathMeanderAmp: 0.09,
    riverRelaxation: 1,
    riverMeanderAmp: 0.16,
    pointJitter: 0.1,
  },

  terrain: Object.fromEntries<TerrainVisualRecipe>([
    ['clear', {}],
    [
      'forest',
      {
        fill: '#dfe0c8',
        opacity: 0.7,
        stroke: GREEN_INK,
        strokeWidth: 0.024,
        strokeOpacity: 0.55,
        strokeDash: [0.14, 0.045, 0.045, 0.045],
        pattern: 'hatch',
        patternStroke: '#8f9a80',
        scatterDensity: 0.62,
        glyph: 'conifer',
        glyphFills: [IVORY],
        glyphStroke: GREEN_INK,
      },
    ],
    [
      'swamp',
      {
        fill: '#dde4da',
        opacity: 0.6,
        stroke: BLUE_INK,
        strokeWidth: 0.02,
        strokeOpacity: 0.6,
        strokeDash: [0.05, 0.07],
        pattern: 'marsh',
        patternStroke: '#55707f',
        scatterDensity: 0.2,
        glyph: 'reed',
        glyphStroke: GREEN_INK,
      },
    ],
    [
      'water',
      {
        fill: '#c6d6da',
        opacity: 0.9,
        stroke: BLUE_INK,
        strokeWidth: 0.026,
        strokeOpacity: 0.7,
        pattern: 'waves',
        patternStroke: '#6f8a9a',
      },
    ],
    [
      'hill',
      {
        fill: '#e2d5b8',
        opacity: 0.6,
        stroke: MUTED_INK,
        strokeWidth: 0.022,
        strokeOpacity: 0.7,
        strokeDash: [0.03, 0.06],
        under: [{ width: 0.16, opacity: 0.25, dash: [0.02, 0.06] }],
        pattern: 'contours',
        patternStroke: '#a59371',
      },
    ],
    [
      'mountain',
      {
        fill: '#d3c2a2',
        opacity: 0.7,
        stroke: MUTED_INK,
        strokeWidth: 0.022,
        strokeOpacity: 0.6,
        under: [{ width: 0.2, opacity: 0.3, dash: [0.02, 0.06] }],
        pattern: 'hachures',
        patternStroke: '#8c7c62',
        scatterDensity: 0.35,
        glyph: 'peak',
        glyphFills: [IVORY],
        glyphStroke: INK,
      },
    ],
    [
      'fortification',
      {
        fill: '#cbc3b1',
        opacity: 0.45,
        stroke: INK,
        strokeWidth: 0.026,
        strokeOpacity: 0.7,
        outline: 'castellated',
        pattern: 'stipple',
        patternStroke: '#857b68',
      },
    ],
    ['road', { stroke: IVORY, strokeWidth: 0.042, under: [{ stroke: INK, width: 0.084 }] }],
    ['trail', { stroke: INK, strokeWidth: 0.026, strokeDash: [0.11, 0.07] }],
    [
      'railroad',
      {
        stroke: INK,
        strokeWidth: 0.036,
        sleepers: { spacing: 0.22, length: 0.15, width: 0.023 },
      },
    ],
    [
      'river',
      {
        stroke: BLUE_INK,
        strokeWidth: 0.08,
        // Paper-colored strokes hollow out wider ink strokes, leaving fine lines along both banks.
        under: [
          { width: 0.35, opacity: 0.55, fine: true },
          { stroke: IVORY, width: 0.325, fine: true },
          { width: 0.225, opacity: 0.75, fine: true },
          { stroke: IVORY, width: 0.195, fine: true },
        ],
        over: [{ stroke: IVORY, width: 0.022, dash: [0.23, 0.14] }],
        waterway: true,
        connectsTo: ['water'],
      },
    ],
    [
      'cliff',
      {
        stroke: INK,
        strokeWidth: 0.04,
        under: [{ width: 0.17, dash: [0.02, 0.05] }],
      },
    ],
    ['coastline', { stroke: BLUE_INK, strokeWidth: 0.05 }],
    ['city', CITY],
    ['major_city', { ...CITY, fill: '#8c231c', symbolSize: 0.23, major: true }],
    ['german_setup', { symbol: 'cross', fill: INK, opacity: 0.42, symbolSize: 0.14 }],
    ['soviet_setup', { symbol: 'star', fill: '#8c231c', opacity: 0.5, symbolSize: 0.16 }],
    ['bridge', { symbol: 'bridge', fill: IVORY, stroke: INK, symbolSize: 0.18 }],
    ['tower', { symbol: 'disc', fill: INK, symbolSize: 0.09 }],
    ['oil_field', { symbol: 'derrick', fill: INK, symbolSize: 0.17 }],
  ]),
  terrainAliases: commonAliases(),

  grid: {
    mode: 'ticks',
    stroke: MUTED_INK,
    strokeWidth: 0.018,
    opacity: 0.6,
    showCoords: true,
    coordFont: SERIF,
    coordOpacity: 0.65,
  },

  typography: {
    titleFont: SERIF,
    labelFont: SERIF,
    labelHaloColor: IVORY,
    labelHaloWidth: 0.08,
    labelColor: INK,
    waterLabelColor: BLUE_INK,
    labelTracking: 0.08,
  },

  furniture: {
    showTitle: true,
    showCompass: true,
    titleStyle: 'cartouche',
    accentColor: '#8c231c',
  },
};
