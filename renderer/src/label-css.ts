/**
 * What CSS can reach in a rendered map: the classes of its names and symbols, the unit in which they
 * are placed, and the rules by which they are placed and hidden unless other CSS says otherwise.
 * See docs/label-css-design.md.
 */
import type { Point, ResolvedDetailLevel } from './types.js';

/** What a class says about a feature. */
type ClassPrefix = 'terrain' | 'tag' | 'hex' | 'id';

/** Which part of a feature a group draws. */
export type FeaturePart = 'label' | 'symbol';

/** How important a name is: the first rank is shown at every zoom, the last only close up. */
export type LabelRank = 1 | 2 | 3;

/** Names are this much larger on an overview, so that the few on it can still be read. */
export const OVERVIEW_LABEL_SCALE = 2;

/** World units per CSS pixel: a hex is 100 of them from flat side to flat side. */
export function cssUnit(hexSize: number): number {
  return (Math.sqrt(3) * hexSize) / 100;
}

/** A class name for a name from the map, with `-` for anything that a selector would trip over. */
export function classToken(prefix: ClassPrefix, name: string): string {
  return `${prefix}-${name.replace(/[^\p{L}\p{N}_-]/gu, '-')}`;
}

export function rankClass(rank: LabelRank): string {
  return `rank-${rank}`;
}

export function zoomClass(level: ResolvedDetailLevel): string {
  return `zoom-${level}`;
}

/** Marks a name that bends along a line of hexes. */
export const CURVED_CLASS = 'curved';

const OVERVIEW = `.${zoomClass('overview')}`;
const OPERATIONAL = `.${zoomClass('operational')}`;

/** A curve would grow along with its name, so curved names are lettered larger instead. */
export const ZOOM_CSS = [
  `${OVERVIEW} .label{scale:${OVERVIEW_LABEL_SCALE}}`,
  `${OVERVIEW} .label.${CURVED_CLASS}{scale:none}`,
  `${OVERVIEW} .rank-2,${OVERVIEW} .rank-3,${OPERATIONAL} .rank-3{display:none}`,
].join('');

/**
 * Collects where names stand by default, as one rule for each distinct offset. They are rules
 * rather than attributes because some viewers let a `transform` attribute beat any rule.
 */
export class DefaultPositions {
  private readonly rules = new Map<string, string>();

  /** The class that moves a name by an offset in CSS pixels, if it has to move at all. */
  classFor({ x, y }: Point): string | undefined {
    // Adding zero turns -0 into 0.
    const [dx, dy] = [Math.round(x) + 0, Math.round(y) + 0];
    if (dx === 0 && dy === 0) return undefined;
    const name = `at_${dx}_${dy}`;
    this.rules.set(name, `.label.${name}{transform:translate(${dx}px,${dy}px)}`);
    return name;
  }

  toString(): string {
    return [...this.rules.values()].join('');
  }
}
