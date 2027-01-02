/**
 * Map → YAML direct manipulation: pure edits of a `.hexmap.yaml` source that add, toggle or remove
 * atoms in a feature's `at:` HexPath, or start a new feature.
 *
 * The YAML AST locates what to change, and HexPath builds the new value with
 * `resolve() -> modify segments -> serialize()`, keeping inline `ATOM[Label]` names. Each mutation returns the smallest text edit
 * (usually just the `at:` scalar), so comments and formatting elsewhere stay exactly as written
 * and the YAML editor's undo history sees one small change.
 */
import type { MapModel } from '@hexmap/canvas';
import {
  type GeometryType,
  HexMapDocument,
  HexPath,
  type HexPathResult,
  type SegmentExits,
} from '@hexmap/core';
import { hexTerrainRole } from '@hexmap/renderer';
import { isScalar, isSeq, type Node, type YAMLSeq } from 'yaml';
import { pairOf, rangeOf, stringValue } from './yaml-ast';

/** A replacement of the text from `from` to `to`. */
export interface TextEdit {
  from: number;
  to: number;
  insert: string;
}

/** One hex, hexside or vertex, by its canonical ID. */
export interface MapAtom {
  id: string;
  geometry: GeometryType;
}

/**
 * How a click changes the active feature: add the atom or take it away again, continue the last
 * path segment to it, or remove it.
 */
export type AtomEditMode = 'toggle' | 'extend' | 'remove';

export type MutationResult = { ok: true; edit: TextEdit } | { ok: false; reason: string };

const BASE_PATH = '@all';

/** A HexPath with the same coordinate options as the model, so atoms round-trip exactly. */
export function hexPathFor(model: MapModel): HexPath {
  const { labelFormat, orientation, firstCol, firstRow } = model.grid;
  return new HexPath(model.mesh, { labelFormat, orientation, firstCol, firstRow });
}

export function applyEdit(source: string, { from, to, insert }: TextEdit): string {
  return source.slice(0, from) + insert + source.slice(to);
}

/** The `at:` text of one atom, e.g. "0404", "0303/N" or "0303.NE". */
export function atomText(hexPath: HexPath, atom: MapAtom): string {
  return hexPath.serialize([[atom.id]], atom.geometry);
}

/** The geometry a HexPath resolves to, or undefined if it is broken or names nothing. */
export function geometryOfPath(hexPath: HexPath, at: string): GeometryType | undefined {
  try {
    const result = hexPath.resolve(at);
    return result.items.length > 0 ? result.type : undefined;
  } catch {
    return undefined;
  }
}

interface Path {
  segments: string[][];
  exits: SegmentExits[];
}

function pathOf(result: HexPathResult): Path {
  const traced = result.segments ?? [];
  const onPath = new Set(traced.flat());
  // The hexes inside a `fill` are in no segment; written out, they stay when `fill` cannot.
  const inside = result.items.filter((id) => !onPath.has(id)).map((id) => [id]);
  // They go first, so that a path is still extended from where it was last traced to.
  const exits = traced.map((_, i) => result.segmentExits?.[i] ?? {});
  return { segments: [...inside, ...traced], exits: [...inside.map(() => ({})), ...exits] };
}

/** Removes every visit to `id`, splitting segments around it; outer exits stay at the ends. */
function withoutAtom({ segments, exits }: Path, id: string): Path {
  const result: Path = { segments: [], exits: [] };
  segments.forEach((segment, i) => {
    let start = 0;
    for (let end = 0; end <= segment.length; end++) {
      if (end < segment.length && segment[end] !== id) continue;
      if (end > start) {
        result.segments.push(segment.slice(start, end));
        result.exits.push({
          ...(start === 0 && { startEdge: exits[i].startEdge }),
          ...(end === segment.length && { endEdge: exits[i].endEdge }),
        });
      }
      start = end + 1;
    }
  });
  return result;
}

function editedPath(path: Path, result: HexPathResult, id: string, mode: AtomEditMode) {
  const has = result.items.includes(id);
  if (mode === 'remove' || (mode === 'toggle' && has)) {
    return has ? withoutAtom(path, id) : 'The clicked atom is not part of this feature';
  }
  const last = path.segments.length - 1;
  if (mode === 'toggle' || last < 0) {
    return { segments: [...path.segments, [id]], exits: [...path.exits, {}] };
  }
  if (path.segments[last].at(-1) === id) return 'The path already ends there';
  // The path no longer ends where it did, so the hexside it left by goes.
  const { startEdge } = path.exits[last];
  return {
    segments: [...path.segments.slice(0, last), [...path.segments[last], id]],
    exits: [...path.exits.slice(0, last), { startEdge }],
  };
}

function featuresOf(source: string): YAMLSeq | undefined {
  const features = pairOf(new HexMapDocument(source).raw.contents, 'features')?.value;
  return isSeq(features) ? features : undefined;
}

/**
 * Whether a feature looks the same however its atoms are connected. Lines through hexes do not,
 * and nor does a name without a terrain, which may run along its hexes.
 */
function isJoinable(model: MapModel, item: unknown, geometry: GeometryType): boolean {
  const terrain = stringValue(pairOf(item, 'terrain')?.value);
  return geometry === 'edge' || (!!terrain && hexTerrainRole(terrain, model) !== 'path');
}

/**
 * Writes `path` in place of an `at:` value, which may be a block: that ends with its line, and may
 * have a comment beside its `>` or `|`.
 */
