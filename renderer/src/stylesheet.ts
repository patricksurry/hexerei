import { escapeXml } from './svg.js';

/**
 * Whatever could make a map load something, or hide that it does: a map from elsewhere must not
 * be able to call home when it is opened.
 */
const FORBIDDEN = /@import|@font-face|\b(?:url|src|image|image-set)\(|\\/i;

export interface ForbiddenCss {
  text: string;
  index: number;
}

/** The first thing in the CSS of a map or style pack that it may not use. */
export function findForbiddenCss(css: string): ForbiddenCss | undefined {
  const match = FORBIDDEN.exec(css);
  return match ? { text: match[0], index: match.index } : undefined;
}

/** The content of a `<style>` with these sheets in order, without those that are not allowed. */
export function stylesheet(sheets: readonly (string | undefined)[]): string {
  const allowed = sheets.filter((css) => css && !findForbiddenCss(css));
  // Escaped, it is the same text to an XML parser and, as the style is within an SVG, to an HTML one.
  return escapeXml(allowed.join('\n'));
}
