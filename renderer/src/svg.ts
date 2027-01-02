import type { Point } from './types.js';

/** Attributes of an SVG element; undefined ones are left out. */
export type Attributes = Record<string, string | number | undefined>;

const ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
};

/** Characters that XML 1.0 forbids even when escaped, such as most control characters. */
const FORBIDDEN = /[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu;

/** Turns arbitrary text into markup that shows it literally. */
export function escapeXml(text: string): string {
  return text.replace(FORBIDDEN, '').replace(/[&<>"]/g, (char) => ENTITIES[char]);
}

/** Formats a number compactly; a hundredth of a unit is invisible at any sensible scale. */
export function formatNumber(value: number): string {
  return String(Number(value.toFixed(2)));
}

/** Formats a factor, such as a scale, without the rounding that suits positions. */
export function formatFactor(value: number): string {
  return String(Number(value.toPrecision(7)));
}

function formatPosition({ x, y }: Point): string {
  return `${formatNumber(x)} ${formatNumber(y)}`;
}

/** Path data of a straight line. */
export function linePath(from: Point, to: Point): string {
  return `M${formatPosition(from)}L${formatPosition(to)}`;
}

/** Path data of a polyline whose corners are rounded off between the middles of its sides. */
export function smoothPath(points: Point[]): string {
  const middle = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const corners = points.slice(1, -1);
  const rounded = corners.map(
    (corner, i) => `Q${formatPosition(corner)} ${formatPosition(middle(corner, points[i + 2]))}`
  );
  const lead = corners.length > 0 ? `L${formatPosition(middle(points[0], points[1]))}` : '';
  return `M${formatPosition(points[0])}${lead}${rounded.join('')}L${formatPosition(points[points.length - 1])}`;
}

/** Path data of a closed ring with straight sides. */
export function polygonPath(ring: Point[]): string {
  return `M${ring.map(formatPosition).join('L')}Z`;
}

function formatAttributes(attributes: Attributes): string {
  return Object.entries(attributes)
    .flatMap(([name, value]) => {
      if (value === undefined) return [];
      const text = typeof value === 'number' ? formatNumber(value) : escapeXml(value);
      return ` ${name}="${text}"`;
    })
    .join('');
}

/**
 * An SVG element with escaped attributes. `content` is markup; an element whose content turns out
 * to be empty, such as a layer without features, is omitted altogether.
 */
export function element(name: string, attributes: Attributes, content?: string): string {
  if (content === '') return '';
  const opening = `<${name}${formatAttributes(attributes)}`;
  return content === undefined ? `${opening}/>` : `${opening}>${content}</${name}>`;
}

/** A `<text>` element showing `text` literally. */
export function textElement(attributes: Attributes, text: string): string {
  return element('text', attributes, escapeXml(text));
}
