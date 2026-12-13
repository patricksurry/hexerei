import type { StylePack, TerrainVisualRecipe } from '../types.js';
import { commonAliases } from './aliases.js';

const SANS = 'system-ui, -apple-system, "Segoe UI", Helvetica, Arial, sans-serif';
const INK = '#222222';

const CITY: TerrainVisualRecipe = {
  symbol: 'block',
  fill: '#7a756c',
  stroke: INK,
  symbolSize: 0.24,
};

/** Classic operational wargame board: flat colors and crisp, high-contrast symbols. */
export const classicStyle: StylePack = {
  id: 'classic',
  name: 'Classic Operational',
  seed: 7,

  substrate: {
    background: '#d9cfb5',
    landFill: '#ebe3ca',
    landStroke: '#575145',
    paperGrainOpacity: 0,
    vignette: false,
    neatline: 'none',
  },

  geometry: {
    regionNoiseLowAmp: 0.12,
    regionNoiseMedAmp: 0.04,
    regionSmoothing: 1,
    hexPathRelaxation: 0.85,
    hexPathEdgeMargin: 0.26,
    riverRelaxation: 0.9,
    riverMeanderAmp: 0.1,
  },

  terrain: Object.fromEntries<TerrainVisualRecipe>([
    ['clear', {}],
    [
      'forest',
      {
        fill: '#9ab878',
        stroke: '#5b7a3f',
        strokeWidth: 0.036,
        scatterDensity: 0.8,
        glyph: 'canopy',
        glyphFills: ['#779954', '#6a8c48', '#82a45f'],
        glyphStroke: '#47632d',
      },
    ],
    [
      'swamp',
      {
        fill: '#c5cf9f',
        stroke: '#5f8f8a',
        strokeWidth: 0.03,
        pattern: 'marsh',
        scatterDensity: 0.3,
        glyph: 'reed',
        glyphStroke: '#4f6b3a',
      },
    ],
    ['water', { fill: '#8fc4de', stroke: '#2c6b96', strokeWidth: 0.045 }],
    ['hill', { fill: '#d2b98a', stroke: '#9a7a4a', strokeWidth: 0.03 }],
    [
      'mountain',
      {
        fill: '#b99d78',
        stroke: '#75593a',
        strokeWidth: 0.036,
        scatterDensity: 0.35,
        glyph: 'peak',
        glyphFills: ['#d8c4a4', '#cbb491'],
        glyphStroke: '#5a432b',
      },
    ],
    [
      'fortification',
      {
        fill: '#c2bdae',
        opacity: 0.8,
        stroke: '#857f70',
        strokeWidth: 0.03,
      },
    ],
    [
      'road',
      {
        stroke: '#d95843',
        strokeWidth: 0.068,
        under: [{ stroke: '#6b241c', width: 0.118 }],
      },
    ],
    ['trail', { stroke: '#8a4a33', strokeWidth: 0.05, strokeDash: [0.15, 0.09] }],
    [
      'railroad',
      {
        stroke: INK,
        strokeWidth: 0.088,
        over: [{ stroke: '#f5f2e8', width: 0.046, dash: [0.14, 0.14] }],
      },
    ],
    [
      'river',
      {
        stroke: '#2c6b96',
        strokeWidth: 0.14,
        over: [{ stroke: '#7ec0e6', width: 0.06 }],
        waterway: true,
      },
    ],
    ['cliff', { stroke: '#6b4a2b', strokeWidth: 0.09 }],
    ['coastline', { stroke: '#2c6b96', strokeWidth: 0.07 }],
    ['city', CITY],
    ['major_city', { ...CITY, fill: '#8c3c3c', symbolSize: 0.34, major: true }],
    ['german_setup', { symbol: 'cross', fill: '#2b2b2b', opacity: 0.58, symbolSize: 0.15 }],
    ['soviet_setup', { symbol: 'star', fill: '#c82820', opacity: 0.62, symbolSize: 0.17 }],
    ['bridge', { symbol: 'bridge', fill: '#f5f2e8', stroke: INK, symbolSize: 0.18 }],
    ['tower', { symbol: 'disc', fill: '#8c3c3c', stroke: INK, symbolSize: 0.12 }],
  ]),
  terrainAliases: commonAliases(),

  grid: {
    mode: 'full',
    stroke: '#575145',
    strokeWidth: 0.02,
    opacity: 0.5,
    showCoords: true,
    coordFont: SANS,
    coordOpacity: 0.75,
  },

  typography: {
    titleFont: SANS,
    labelFont: SANS,
    labelHaloColor: '#ffffff',
    labelHaloWidth: 0.08,
    labelColor: '#1a1a1a',
    waterLabelColor: '#1b4d70',
  },

  furniture: {
    showTitle: true,
    showCompass: false,
    titleStyle: 'banner',
    accentColor: '#e6392e',
  },
};
