import { createRng, hashString } from './prng.js';
import { type Attributes, element, linePath, polygonPath } from './svg.js';
import type { Point, PointSymbol, ScatterGlyph, TerrainVisualRecipe } from './types.js';

const DEFAULT_INK = '#333333';

function shifted({ x, y }: Point, dx: number, dy: number): Point {
  return { x: x + dx, y: y + dy };
}

/** Positions around `at`, in multiples of `scale`. */
function localFrame(at: Point, scale: number): (dx: number, dy: number) => Point {
  return (dx, dy) => shifted(at, dx * scale, dy * scale);
}

function circle(center: Point, radius: number, attributes: Attributes): string {
  return element('circle', { cx: center.x, cy: center.y, r: radius, ...attributes });
}

function polyline(points: Point[]): string {
  return points
    .slice(1)
    .map((to, i) => linePath(points[i], to))
    .join('');
}

// --- Scatter ----------------------------------------------------------------

interface ScatterMark {
  at: Point;
  /** Nominal radius in world units. */
  radius: number;
  fill: string;
  stroke: string;
}

function canopy({ at, radius, fill, stroke }: ScatterMark): string {
  return circle(at, radius, { fill, stroke, 'stroke-width': 0.12 * radius });
}

/** A crown lit from the upper left, with a soft shadow to the lower right. */
function shadedCanopy({ at, radius, fill, stroke }: ScatterMark): string {
  const p = localFrame(at, radius);
  return (
    circle(p(0.28, 0.32), 0.98 * radius, { fill: stroke, opacity: 0.22 }) +
    circle(at, radius, { fill, stroke, 'stroke-width': 0.1 * radius, opacity: 0.88 }) +
    circle(p(-0.27, -0.27), 0.44 * radius, { fill: '#ffffff', opacity: 0.24 })
  );
}

/** A two-tiered fir with a trunk, shaded on its right like a woodcut. */
function conifer({ at, radius, fill, stroke }: ScatterMark): string {
  const p = localFrame(at, radius);
  const right = [p(0.55, -0.3), p(0.28, -0.3), p(0.8, 0.7)];
  const left = [p(-0.8, 0.7), p(-0.28, -0.3), p(-0.55, -0.3)];
  const shading = [
    linePath(p(0.12, -0.75), p(0.12, 0.6)),
    linePath(p(0.34, -0.1), p(0.34, 0.6)),
    linePath(p(0, 0.7), p(0, 1.15)),
  ];
  const ink = { stroke, 'stroke-width': 0.13 * radius };
  return (
    element('path', { d: polygonPath([p(0, -1.3), ...right, ...left]), fill, ...ink }) +
    element('path', { d: shading.join(''), fill: 'none', ...ink })
  );
}

function reed({ at, radius, stroke }: ScatterMark): string {
  const p = localFrame(at, radius);
  const blades = [
    linePath(at, p(0, -1.2)),
    linePath(at, p(-0.6, -0.9)),
    linePath(at, p(0.6, -0.9)),
    linePath(p(-0.9, 0), p(0.9, 0)),
  ];
  const ink = { stroke, 'stroke-width': 0.16 * radius, 'stroke-linecap': 'round' };
  return element('path', { d: blades.join(''), fill: 'none', ...ink });
}

/** A summit with its right flank in shadow. */
function peak({ at, radius, fill, stroke }: ScatterMark): string {
  const p = localFrame(at, radius);
  const top = p(0, -1.3);
  const right = p(1.5, 0.9);
  const ink = { stroke, 'stroke-width': 0.14 * radius, 'stroke-linejoin': 'round' };
  const shadow = polygonPath([top, right, p(0.35, 0.9), p(0.1, -0.1)]);
  return (
    element('path', { d: polygonPath([p(-1.5, 0.9), top, right]), fill, ...ink }) +
    element('path', { d: shadow, fill: stroke, opacity: 0.4 })
  );
}

const SCATTER_GLYPHS: Record<ScatterGlyph, (mark: ScatterMark) => string> = {
  canopy,
  'shaded-canopy': shadedCanopy,
  conifer,
  reed,
  peak,
};

/** One tree, reed or peak; `variation` in [0, 1) picks its tone. */
export function scatterGlyph(
  recipe: TerrainVisualRecipe,
  at: Point,
  radius: number,
  variation: number
): string {
  const tones = recipe.glyphFills ?? [];
  const fill = tones[Math.floor(variation * tones.length)] ?? recipe.fill ?? 'none';
  const stroke = recipe.glyphStroke ?? recipe.stroke ?? DEFAULT_INK;
  return SCATTER_GLYPHS[recipe.glyph ?? 'canopy']({ at, radius, fill, stroke });
}

// --- Point symbols ----------------------------------------------------------

interface SymbolMark {
  at: Point;
  radius: number;
  hexSize: number;
  fill: string;
  stroke?: string;
  opacity?: number;
  /** Keys the random arrangement of the symbol's parts. */
  seed: string;
}

