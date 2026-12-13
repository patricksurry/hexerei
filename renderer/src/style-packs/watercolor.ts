import type { StylePack, TerrainVisualRecipe } from '../types.js';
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
    riverRelaxation: 1,
    riverMeanderAmp: 0.18,
  },

  terrain: Object.fromEntries<TerrainVisualRecipe>([
    ['clear', {}],
    [
      'forest',
      {
        fill: '#8ab06c',
        opacity: 0.55,
        stroke: '#54733f',
        strokeWidth: 0.025,
        under: [{ stroke: '#5c8449', width: 0.2, opacity: 0.28 }],
        bleed: true,
        scalloped: true,
        scatterDensity: 1,
        glyph: 'shaded-canopy',
        glyphFills: ['#5c8445', '#4c7039', '#6c9150', '#628a49'],
        glyphStroke: '#2f4a22',
      },
    ],
    [
      'swamp',
      {
        fill: '#a9b98a',
        opacity: 0.5,
        under: [{ stroke: '#7f9a86', width: 0.16, opacity: 0.3 }],
        bleed: true,
        scatterDensity: 0.5,
        glyph: 'reed',
        glyphStroke: '#5f6f45',
      },
    ],
    [
      'water',
      {
        fill: '#8dbbd0',
        opacity: 0.75,
        stroke: '#4f86a3',
        strokeWidth: 0.03,
        under: [{ stroke: '#5b93b0', width: 0.22, opacity: 0.35 }],
        bleed: true,
      },
    ],
    [
      'hill',
      {
        fill: '#d0b384',
        opacity: 0.5,
        under: [{ stroke: '#a98555', width: 0.18, opacity: 0.25 }],
        bleed: true,
      },
    ],
    [
      'mountain',
      {
        fill: '#b79c7c',
        opacity: 0.5,
        under: [{ stroke: '#8a6d4d', width: 0.2, opacity: 0.28 }],
        bleed: true,
        scatterDensity: 0.35,
        glyph: 'peak',
        glyphFills: ['#d9c6a8', '#cdb794'],
        glyphStroke: '#5d4a36',
      },
    ],
    [
      'fortification',
      {
        fill: '#a89e8c',
        opacity: 0.32,
        stroke: '#6b6254',
        strokeWidth: 0.032,
        strokeDash: [0.11, 0.07],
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
        stroke: '#367091',
        strokeWidth: 0.115,
        opacity: 0.85,
        under: [{ stroke: '#6aa3bd', width: 0.27, opacity: 0.32 }],
        over: [{ stroke: '#cbe6f2', width: 0.03, opacity: 0.75, dash: [0.36, 0.23], fine: true }],
        bleed: true,
        waterway: true,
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
