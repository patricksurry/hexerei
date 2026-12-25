import type { StrokeLayer, StylePack, TerrainVisualRecipe } from '../types.js';
import { commonAliases } from './aliases.js';

const SERIF = 'Georgia, "Times New Roman", serif';
const INK = '#3b2f26';
const SEPIA = '#6b5336';
const PARCHMENT = '#f5ecda';

const CITY: TerrainVisualRecipe = {
  symbol: 'buildings',
  fill: '#a5653f',
  stroke: '#3b2518',
  symbolSize: 0.34,
};

/** Pigment pooling toward the edge of a drying wash: a broad soft band and a narrow darker rim. */
function pooling(band: string, rim: string): StrokeLayer[] {
  return [
    { stroke: band, width: 0.2, opacity: 0.3 },
    { stroke: rim, width: 0.05, opacity: 0.3 },
  ];
}

/** Hand-drawn watercolor and ink: bleeding washes on grainy parchment. */
export const watercolorStyle: StylePack = {
  id: 'watercolor',
  name: 'Watercolor & Ink',
  seed: 11,

  substrate: {
    background: '#efe3c9',
    landFill: '#f2e8d1',
    landStroke: '#9e8762',
    paperGrainOpacity: 0.3,
    vignette: true,
    neatline: 'none',
  },

  geometry: {
    regionNoiseLowAmp: 0.18,
    regionNoiseMedAmp: 0.06,
    regionSmoothing: 1,
    hexPathRelaxation: 1,
    hexPathEdgeMargin: 0.22,
    hexPathMeanderAmp: 0.12,
    riverRelaxation: 1,
    riverMeanderAmp: 0.18,
    pointJitter: 0.14,
  },

  terrain: Object.fromEntries<TerrainVisualRecipe>([
    ['clear', {}],
    [
      'forest',
      {
        fill: '#8ab06c',
        opacity: 0.55,
        under: pooling('#6f9a54', '#5c8449'),
        bleed: true,
        outline: 'scalloped',
        pattern: 'canopy',
        patternStroke: '#7ba15f',
        scatterDensity: 1,
        glyph: 'shaded-canopy',
        glyphFills: ['#5c8445', '#4c7039', '#6c9150', '#628a49'],
        glyphStroke: '#2f4a22',
      },
    ],
    [
      'swamp',
      {
        fill: '#93b5a2',
        opacity: 0.55,
        under: pooling('#7ba38d', '#5f8c75'),
        bleed: true,
        pattern: 'marsh',
        patternStroke: '#5d8a86',
        scatterDensity: 0.4,
        glyph: 'reed',
        glyphStroke: '#4f6b3a',
      },
    ],
    [
      'water',
      {
        fill: '#8dbbd0',
        opacity: 0.75,
        under: pooling('#6ba3be', '#4f86a3'),
        bleed: true,
        pattern: 'waves',
        patternStroke: '#6a9db6',
      },
    ],
    [
      'hill',
      {
        fill: '#d8b878',
        opacity: 0.5,
        under: pooling('#c49f5e', '#a98345'),
        bleed: true,
        pattern: 'contours',
        patternStroke: '#b8935a',
      },
    ],
    [
      'mountain',
      {
        fill: '#b08d74',
        opacity: 0.6,
        under: pooling('#997359', '#7d5a42'),
        bleed: true,
        pattern: 'hachures',
        patternStroke: '#94755c',
        scatterDensity: 0.35,
        glyph: 'peak',
        glyphFills: ['#d9c6a8', '#cdb794'],
        glyphStroke: '#5d4a36',
      },
    ],
    [
      'fortification',
      {
        fill: '#a89880',
        opacity: 0.4,
        // Pigment collects in the corners of the trench, so its narrow edge is the darkest.
        under: [
          { stroke: '#94826a', width: 0.12, opacity: 0.3 },
          { stroke: '#6b5940', width: 0.045, opacity: 0.5 },
        ],
        bleed: true,
        outline: 'castellated',
        pattern: 'stipple',
        patternStroke: '#8d7b62',
      },
    ],
    [
      'road',
      {
        stroke: '#d4aa72',
        strokeWidth: 0.064,
        under: [{ stroke: '#5e432a', width: 0.11, opacity: 0.85 }],
      },
    ],
    ['trail', { stroke: '#7a5a3a', strokeWidth: 0.045, strokeDash: [0.14, 0.09] }],
    [
      'railroad',
      {
        stroke: INK,
        strokeWidth: 0.046,
        opacity: 0.9,
        sleepers: { spacing: 0.19, length: 0.17, width: 0.028 },
      },
    ],
    [
      'river',
      {
        stroke: '#3f7b9b',
        strokeWidth: 0.09,
        opacity: 0.45,
        under: [
          { stroke: '#8dbbd0', width: 0.32, opacity: 0.3 },
          { stroke: '#6ba3be', width: 0.23, opacity: 0.4 },
          { stroke: '#5592b0', width: 0.16, opacity: 0.5 },
        ],
        bleed: true,
        waterway: true,
        connectsTo: ['water'],
      },
    ],
    [
      'cliff',
      {
        stroke: '#6f5638',
        strokeWidth: 0.05,
        under: [{ stroke: '#a98555', width: 0.18, opacity: 0.3 }],
        bleed: true,
      },
    ],
    ['coastline', { stroke: '#4f86a3', strokeWidth: 0.05 }],
    ['city', CITY],
    ['major_city', { ...CITY, fill: '#9c4132', symbolSize: 0.5, major: true }],
    ['german_setup', { symbol: 'cross', fill: INK, opacity: 0.42, symbolSize: 0.15 }],
    ['soviet_setup', { symbol: 'star', fill: '#a83226', opacity: 0.45, symbolSize: 0.17 }],
    ['bridge', { symbol: 'bridge', fill: '#d4aa72', stroke: INK, symbolSize: 0.18 }],
    ['tower', { symbol: 'disc', fill: '#8a5a3c', stroke: INK, symbolSize: 0.12 }],
    ['oil_field', { symbol: 'derrick', fill: '#2e2620', stroke: INK, symbolSize: 0.2 }],
  ]),
  terrainAliases: commonAliases(),

  grid: {
    mode: 'full',
    stroke: SEPIA,
    strokeWidth: 0.018,
    opacity: 0.3,
    showCoords: true,
    coordFont: SERIF,
    coordOpacity: 0.6,
  },

  typography: {
    titleFont: SERIF,
    labelFont: SERIF,
    labelHaloColor: PARCHMENT,
    labelHaloWidth: 0.085,
    labelColor: '#2b1e12',
    waterLabelColor: '#234d66',
  },

  furniture: {
    showTitle: true,
    showCompass: true,
    titleStyle: 'cartouche',
    accentColor: '#b32d22',
  },
};
