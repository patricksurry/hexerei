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

  /** Adds a definition unless it exists already, and returns a `url(#...)` reference to it. */
  reference(name: string, build: (id: string) => string): string {
    const id = toId(`${this.prefix}-${name}`);
    if (!this.markup.has(id)) this.markup.set(id, build(id));
    return `url(#${id})`;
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
}

const VECTOR_TILES: Record<FillPattern, VectorTile> = {
  // Parallel lines with stipples between them.
  hatch: { size: 0.16, angle: 35, d: 'M0.2 0V1M0.7 0.4V0.5' },
  'cross-hatch': { size: 0.1, angle: 45, d: 'M0.5 0V1M0 0.5H1' },
  // Staggered dashes, as on survey maps.
  marsh: { size: 0.4, angle: 0, d: 'M0.05 0.25H0.45M0.55 0.75H0.95' },
};

/** Line width of vector patterns, as a fraction of hexSize. */
const PATTERN_LINE_WIDTH = 0.02;

export function vectorPattern(
  id: string,
  pattern: FillPattern,
  stroke: string,
  hexSize: number
): string {
  const { size, angle, d } = VECTOR_TILES[pattern];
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
      'stroke-width': precise(PATTERN_LINE_WIDTH / size),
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
