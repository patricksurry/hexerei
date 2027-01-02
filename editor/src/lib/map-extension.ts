/**
 * The `extensions.hexerei` block of a `.hexmap.yaml`: which scan the map was traced from and where
 * it lies, and how the map is meant to look. Reading ignores bad values and says why. Writing
 * changes only the text of the values that differ, so comments, other tools' keys and formatting
 * stay as they were.
 */
import {
  type BuiltInStyleId,
  findForbiddenCss,
  type GridMode,
  type Point,
  type SheetMargin,
} from '@hexmap/renderer';
import {
  isAlias,
  isCollection,
  isMap,
  isNode,
  isPair,
  isScalar,
  isSeq,
  type Pair,
  parseDocument,
  stringify,
  type YAMLMap,
  type YAMLSeq,
} from 'yaml';
import {
  defaultKnobs,
  GRID_MODES,
  isEditorStyleId,
  type StyleKnobs,
  XRAY_STYLE_ID,
} from './styles';
import { type Range, rangeOf, stringValue } from './yaml-ast';
import { applyEdit, type TextEdit } from './yaml-mutations';

/** A hex, by its label on the map, and the pixel of its center on the scan. */
export interface AnchorRef {
  label: string;
  image: Point;
  /** Where its label is in the YAML, if it was read from there. */
  range?: Range;
}

export interface UnderlayHint {
  /** A path relative to the YAML file, or a bare file name. */
  image?: string;
  /** None, or the two that lock the scan to the map. */
  anchors: AnchorRef[];
}

export interface StyleHint {
  pack?: BuiltInStyleId;
  knobs: Partial<StyleKnobs>;
  css?: string;
  margin?: SheetMargin;
}

export interface MapExtension {
  underlay?: UnderlayHint;
  style: StyleHint;
  problems: { range: Range; message: string }[];
}

const BLOCK_PATH = ['extensions', 'hexerei'];
const ANCHOR_COUNT = 2;
const INDENT = 2;

type NumericKnob = Exclude<keyof StyleKnobs, 'gridMode'>;
const KNOB_KEYS: readonly [key: string, knob: NumericKnob][] = [
  ['region_noise', 'regionNoise'],
  ['path_relaxation', 'pathRelaxation'],
  ['river_meander', 'riverMeander'],
  ['seed', 'seed'],
];

function keyText(key: unknown): string {
  if (!isScalar(key)) return '';
  // An unquoted 0101 is a number to YAML; its source is the label.
  return typeof key.value === 'string' ? key.value : (key.source ?? String(key.value));
}

function pairAt(map: unknown, key: string): Pair | undefined {
  return isMap(map) ? map.items.find((pair) => keyText(pair.key) === key) : undefined;
}

/** The pairs along the path, as far as they exist. */
function pairsAlong(root: unknown, path: readonly string[]): Pair[] {
  const pairs: Pair[] = [];
  let node = root;
  for (const key of path) {
    const pair = pairAt(node, key);
    if (!pair) break;
    pairs.push(pair);
    node = pair.value;
  }
  return pairs;
}

// --- Reading ---------------------------------------------------------------

function isSheetMargin(value: unknown): value is SheetMargin {
  const isLength = (side: unknown) => typeof side === 'number' && side >= 0 && side < Infinity;
  return Array.isArray(value) && value.length === 4 && value.every(isLength);
}

class Reader {
  readonly problems: MapExtension['problems'] = [];

  constructor(private readonly source: string) {}

  private warn(node: unknown, message: string, range = rangeOf(node)): undefined {
    this.problems.push({ range, message });
    return undefined;
  }

  private margin(node: unknown): SheetMargin | undefined {
    const margin: unknown = isSeq(node) ? node.toJSON() : undefined;
    if (isSheetMargin(margin)) return margin;
    return this.warn(node, 'style.margin needs [top, right, bottom, left], in hundredths of a hex');
  }