function replaceAt(source: string, atNode: unknown, path: string): TextEdit {
  const [from, to] = rangeOf(atNode);
  const text = source.slice(from, to);
  const comment = /^[>|][^\s#]*([ \t]+#.*)/.exec(text)?.[1] ?? '';
  const lineEnd = text.endsWith('\n') ? '\n' : '';
  return { from, to, insert: `${JSON.stringify(path)}${comment}${lineEnd}` };
}

/** Adds, toggles or removes an atom in the `at:` of the feature at `index`. */
export function editFeatureAt(
  source: string,
  model: MapModel,
  index: number,
  atom: MapAtom,
  mode: AtomEditMode
): MutationResult {
  const item = featuresOf(source)?.items[index];
  if (item === undefined) return { ok: false, reason: `No feature #${index}` };
  const atNode = pairOf(item, 'at')?.value;
  const at = stringValue(atNode);
  if (at === undefined) return { ok: false, reason: `Feature #${index} has no at: text to edit` };
  if (at.trim() === BASE_PATH) return { ok: false, reason: `The ${BASE_PATH} base is not edited` };

  const hexPath = hexPathFor(model);
  let result: HexPathResult;
  try {
    result = hexPath.resolve(at);
  } catch (error) {
    return { ok: false, reason: `Invalid HexPath: ${String(error)}` };
  }
  if (result.items.length > 0 && result.type !== atom.geometry) {
    return { ok: false, reason: `Feature #${index} is a ${result.type} feature` };
  }

  const path = editedPath(pathOf(result), result, atom.id, mode);
  if (typeof path === 'string') return { ok: false, reason: path };
  // Untouched atoms keep their inline labels; serialize() leaves out those of removed atoms.
  const { atomLabels } = result;
  const value = hexPath.serialize(path.segments, atom.geometry, path.exits, { atomLabels });
  const joinable = isJoinable(model, item, atom.geometry);
  try {
    return { ok: true, edit: replaceAt(source, atNode, hexPath.simplify(value, { joinable })) };
  } catch (error) {
    return { ok: false, reason: `That path cannot be written: ${String(error)}` };
  }
}

/** The shorter form of the feature's path, if it has one. */
function shortPath(model: MapModel, hexPath: HexPath, item: unknown): string | undefined {
  const atNode = pairOf(item, 'at')?.value;
  const at = stringValue(atNode);
  const geometry = at === undefined ? undefined : geometryOfPath(hexPath, at);
  // A path with a YAML anchor may also be that of another feature, which may be a line.
  const isShared = isScalar(atNode) && atNode.anchor !== undefined;
  if (at === undefined || geometry === undefined || isShared) return undefined;
  const short = hexPath.simplify(at, { joinable: isJoinable(model, item, geometry) });
  return short === at ? undefined : short;
}

/** Shortens the path of every feature that allows it, and counts them. */
export function simplifyPaths(source: string, model: MapModel): { source: string; count: number } {
  const hexPath = hexPathFor(model);
  const edits = (featuresOf(source)?.items ?? []).flatMap((item) => {
    const path = shortPath(model, hexPath, item);
    return path === undefined ? [] : [replaceAt(source, pairOf(item, 'at')?.value, path)];
  });
  // From the end, so that the offsets of the edits still to come stay right.
  return { source: edits.reduceRight(applyEdit, source), count: edits.length };
}

export interface FeatureStub {
  edit: TextEdit;
  /** Index of the new feature. */
  index: number;
  /** 1-based line of its blank `terrain:`, in the edited text. */
  terrainLine: number;
}

function lineStart(source: string, offset: number): number {
  return source.lastIndexOf('\n', offset - 1) + 1;
}

function lineNumber(text: string, offset: number): number {
  return text.slice(0, offset).split('\n').length;
}

/** The YAML lines of a new feature entry, ending with a blank `terrain:` to fill in. */
function stubLines(indent: string, at: string): string[] {
  return [`${indent}- at: ${JSON.stringify(at)}`, `${indent}  terrain: `];
}

/**
 * Adds `- at: "<at>"` with a blank `terrain:` to the end of `features:`, creating the list if
 * need be. `at` is HexPath text, e.g. from `atomText`, or '' to start empty.
 */
export function appendFeatureStub(source: string, at: string): FeatureStub {
  const pair = pairOf(new HexMapDocument(source).raw.contents, 'features');
  const features = pair?.value;
  if (isSeq(features) && features.items.length > 0 && !features.flow) {
    const [seqStart] = rangeOf(features);
    const indent = source.slice(lineStart(source, seqStart), seqStart);
    const end = (features.items.at(-1) as Node).range?.[2] ?? source.length;
    const before = source[end - 1] === '\n' ? '' : '\n';
    const lines = stubLines(indent, at);
    const insert = `${before}${lines.join('\n')}\n`;
    const terrainLine = lineNumber(source, end) + (before ? 2 : 1);
    return { edit: { from: end, to: end, insert }, index: features.items.length, terrainLine };
  }
  const lines = stubLines('  ', at);
  if (pair) {
    // An empty list (`features: []` or `features:`): replace the value with a block list.
    const keyEnd = rangeOf(pair.key)[1];
    const valueEnd = features ? Math.max(keyEnd, rangeOf(features)[1]) : keyEnd;
    const colon = source.indexOf(':', keyEnd) + 1;
    const insert = `:\n${lines.join('\n')}`;
    const edit = { from: colon - 1, to: Math.max(colon, valueEnd), insert };
    return { edit, index: 0, terrainLine: lineNumber(source, colon) + 2 };
  }
  const before = source.length === 0 || source.endsWith('\n') ? '' : '\n';
  const insert = `${before}features:\n${lines.join('\n')}\n`;
  const terrainLine = lineNumber(source, source.length) + (before ? 3 : 2);
  return { edit: { from: source.length, to: source.length, insert }, index: 0, terrainLine };
}
