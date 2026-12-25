import { type Attributes, element } from './svg.js';
import type { FillPattern, TerrainTexture, WorldRect } from './types.js';

/** Encodes anything that is not safe in an ID or a `url()`, keeping different names distinct. */
function toId(name: string): string {
  return name.replace(/[^\w-]/g, (char) => `_${char.charCodeAt(0).toString(16)}_`);
}

/** Collects the `<defs>` that the layers of one SVG turn out to need. */
export class SvgDefs {
  private readonly markup = new Map<string, string>();

  /** `prefix` keeps IDs apart when several maps are inlined in the same page. */
  constructor(private readonly prefix: string) {}

  /** Adds a definition unless it exists already, and returns its ID. */
  id(name: string, build: (id: string) => string): string {
    const id = toId(`${this.prefix}-${name}`);
    if (!this.markup.has(id)) this.markup.set(id, build(id));
    return id;
  }

  /** Adds a definition unless it exists already, and returns a `url(#...)` reference to it. */
  reference(name: string, build: (id: string) => string): string {
    return `url(#${this.id(name, build)})`;
  }

  toString(): string {
    return [...this.markup.values()].join('');
  }
}

/** Formats a small number, such as a noise frequency, without losing its leading digits. */
function precise(value: number): string {
  return String(Number(value.toPrecision(4)));
}