  private css(node: unknown): string | undefined {
    const css = stringValue(node);
    if (css === undefined) return this.warn(node, 'style.css should be text');
    const forbidden = findForbiddenCss(css);
    if (!forbidden) return css;
    const { text } = forbidden;
    // The same text in the YAML, unless escapes there spell it differently.
    const [from, to] = rangeOf(node);
    const written = findForbiddenCss(this.source.slice(from, to));
    const start = from + (written?.index ?? 0);
    return this.warn(
      node,
      `CSS in a map may not use ${text}, so none of it is applied`,
      written?.text === text ? [start, start + text.length] : [from, to]
    );
  }

  private pixel(pair: Pair): AnchorRef | undefined {
    const label = keyText(pair.key);
    const items = isSeq(pair.value) ? pair.value.items : [];
    const [x, y] = items.map((item) => (isScalar(item) ? item.value : undefined));
    if (items.length === 2 && Number.isFinite(x) && Number.isFinite(y)) {
      return { label, image: { x: x as number, y: y as number }, range: rangeOf(pair.key) };
    }
    return this.warn(pair.key, 'An anchor needs the [x, y] pixel of its hex on the scan');
  }

  private anchors(pair: Pair | undefined): AnchorRef[] {
    if (!pair) return [];
    const pairs = isMap(pair.value) ? pair.value.items : [];
    if (pairs.length !== ANCHOR_COUNT) {
      this.warn(pair.key, 'Calibration needs exactly two anchors');
      return [];
    }
    const anchors = pairs.map((anchor) => this.pixel(anchor)).filter((a) => a !== undefined);
    return anchors.length === ANCHOR_COUNT ? anchors : [];
  }

  /** The value of a key that holds settings, if it is a map. */
  settings(map: unknown, key: string): unknown {
    const pair = pairAt(map, key);
    if (!pair || isMap(pair.value)) return pair?.value;
    return isNull(pair.value) ? undefined : this.warn(pair.key, `${key} should be a map`);
  }

  underlay(node: unknown): UnderlayHint | undefined {
    if (!isMap(node)) return undefined;
    const image = pairAt(node, 'image')?.value;
    return {
      image: isScalar(image) && image.value !== null ? String(image.value) : undefined,
      anchors: this.anchors(pairAt(node, 'anchors')),
    };
  }

  private sheet(node: unknown): Pick<StyleHint, 'css' | 'margin'> {
    const css = pairAt(node, 'css')?.value ?? null;
    const margin = pairAt(node, 'margin')?.value ?? null;
    return {
      css: isNull(css) ? undefined : this.css(css),
      margin: isNull(margin) ? undefined : this.margin(margin),
    };
  }

  style(node: unknown): StyleHint {
    const hint: StyleHint = { knobs: {}, ...this.sheet(node) };
    const scalar = (key: string) => {
      const value = pairAt(node, key)?.value;
      return isScalar(value) && value.value !== null ? value : undefined;
    };
    const pack = scalar('pack');
    if (pack) {
      const id = String(pack.value);
      if (isEditorStyleId(id) && id !== XRAY_STYLE_ID) hint.pack = id;
      else this.warn(pack, `Unknown style pack "${id}"`);
    }
    const grid = scalar('grid');
    if (grid) {
      if (GRID_MODES.includes(grid.value as GridMode)) hint.knobs.gridMode = grid.value as GridMode;
      else this.warn(grid, `Unknown grid "${String(grid.value)}"`);
    }
    for (const [key, knob] of KNOB_KEYS) {
      const value = scalar(key);
      if (!value) continue;
      if (Number.isFinite(value.value)) hint.knobs[knob] = value.value as number;
      else this.warn(value, `style.${key} must be a number`);
    }
    return hint;
  }
}

/** Reads the block from the contents of a parsed map and the text it was parsed from. */
export function readMapExtension(root: unknown, source: string): MapExtension {
  const reader = new Reader(source);
  const block = BLOCK_PATH.reduce((map, key) => reader.settings(map, key), root);
  return {
    underlay: reader.underlay(reader.settings(block, 'underlay')),
    style: reader.style(reader.settings(block, 'style')),
    problems: reader.problems,
  };
}