export function starGlyph(center: Point, radius: number, attributes: Attributes): string {
  const p = localFrame(center, radius);
  const ring = Array.from({ length: 10 }, (_, i) => {
    const angle = (i * Math.PI) / 5;
    const reach = i % 2 === 0 ? 1 : 0.42;
    return p(Math.sin(angle) * reach, -Math.cos(angle) * reach);
  });
  return element('path', { d: polygonPath(ring), ...attributes });
}

/** A house seen from above: two roof slopes, one in shadow, on either side of a ridge. */
function pitchedRoof(at: Point, length: number, angle: number, mark: SymbolMark): string {
  const along = { x: (Math.cos(angle) * length) / 2, y: (Math.sin(angle) * length) / 2 };
  const corner = (u: number, v: number) =>
    shifted(at, u * along.x - v * along.y, u * along.y + v * along.x);
  const ink = mark.stroke ?? DEFAULT_INK;
  const walls = [corner(-1, -0.72), corner(1, -0.72), corner(1, 0.72), corner(-1, 0.72)];
  const shadedSlope = [corner(-1, 0), corner(1, 0), corner(1, 0.72), corner(-1, 0.72)];
  return (
    element('path', {
      d: polygonPath(walls),
      fill: mark.fill,
      stroke: ink,
      'stroke-width': 0.12 * length,
      'stroke-linejoin': 'round',
    }) + element('path', { d: polygonPath(shadedSlope), fill: ink, opacity: 0.35 })
  );
}

/** Number of houses in a settlement whose radius is a whole hexSize. */
const HOUSE_DENSITY = 24;
/** Share of the houses that stand around the center rather than on the outskirts. */
const INNER_SHARE = 0.3;

/** Houses scattered in two loose rings; their size is fixed, so larger places have more. */
function buildings(mark: SymbolMark): string {
  const { at, radius, hexSize, seed } = mark;
  const random = createRng(hashString(seed));
  const count = Math.round((HOUSE_DENSITY * radius) / hexSize);
  const innerCount = Math.round(INNER_SHARE * count);
  const houses = Array.from({ length: count }, (_, i) => {
    const isInner = i < innerCount;
    const turn = isInner ? i / innerCount : (i - innerCount) / (count - innerCount);
    const angle = 2 * Math.PI * turn + 0.5 * random();
    const distance = radius * (isInner ? 0.32 : 0.85) * (0.85 + 0.3 * random());
    const site = shifted(at, Math.cos(angle) * distance, Math.sin(angle) * distance);
    const length = hexSize * (0.13 + 0.06 * random());
    return pitchedRoof(site, length, Math.PI * random(), mark);
  });
  return houses.join('');
}

function disc({ at, radius, fill, stroke, opacity }: SymbolMark): string {
  return circle(at, radius, { fill, stroke, 'stroke-width': stroke && 0.14 * radius, opacity });
}

/** A built-up area divided by streets. */
function block({ at, radius, fill, stroke, opacity }: SymbolMark): string {
  const p = localFrame(at, radius);
  const size = { x: at.x - radius, y: at.y - 0.78 * radius };
  const rect = { ...size, width: 2 * radius, height: 1.56 * radius, rx: 0.12 * radius };
  const streets = [
    linePath(p(-1, 0.1), p(1, 0.1)),
    linePath(p(-0.3, -0.78), p(-0.3, 0.78)),
    linePath(p(0.4, -0.78), p(0.4, 0.78)),
  ];
  const paving = { stroke: '#ffffff', 'stroke-width': 0.1 * radius, opacity: 0.4 };
  return (
    element('rect', { ...rect, fill, opacity }) +
    element('path', { d: streets.join(''), ...paving }) +
    element('rect', { ...rect, fill: 'none', stroke, 'stroke-width': 0.12 * radius })
  );
}

/** Concentric rings around a surveyor's station mark. */
function survey({ at, radius, fill, stroke = fill }: SymbolMark): string {
  const ring = (share: number, width: number) =>
    circle(at, share * radius, { fill: '#ffffff', stroke, 'stroke-width': width * radius });
  return ring(1, 0.16) + ring(0.7, 0.08) + circle(at, 0.38 * radius, { fill });
}

function cross({ at, radius, fill, stroke, opacity }: SymbolMark): string {
  const p = localFrame(at, radius);
  const arm = 0.34;
  const ring = [
    ...[p(-arm, -1), p(arm, -1), p(arm, -arm), p(1, -arm)],
    ...[p(1, arm), p(arm, arm), p(arm, 1), p(-arm, 1)],
    ...[p(-arm, arm), p(-1, arm), p(-1, -arm), p(-arm, -arm)],
  ];
  return element('path', { d: polygonPath(ring), fill, stroke, opacity });
}

function star({ at, radius, fill, stroke, opacity }: SymbolMark): string {
  return starGlyph(at, radius, { fill, stroke, opacity });
}

