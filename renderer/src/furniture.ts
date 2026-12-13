import { compassRose } from './glyphs.js';
import { grow, type RenderContext } from './render-context.js';
import { type Attributes, element, linePath, textElement } from './svg.js';
import { rectAttributes } from './svg-defs.js';
import type { NeatlineStyle, Point, WorldRect } from './types.js';

// Sizes are fractions of hexSize.
const TITLE_SIZE = 0.58;
const SUBTITLE_SIZE = 0.27;
const COMPASS_RADIUS = 0.5;

/** Lines of the neatline border: inset from the edge of the sheet, and width. */
const NEATLINES: Record<NeatlineStyle, [inset: number, width: number][]> = {
  none: [],
  single: [[0.3, 0.035]],
  double: [
    [0.26, 0.05],
    [0.38, 0.016],
  ],
};

const BANNER_FILL = '#2c2a26';
const BANNER_TEXT = '#f5efe0';

/** Average width of a character relative to the font size, erring on the wide side. */
const CHARACTER_WIDTH = 0.72;

interface Lettering {
  size: number;
  tracking?: number;
  attributes: Attributes;
}

/** One line of text, shrunk if it would otherwise be wider than `maxWidth`. */
function fittedText(text: string, at: Point, maxWidth: number, lettering: Lettering): string {
  const { size, tracking = 0, attributes } = lettering;
  const fittingSize = maxWidth / (text.length * (CHARACTER_WIDTH + tracking) || 1);
  const fontSize = Math.min(size, fittingSize);
  return textElement(
    { ...at, 'font-size': fontSize, 'letter-spacing': tracking * fontSize, ...attributes },
    text
  );
}

function neatline({ style, sheet, hexSize }: RenderContext): string {
  return NEATLINES[style.substrate.neatline ?? 'none']
    .map(([inset, width]) =>
      element('rect', {
        ...rectAttributes(grow(sheet, -inset * hexSize)),
        fill: 'none',
        stroke: style.typography.labelColor,
        'stroke-width': width * hexSize,
      })
    )
    .join('');
}

/** Title and credits centered on the paper, above a rule. */
function cartouche(title: string, header: WorldRect, ctx: RenderContext): string {
  const { graph, style, hexSize } = ctx;
  const { titleFont, labelColor } = style.typography;
  const x = (header.minX + header.maxX) / 2;
  // Stay clear of the compass, and symmetrical, on either side.
  const maxWidth = header.maxX - header.minX - 5 * hexSize;
  const font = { 'font-family': titleFont, fill: labelColor, 'text-anchor': 'middle' };
  const ruleY = header.maxY + 0.16 * hexSize;
  const ruleReach = Math.min(0.3 * maxWidth, 4 * hexSize);
  return (
    fittedText(title.toUpperCase(), { x, y: header.maxY - 0.46 * hexSize }, maxWidth, {
      size: TITLE_SIZE * hexSize,
      tracking: 0.12,
      attributes: { ...font, 'font-weight': 'bold' },
    }) +
    fittedText(graph.subtitle ?? '', { x, y: header.maxY - 0.04 * hexSize }, maxWidth, {
      size: SUBTITLE_SIZE * hexSize,
      attributes: { ...font, 'font-style': 'italic', opacity: 0.8 },
    }) +
    element('path', {
      d: linePath({ x: x - ruleReach, y: ruleY }, { x: x + ruleReach, y: ruleY }),
      stroke: labelColor,
      'stroke-width': 0.018 * hexSize,
      opacity: 0.6,
    })
  );
}

/** Title and credits at either end of a dark bar across the sheet. */
function banner(title: string, header: WorldRect, ctx: RenderContext): string {
  const { graph, style, hexSize } = ctx;
  const bar = {
    minX: graph.bounds.minX,
    minY: header.minY + 0.45 * hexSize,
    maxX: graph.bounds.maxX,
    maxY: header.maxY + 0.05 * hexSize,
  };
  const middle = (bar.minY + bar.maxY) / 2;
  const padding = 0.45 * hexSize;
  const width = bar.maxX - bar.minX - 2 * padding;
  const font = { 'font-family': style.typography.titleFont, fill: BANNER_TEXT };
  return (
    element('rect', { ...rectAttributes(bar), rx: 0.09 * hexSize, fill: BANNER_FILL }) +
    fittedText(
      title.toUpperCase(),
      { x: bar.minX + padding, y: middle + 0.17 * hexSize },
      0.58 * width,
      {
        size: 0.5 * hexSize,
        tracking: 0.07,
        attributes: { ...font, 'font-weight': 800 },
      }
    ) +
    fittedText(
      graph.subtitle ?? '',
      { x: bar.maxX - padding, y: middle + 0.09 * hexSize },
      0.4 * width,
      {
        size: SUBTITLE_SIZE * hexSize,
        attributes: { ...font, 'text-anchor': 'end', opacity: 0.8 },
      }
    )
  );
}

function compass(header: WorldRect, { graph, style, hexSize }: RenderContext): string {
  const center = {
    x: header.maxX - 1.45 * hexSize,
    y: header.maxY - 0.35 * hexSize,
  };
  return compassRose(center, COMPASS_RADIUS * hexSize, graph.bearing, {
    ink: style.typography.labelColor,
    accent: style.furniture.accentColor,
    font: style.typography.titleFont,
  });
}

/** The neatline border, title and compass around the map. */
export function renderFurniture(ctx: RenderContext): string {
  const { graph, style, sheet, header, isVisible } = ctx;
  const { showTitle, showCompass, titleStyle } = style.furniture;
  const cornersOf = ({ minX, minY, maxX, maxY }: WorldRect): Point[] => [
    { x: minX, y: minY },
    { x: maxX, y: maxY },
  ];
  const parts = isVisible(...cornersOf(sheet)) ? [neatline(ctx)] : [];
  if (header && isVisible(...cornersOf(header))) {
    const drawTitle = titleStyle === 'banner' ? banner : cartouche;
    if (showTitle && graph.title) parts.push(drawTitle(graph.title, header, ctx));
    if (showCompass) parts.push(compass(header, ctx));
  }
  return parts.join('');
}