// --- Writing ---------------------------------------------------------------

type Leaf = string | number | readonly number[];
type Path = readonly string[];
/** Changes what is at the path in the text. */
type Edit = (text: string, path: Path) => string;

/** A scalar that also reads as one inside braces, where commas and brackets end it. */
function leafText(value: Leaf): string {
  if (Array.isArray(value)) return `[${value.join(', ')}]`;
  const text = stringify(value, { lineWidth: 0 }).trimEnd();
  return typeof value === 'string' && /[,[\]{}]/.test(value) ? JSON.stringify(value) : text;
}

/** Labels are quoted, or YAML would read them as numbers. */
function keyYaml(key: string): string {
  return /^[a-z]\w*$/.test(key) ? key : JSON.stringify(key);
}

function isNull(node: unknown): boolean {
  return node === null || (isScalar(node) && node.value === null);
}

function isBlock(node: unknown): node is YAMLMap | YAMLSeq {
  return isCollection(node) && !node.flow;
}

/** Where the text of a pair or node ends, leaving out comments and blank lines that follow it. */
function endOf(source: string, node: unknown): number {
  if (isPair(node)) {
    const [from, to] = rangeOf(node.value);
    return to > from ? endOf(source, node.value) : rangeOf(node.key)[1];
  }
  if (isBlock(node) && node.items.length > 0) return endOf(source, node.items.at(-1));
  const [from, to] = rangeOf(node);
  return from + source.slice(from, to).trimEnd().length;
}

/** The start of the line after the one with the offset, or the end of the text. */
function nextLine(source: string, offset: number): number {
  const newline = source.indexOf('\n', offset);
  return newline < 0 ? source.length : newline + 1;
}

function columnOf(source: string, offset: number): number {
  return offset - (source.lastIndexOf('\n', offset - 1) + 1);
}

/** `key: { key: value }`, for inside braces. */
function inBraces([key, ...rest]: Path, value: Leaf): string {
  const inner = rest.length > 0 ? `{ ${inBraces(rest, value)} }` : leafText(value);
  return `${keyYaml(key)}: ${inner}`;
}

/** Adds lines for the missing keys at the end of the last map on the path. */
function insertLines(
  source: string,
  root: YAMLMap,
  parent: Pair | undefined,
  missing: Path,
  value: Leaf
): TextEdit {
  const holder = parent ? parent.value : root;
  const sibling = isMap(holder) ? holder.items[0] : undefined;
  const column = sibling
    ? columnOf(source, rangeOf(sibling.key)[0])
    : columnOf(source, rangeOf(parent?.key)[0]) + INDENT;
  const lines = missing.map((key, i) => {
    const end = i === missing.length - 1 ? ` ${leafText(value)}` : '';
    return `${' '.repeat(column + i * INDENT)}${keyYaml(key)}:${end}\n`;
  });
  let at = nextLine(source, endOf(source, parent ?? root));
  if (!parent) {
    // After any last comments, but before the marker that ends the document.
    const marker = source.slice(at).search(/^\.\.\.(\s|$)/m);
    at = marker < 0 ? source.length : at + marker;
  }
  const before = at > 0 && source[at - 1] !== '\n' ? '\n' : '';
  return { from: at, to: at, insert: before + lines.join('') };
}

function replaceValue(source: string, pair: Pair, value: Leaf): TextEdit {
  const [from, to] = rangeOf(pair.value);
  const afterColon = source.indexOf(':', rangeOf(pair.key)[1]) + 1;
  if (to === from) return { from: afterColon, to: afterColon, insert: ` ${leafText(value)}` };
  const end = endOf(source, pair.value);
  // A block list may be no further in than its key, where a one-line value would not belong to it.
  return isBlock(pair.value)
    ? { from: afterColon, to: end, insert: ` ${leafText(value)}` }
    : { from, to: end, insert: leafText(value) };
}

function isInBraces(node: unknown): node is YAMLMap {
  return isMap(node) && node.flow === true;
}

function isEmpty(node: unknown): boolean {
  return isNull(node) || (isInBraces(node) && node.items.length === 0);
}