/** A deck between two parapets with splayed ends. */
function bridge({ at, radius, fill, stroke = DEFAULT_INK }: SymbolMark): string {
  const p = localFrame(at, radius);
  const parapet = (side: number) =>
    polyline([p(-1, 0.7 * side), p(-0.75, 0.45 * side), p(0.75, 0.45 * side), p(1, 0.7 * side)]);
  const deck = [p(-0.9, -0.45), p(0.9, -0.45), p(0.9, 0.45), p(-0.9, 0.45)];
  const ink = { stroke, 'stroke-width': 0.16 * radius };
  return (
    element('path', { d: polygonPath(deck), fill }) +
    element('path', { d: parapet(-1) + parapet(1), fill: 'none', ...ink })
  );
}

/** An oil derrick: a tapering lattice tower standing on a dark pool. */
function derrick({ at, radius, fill, stroke = fill, opacity }: SymbolMark): string {
  const p = localFrame(at, radius);
  const height = [1, 0.35, -0.3, -0.85];
  const halfWidth = (y: number) => 0.18 + 0.3 * ((y + 1) / 2);
  const legs = [polyline([p(-0.48, 1), p(-0.12, -1)]), polyline([p(0.48, 1), p(0.12, -1)])];
  const bars = height.map((y) => linePath(p(-halfWidth(y), y), p(halfWidth(y), y)));
  const braces = height
    .slice(1)
    .map((y, i) => linePath(p(-halfWidth(height[i]), height[i]), p(halfWidth(y), y)));
  const ink = { stroke, 'stroke-width': 0.13 * radius, 'stroke-linecap': 'round' };
  return element(
    'g',
    { 'data-part': 'derrick', opacity },
    element('ellipse', { cx: at.x, cy: p(0, 1).y, rx: 0.7 * radius, ry: 0.2 * radius, fill }) +
      element('path', { d: [...legs, ...bars, ...braces].join(''), fill: 'none', ...ink }) +
      element('path', { d: polygonPath([p(-0.2, -1.12), p(0.2, -1.12), p(0, -1.35)]), fill })
  );
}

const POINT_SYMBOLS: Record<PointSymbol, (mark: SymbolMark) => string> = {
  buildings,
  block,
  survey,
  cross,
  star,
  disc,
  bridge,
  derrick,
};

const DEFAULT_SYMBOL_SIZE = 0.16;

export function symbolRadius({ symbolSize }: TerrainVisualRecipe, hexSize: number): number {
  return (symbolSize ?? DEFAULT_SYMBOL_SIZE) * hexSize;
}

/** The symbol of a settlement, badge or vertex feature, arranged by `seed`. */
export function pointSymbol(
  symbol: PointSymbol,
  recipe: TerrainVisualRecipe,
  at: Point,
  hexSize: number,
  seed: string
): string {
  const { fill, stroke, opacity } = recipe;
  return POINT_SYMBOLS[symbol]({
    at,
    radius: symbolRadius(recipe, hexSize),
    hexSize,
    fill: fill ?? stroke ?? DEFAULT_INK,
    stroke,
    opacity,
    seed,
  });
}

// --- Compass ----------------------------------------------------------------

/** A compass rose turned clockwise by `bearing` degrees. */
export function compassRose(
  center: Point,
  radius: number,
  bearing: number,
  colors: { ink: string; accent: string; font: string }
): string {
  const { ink, accent, font } = colors;
  const origin = { x: 0, y: 0 };
  const p = localFrame(origin, radius);
  const needle = (tip: Point, side: Point, attributes: Attributes) =>
    element('path', { d: polygonPath([tip, side, origin]), ...attributes });
  const outline = { fill: 'none', stroke: ink, 'stroke-width': 0.03 * radius };
  const minor = [p(0.85, 0), p(0, 0.85), p(-0.85, 0)].flatMap((tip, i) => [
    needle(tip, [p(0.12, 0.12), p(-0.12, 0.12), p(-0.12, -0.12)][i], { ...outline, fill: ink }),
    needle(tip, [p(0.12, -0.12), p(0.12, 0.12), p(-0.12, 0.12)][i], outline),
  ]);
  const letter = element(
    'text',
    {
      ...{ x: 0, y: -1.08 * radius, 'text-anchor': 'middle', fill: ink },
      ...{ 'font-family': font, 'font-size': 0.42 * radius, 'font-weight': 'bold' },
    },
    'N'
  );
  return element(
    'g',
    {
      'data-part': 'compass',
      transform: `translate(${center.x.toFixed(2)} ${center.y.toFixed(2)}) rotate(${bearing})`,
    },
    circle(origin, 0.66 * radius, outline) +
      circle(origin, 0.56 * radius, { ...outline, 'stroke-dasharray': 0.08 * radius }) +
      minor.join('') +
      needle(p(0, -1), p(0.14, -0.14), { fill: accent }) +
      needle(p(0, -1), p(-0.14, -0.14), { fill: ink }) +
      letter
  );
}
