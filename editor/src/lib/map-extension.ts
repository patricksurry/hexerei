/**
 * The `extensions.hexerei` block of a `.hexmap.yaml`: which scan the map was traced from and where
 * it lies, and how the map is meant to look. Reading ignores bad values and says why. Writing
 * changes only the text of the values that differ, so comments, other tools' keys and formatting
 * stay as they were.
 */
import type { BuiltInStyleId, GridMode, Point } from '@hexmap/renderer';
import { isMap, isScalar, isSeq, type Node, type Pair, parseDocument, stringify } from 'yaml';
import {
  defaultKnobs,
  GRID_MODES,
  isEditorStyleId,
  type StyleKnobs,
  XRAY_STYLE_ID,
} from './styles';
import { type Range, rangeOf } from './yaml-ast';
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

class Reader {
  readonly problems: MapExtension['problems'] = [];

  private warn(node: unknown, message: string): undefined {
    this.problems.push({ range: rangeOf(node), message });
    return undefined;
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

  underlay(node: unknown): UnderlayHint | undefined {
    if (!isMap(node)) return undefined;
    const image = pairAt(node, 'image')?.value;
    return {
      image: isScalar(image) && image.value !== null ? String(image.value) : undefined,
      anchors: this.anchors(pairAt(node, 'anchors')),
    };
  }

  style(node: unknown): StyleHint {
    const hint: StyleHint = { knobs: {} };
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

/** Reads the block from the contents of a parsed map. */
export function readMapExtension(root: unknown): MapExtension {
  const block = pairsAlong(root, BLOCK_PATH)[BLOCK_PATH.length - 1]?.value;
  const reader = new Reader();
  return {
    underlay: reader.underlay(pairAt(block, 'underlay')?.value),
    style: reader.style(pairAt(block, 'style')?.value),
    problems: reader.problems,
  };
}

// --- Writing ---------------------------------------------------------------

type Leaf = string | number | readonly number[];

function leafText(value: Leaf): string {
  return Array.isArray(value)
    ? `[${value.join(', ')}]`
    : stringify(value, { lineWidth: 0 }).trimEnd();
}

/** Labels are quoted, or YAML would read them as numbers. */
function keyYaml(key: string): string {
  return /^[a-z]\w*$/.test(key) ? key : JSON.stringify(key);
}

/** Where the pair's text ends, leaving out comments and blank lines that follow it. */
function endOf({ key, value }: Pair): number {
  if (isMap(value) && !value.flow && value.items.length > 0) {
    return endOf(value.items[value.items.length - 1]);
  }
  const hasText = value !== null && rangeOf(value)[1] > rangeOf(value)[0];
  return rangeOf(hasText ? value : key)[1];
}

/** The start of the line after the one with the offset, or the end of the text. */
function nextLine(source: string, offset: number): number {
  const newline = source.indexOf('\n', offset);
  return newline < 0 ? source.length : newline + 1;
}

function columnOf(source: string, offset: number): number {
  return offset - (source.lastIndexOf('\n', offset - 1) + 1);
}

/** The edit that turns a one-line map such as `{ a: 1 }` into indented lines. */
function unfold(source: string, pair: Pair): TextEdit {
  const [from, to] = rangeOf(pair.value);
  const column = columnOf(source, rangeOf(pair.key)[0]) + INDENT;
  const plain = (pair.value as Node).toJSON();
  if (Object.keys(plain).length === 0) return { from, to, insert: '' };
  const lines = stringify(plain).trimEnd().split('\n');
  return { from, to, insert: lines.map((line) => `\n${' '.repeat(column)}${line}`).join('') };
}

/** The edit that adds the keys missing from the path, with the value at its end. */
function insertion(
  source: string,
  root: unknown,
  path: readonly string[],
  pairs: readonly Pair[],
  value: Leaf
): TextEdit {
  const parent = pairs.at(-1);
  const siblings = isMap(parent?.value) ? parent.value.items : [];
  const parentColumn = parent ? columnOf(source, rangeOf(parent.key)[0]) + INDENT : 0;
  const column = siblings[0] ? columnOf(source, rangeOf(siblings[0].key)[0]) : parentColumn;
  const missing = path.slice(pairs.length);
  const lines = missing.map((key, i) => {
    const end = i === missing.length - 1 ? ` ${leafText(value)}` : '';
    return `${' '.repeat(column + i * INDENT)}${keyYaml(key)}:${end}\n`;
  });
  const isNew = !(parent && isMap(root));
  const at = isNew ? source.length : nextLine(source, endOf(parent));
  const before = at > 0 && source[at - 1] !== '\n' ? '\n' : '';
  return { from: at, to: at, insert: before + lines.join('') };
}

function setAt(source: string, path: readonly string[], value: Leaf): string {
  const root = parseDocument(source).contents;
  const pairs = pairsAlong(root, path);
  const folded = pairs.find((pair) => isMap(pair.value) && pair.value.flow);
  if (folded) return setAt(applyEdit(source, unfold(source, folded)), path, value);
  if (pairs.length < path.length) {
    return applyEdit(source, insertion(source, root, path, pairs, value));
  }
  const pair = pairs[pairs.length - 1];
  const node = pair.value as Node | null;
  if (node && JSON.stringify(node.toJSON()) === JSON.stringify(value)) return source;
  const [from, to] = rangeOf(node);
  if (to > from) return applyEdit(source, { from, to, insert: leafText(value) });
  const colon = source.indexOf(':', rangeOf(pair.key)[1]) + 1;
  return applyEdit(source, { from: colon, to: colon, insert: ` ${leafText(value)}` });
}

/** Removes the key at the path, and any parent it leaves empty. */
function removeAt(source: string, path: readonly string[]): string {
  const pairs = pairsAlong(parseDocument(source).contents, path);
  if (pairs.length < path.length) return source;
  const folded = pairs.find((pair) => isMap(pair.value) && pair.value.flow);
  if (folded) return removeAt(applyEdit(source, unfold(source, folded)), path);
  let depth = pairs.length - 1;
  while (depth > 0) {
    const parent = pairs[depth - 1].value;
    if (!isMap(parent) || parent.items.length > 1) break;
    depth--;
  }
  const from = rangeOf(pairs[depth].key)[0];
  const lineStart = from - columnOf(source, from);
  return applyEdit(source, {
    from: lineStart,
    to: nextLine(source, endOf(pairs[depth])),
    insert: '',
  });
}

/** Sets or, where undefined, removes each of a section's keys. */
function writeSection(
  source: string,
  section: string,
  values: readonly [key: string, value: Leaf | undefined][]
): string {
  return values.reduce((text, [key, value]) => {
    const path = [...BLOCK_PATH, section, key];
    return value === undefined ? removeAt(text, path) : setAt(text, path, value);
  }, source);
}

const roundPixel = (pixel: number) => Math.round(pixel * 10) / 10;

/** Records the scan and its anchors, or with undefined forgets them. */
export function writeUnderlay(source: string, underlay: UnderlayHint | undefined): string {
  let text = writeSection(source, 'underlay', [['image', underlay?.image]]);
  const path = [...BLOCK_PATH, 'underlay', 'anchors'];
  const anchors = underlay?.anchors ?? [];
  if (anchors.length === 0) return removeAt(text, path);
  for (const { label, image } of anchors) {
    text = setAt(text, [...path, label], [roundPixel(image.x), roundPixel(image.y)]);
  }
  const written = pairsAlong(parseDocument(text).contents, path)[path.length - 1].value;
  const labels = isMap(written) ? written.items.map(({ key }) => keyText(key)) : [];
  const stale = labels.filter((label) => !anchors.some((anchor) => anchor.label === label));
  return stale.reduce((result, label) => removeAt(result, [...path, label]), text);
}

/** Records the style pack and those knobs that differ from its defaults. */
export function writeStyle(source: string, pack: BuiltInStyleId, knobs: StyleKnobs): string {
  const defaults = defaultKnobs(pack);
  const changed = <K extends keyof StyleKnobs>(knob: K): StyleKnobs[K] | undefined =>
    knobs[knob] === defaults[knob] ? undefined : knobs[knob];
  return writeSection(source, 'style', [
    ['pack', pack],
    ['grid', changed('gridMode')],
    ...KNOB_KEYS.map(([key, knob]) => [key, changed(knob)] as [string, number | undefined]),
  ]);
}