export function rectAttributes({ minX, minY, maxX, maxY }: WorldRect): Attributes {
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

// --- Filters and gradients --------------------------------------------------

// SVG noise is fixed in user space, so filtered strokes look the same however the map is cropped.

/** Extent for filtering single symbols. It must not be used on straight lines, which have no area. */
const AROUND_ELEMENT: Attributes = { x: '-20%', y: '-20%', width: '140%', height: '140%' };

function noiseFilter(id: string, extent: Attributes, primitives: string): string {
  return element('filter', { id, ...extent, 'color-interpolation-filters': 'sRGB' }, primitives);
}

function withinArea(area: WorldRect): Attributes {
  return { filterUnits: 'userSpaceOnUse', ...rectAttributes(area) };
}

function turbulence(baseFrequency: number, seed: number): string {
  return element('feTurbulence', {
    type: 'fractalNoise',
    baseFrequency: precise(baseFrequency),
    numOctaves: 3,
    seed,
    result: 'noise',
  });
}

/**
 * Pigment bleed: pushes the edges of washes around by low-frequency noise. The filter covers
 * `area`, or else just the surroundings of each filtered element.
 */
export function bleedFilter(id: string, hexSize: number, seed: number, area?: WorldRect): string {
  const displacement = element('feDisplacementMap', {
    in: 'SourceGraphic',
    in2: 'noise',
    scale: 0.14 * hexSize,
    xChannelSelector: 'R',
    yChannelSelector: 'G',
  });
  const extent = area ? withinArea(area) : AROUND_ELEMENT;
  return noiseFilter(id, extent, turbulence(1.54 / hexSize, seed) + displacement);
}

/** Paper grain: replaces whatever it is applied to by fine brown speckles. */
export function grainFilter(id: string, hexSize: number, seed: number, area: WorldRect): string {
  const speckles = element('feColorMatrix', {
    type: 'matrix',
    values: '0 0 0 0 0.42  0 0 0 0 0.32  0 0 0 0 0.18  2.4 0 0 0 -0.85',
  });
  return noiseFilter(id, withinArea(area), turbulence(24 / hexSize, seed) + speckles);
}

/** Darkens the paper toward the edges of `area`. */
export function vignetteGradient(id: string, color: string, area: WorldRect): string {
  const stop = (offset: string, opacity: number) =>
    element('stop', { offset, 'stop-color': color, 'stop-opacity': opacity });
  return element(
    'radialGradient',
    {
      id,
      gradientUnits: 'userSpaceOnUse',
      cx: (area.minX + area.maxX) / 2,
      cy: (area.minY + area.maxY) / 2,
      r: 0.6 * Math.hypot(area.maxX - area.minX, area.maxY - area.minY),
    },
    stop('45%', 0) + stop('80%', 0.14) + stop('100%', 0.38)
  );
}

// --- Patterns ---------------------------------------------------------------

interface VectorTile {
  /** Tile size as a fraction of hexSize. */
  size: number;
  angle: number;
  /** Strokes on a unit tile. */
  d: string;
  /** Line width relative to the other patterns (default 1). */
  weight?: number;
}

/** A dot, as a stroke too short to be seen without its round caps. */
function dot(x: number, y: number): string {
  return `M${x} ${y}h0.001`;
}

const VECTOR_TILES: Record<FillPattern, VectorTile> = {
  // Parallel lines with stipples between them.
  hatch: { size: 0.16, angle: 35, d: 'M0.2 0V1M0.7 0.4V0.5' },
  'cross-hatch': { size: 0.1, angle: 45, d: 'M0.5 0V1M0 0.5H1' },
  // Staggered tufts of reeds standing in broken lines of water, as on survey maps.
  marsh: {
    size: 0.46,
    angle: 0,
    d: 'M0.05 0.4H0.5M0.18 0.4L0.12 0.2M0.26 0.4V0.12M0.34 0.4L0.42 0.2M0.56 0.9H0.96M0.68 0.9L0.63 0.72M0.76 0.9V0.64M0.84 0.9L0.9 0.72M0.64 0.5H0.9M0.12 0.98H0.36',
  },
  // Tree crowns seen from above, each an open arc shaded to the lower right.
  canopy: {
    size: 0.44,
    angle: 0,
    d: 'M0.1 0.3A0.15 0.15 0 1 0 0.36 0.18M0.6 0.26A0.11 0.11 0 1 0 0.8 0.17M0.36 0.78A0.13 0.13 0 1 0 0.59 0.68M0.8 0.8A0.1 0.1 0 1 0 0.97 0.71',
  },
  waves: {
    size: 0.5,
    angle: 0,
    d: 'M0 0.25Q0.125 0.15 0.25 0.25T0.5 0.25T0.75 0.25T1 0.25M0.1 0.75Q0.2 0.67 0.3 0.75T0.5 0.75T0.7 0.75',
  },
  // Long, uneven lines that run on from tile to tile.
  contours: {
    size: 0.6,
    angle: -20,
    d: 'M0 0.2C0.3 0.05 0.5 0.4 1 0.2M0 0.52C0.35 0.4 0.6 0.72 1 0.52M0 0.85C0.25 0.7 0.7 1 1 0.85',
  },
  // Ranks of short strokes running down the slope, after Lehmann.
  hachures: {
    size: 0.4,
    angle: 12,
    d: 'M0.08 0.08L0.02 0.4M0.22 0.06L0.2 0.44M0.36 0.06L0.38 0.42M0.5 0.1L0.56 0.4M0.58 0.56L0.52 0.9M0.72 0.54L0.7 0.94M0.86 0.54L0.88 0.92M0.98 0.6L0.99 0.88',
  },
  // Earth thrown up from a digging.
  stipple: {
    size: 0.36,
    angle: 0,
    weight: 1.7,
    d: [dot(0.12, 0.16), dot(0.46, 0.08), dot(0.8, 0.26), dot(0.3, 0.42), dot(0.64, 0.5)]
      .concat([dot(0.1, 0.7), dot(0.44, 0.78), dot(0.9, 0.66), dot(0.72, 0.9)])
      .join(''),
  },
};

/** Line width of vector patterns, as a fraction of hexSize. */
const PATTERN_LINE_WIDTH = 0.02;

export function vectorPattern(
  id: string,
  pattern: FillPattern,
  stroke: string,
  hexSize: number
): string {
  const { size, angle, d, weight = 1 } = VECTOR_TILES[pattern];
  const tile = size * hexSize;
  return element(
    'pattern',
    {
      id,
      patternUnits: 'userSpaceOnUse',
      width: tile,
      height: tile,
      patternTransform: `rotate(${angle})`,
    },
    element('path', {
      d,
      transform: `scale(${formatTile(tile)})`,
      fill: 'none',
      stroke,
      'stroke-width': precise((weight * PATTERN_LINE_WIDTH) / size),
      'stroke-linecap': 'round',
    })
  );
}

function formatTile(tile: number): string {
  // Matches the rounding of the tile's width and height, so that no seams appear.
  return tile.toFixed(2);
}

/** A repeating bitmap. Tiles are fixed in world space, so adjacent regions match up. */
export function texturePattern(
  id: string,
  { href, scale }: TerrainTexture,
  defaultScale: number
): string {
  const size = { width: scale ?? defaultScale, height: scale ?? defaultScale };
  return element(
    'pattern',
    { id, patternUnits: 'userSpaceOnUse', ...size },
    element('image', { href, ...size, preserveAspectRatio: 'xMidYMid slice' })
  );
}