function insertInBraces(source: string, map: YAMLMap, missing: Path, value: Leaf): TextEdit {
  const at = endOf(source, map.items.at(-1));
  return { from: at, to: at, insert: `, ${inBraces(missing, value)}` };
}

/** Sets the value at the path; leaves the text alone where something else is in the way. */
function setAt(source: string, path: Path, value: Leaf): string {
  const root = parseDocument(source).contents;
  if (!isMap(root)) return source;
  const pairs = pairsAlong(root, path);
  const last = pairs.at(-1);
  if (last && pairs.length === path.length) {
    return hasValue(last.value, value)
      ? source
      : applyEdit(source, replaceValue(source, last, value));
  }
  const holder = last ? last.value : root;
  const missing = path.slice(pairs.length);
  const [from, to] = rangeOf(holder);
  if (isEmpty(holder) && to > from) {
    const around = pairs.length > 1 ? pairs[pairs.length - 2].value : root;
    if (isInBraces(around)) {
      return applyEdit(source, { from, to, insert: `{ ${inBraces(missing, value)} }` });
    }
    // With `{}` or `null` gone, the keys can follow on lines of their own.
    return setAt(applyEdit(source, { from, to, insert: '' }), path, value);
  }
  if (!(isMap(holder) || isNull(holder))) return source;
  return applyEdit(
    source,
    isInBraces(holder)
      ? insertInBraces(source, holder, missing, value)
      : insertLines(source, root, last, missing, value)
  );
}

function hasValue(node: unknown, value: Leaf): boolean {
  return isNode(node) && !isAlias(node) && JSON.stringify(node.toJSON()) === JSON.stringify(value);
}

/** Removes the key at the path, and any parent it leaves empty. */
function removeAt(source: string, path: Path): string {
  const root = parseDocument(source).contents;
  const pairs = pairsAlong(root, path);
  if (pairs.length < path.length) return source;
  const mapAround = (depth: number) => (depth > 0 ? pairs[depth - 1].value : root) as YAMLMap;
  let depth = pairs.length - 1;
  while (depth > 0 && mapAround(depth).items.length === 1) depth--;
  const pair = pairs[depth];
  const { flow, items } = mapAround(depth);
  const from = rangeOf(pair.key)[0];
  const to = endOf(source, pair);
  if (!flow) {
    const lineStart = from - columnOf(source, from);
    return applyEdit(source, { from: lineStart, to: nextLine(source, to), insert: '' });
  }
  const index = items.indexOf(pair);
  if (index > 0) {
    return applyEdit(source, { from: endOf(source, items[index - 1]), to, insert: '' });
  }
  const next = items[1];
  return applyEdit(source, { from, to: next ? rangeOf(next.key)[0] : to, insert: '' });
}

/** All that a node says, in a form to compare; undefined for what `skips` leaves out. */
function outline(node: unknown, path: string, skips: (node: unknown, path: string) => boolean) {
  const visit = (child: unknown, at: string): unknown => outline(child, at, skips);
  if (isMap(node)) {
    const entries = node.items
      .map(({ key, value }) => [keyText(key), visit(value, `${path}/${keyText(key)}`)])
      .filter(([, value]) => value !== undefined);
    return skips(entries.length > 0 ? node : null, path) ? undefined : [node.anchor, entries];
  }
  if (skips(node, path)) return undefined;
  if (isSeq(node)) return [node.anchor, node.items.map((item) => visit(item, `${path}/-`))];
  if (isAlias(node)) return `*${node.source}`;
  return isScalar(node) ? [node.anchor, node.source ?? node.value] : node;
}

/** All that the map says apart from the given keys of a section, to tell whether it changed. */
function outlineWithout(root: unknown, section: string, keys: Path): string {
  const parents = [...BLOCK_PATH, section].map(
    (_, i, path) => `/${path.slice(0, i + 1).join('/')}`
  );
  const owned = keys.map((key) => `${parents[parents.length - 1]}/${key}`);
  const skips = (node: unknown, path: string) =>
    owned.includes(path) || (isNull(node) && parents.includes(path));
  return JSON.stringify(outline(root, '', skips));
}

/**
 * Sets or, where undefined, removes each of a section's keys. Gives undefined rather than text in
 * which anything else has changed, or from which the section does not read back as meant.
 */
function writeSection(
  source: string,
  section: string,
  edits: readonly [key: string, edit: Edit][],
  isAsMeant: (written: MapExtension) => boolean
): string | undefined {
  const before = parseDocument(source);
  if (before.errors.length > 0) return undefined;
  const written = edits.reduce(
    (text, [key, edit]) => edit(text, [...BLOCK_PATH, section, key]),
    source
  );
  const after = parseDocument(written);
  const keys = edits.map(([key]) => key);
  const isSafe =
    after.errors.length === 0 &&
    outlineWithout(after.contents, section, keys) ===
      outlineWithout(before.contents, section, keys) &&
    isAsMeant(readMapExtension(after.contents, written));
  return isSafe ? written : undefined;
}

const setOrRemove = (value: Leaf | undefined) => (text: string, path: Path) =>
  value === undefined ? removeAt(text, path) : setAt(text, path, value);

const roundPixel = (pixel: number) => Math.round(pixel * 10) / 10;

function writeAnchors(source: string, path: Path, anchors: readonly AnchorRef[]): string {
  if (anchors.length === 0) return removeAt(source, path);
  const anchorsIn = (text: string) =>
    pairsAlong(parseDocument(text).contents, path)[path.length - 1]?.value;
  const start = isMap(anchorsIn(source)) ? source : removeAt(source, path);
  const text = anchors.reduce(
    (result, { label, image }) => setAt(result, [...path, label], [image.x, image.y]),
    start
  );
  const written = anchorsIn(text);
  const labels = isMap(written) ? written.items.map(({ key }) => keyText(key)) : [];
  return labels
    .filter((label) => !anchors.some((anchor) => anchor.label === label))
    .reduce((result, label) => removeAt(result, [...path, label]), text);
}

/** An underlay as text, whichever way round its anchors are. */
function underlayText(underlay: UnderlayHint | undefined): string {
  const anchors = (underlay?.anchors ?? []).map(({ label, image }) => [label, image.x, image.y]);
  return JSON.stringify([underlay?.image, anchors.map(String).sort()]);
}

/**
 * Records the scan and its anchors, or with undefined forgets them. Gives undefined if the YAML is
 * broken or laid out so that this cannot be done without changing something else.
 */
export function writeUnderlay(
  source: string,
  underlay: UnderlayHint | undefined
): string | undefined {
  const anchors = (underlay?.anchors ?? []).map(({ label, image }) => ({
    label,
    image: { x: roundPixel(image.x), y: roundPixel(image.y) },
  }));
  const meant = underlayText({ image: underlay?.image, anchors });
  return writeSection(
    source,
    'underlay',
    [
      ['image', setOrRemove(underlay?.image)],
      ['anchors', (text, path) => writeAnchors(text, path, anchors)],
    ],
    (written) => underlayText(written.underlay) === meant
  );
}

/** Records the style pack and those knobs that differ from its defaults; see `writeUnderlay`. */
export function writeStyle(
  source: string,
  pack: BuiltInStyleId,
  knobs: StyleKnobs
): string | undefined {
  const defaults = defaultKnobs(pack);
  const changed = <K extends keyof StyleKnobs>(knob: K) =>
    setOrRemove(knobs[knob] === defaults[knob] ? undefined : knobs[knob]);
  return writeSection(
    source,
    'style',
    [
      ['pack', setOrRemove(pack)],
      ['grid', changed('gridMode')],
      ...KNOB_KEYS.map(([key, knob]) => [key, changed(knob)] as [string, Edit]),
    ],
    ({ style }) => {
      const written = { ...defaults, ...style.knobs };
      const names = Object.keys(defaults) as (keyof StyleKnobs)[];
      return style.pack === pack && names.every((knob) => written[knob] === knobs[knob]);
    }
  );
}
