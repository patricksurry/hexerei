/**
 * Context-aware completion of `.hexmap.yaml` for CodeMirror: terrain keys after a feature's
 * `terrain:`, terrain kinds, layout orientations, and a snippet for a new feature.
 */
import {
  type Completion,
  type CompletionContext,
  type CompletionResult,
  type CompletionSource,
  snippetCompletion,
} from '@codemirror/autocomplete';
import type { Text } from '@codemirror/state';
import {
  type GeometryType,
  Hex,
  HexMapDocument,
  resolveTerrainKind,
  TERRAIN_KINDS,
} from '@hexmap/core';
import { isSeq, type Node } from 'yaml';
import { pairOf, stringValue } from './yaml-ast';

export interface CompletionOptions {
  /** The geometry a feature's `at:` resolves to, or undefined if it does not resolve. */
  geometryOf?: (at: string) => GeometryType | undefined;
}

const GEOMETRIES: readonly GeometryType[] = ['hex', 'edge', 'vertex'];

/** A top-level key, e.g. `features:`. */
const ROOT_KEY = /^([A-Za-z_][\w-]*):/;
/** A `key:` followed by a space or the end of the line. */
const KEY = /([A-Za-z_]\w*):(?=\s|$)/g;
/** What may follow the last key on the line: plain words, but no quotes, comments or nesting. */
const PLAIN_VALUE = /^[\s\w-]*$/;

const FEATURE_SNIPPET = snippetCompletion('- at: "#{}"\n  terrain: #{}', {
  label: '- at: … terrain:',
  detail: 'new feature',
  type: 'keyword',
});

/** The top-level section the line belongs to. */
function rootKeyAt(doc: Text, lineNumber: number): string | undefined {
  for (let n = lineNumber; n >= 1; n--) {
    const match = ROOT_KEY.exec(doc.line(n).text);
    if (match) return match[1];
  }
  return undefined;
}

/** The last `key:` on the text before the cursor, and the plain value typed after it. */
function keyBefore(before: string): { key: string; value: string } | undefined {
  const last = [...before.matchAll(KEY)].at(-1);
  if (last?.index === undefined) return undefined;
  const value = before.slice(last.index + last[0].length);
  return PLAIN_VALUE.test(value) ? { key: last[1], value } : undefined;
}

function enumOptions(values: readonly string[]): Completion[] {
  return values.map((label) => ({ label, type: 'enum' }));
}

/** The terrain the vocabulary defines for the feature at `pos`, by that feature's geometry. */
function terrainOptions(text: string, pos: number, options: CompletionOptions): Completion[] {
  const document = new HexMapDocument(text);
  const features = pairOf(document.raw.contents, 'features')?.value;
  const item = isSeq(features)
    ? features.items.find((node) => {
        const range = (node as Node).range;
        return range ? range[0] <= pos && pos <= range[2] : false;
      })
    : undefined;
  const at = stringValue(pairOf(item, 'at')?.value);
  const geometry = at === undefined ? undefined : options.geometryOf?.(at);
  const vocabulary = document.getTerrain();
  return (geometry ? [geometry] : GEOMETRIES).flatMap((g) =>
    Object.entries(vocabulary[g] ?? {}).map(([key, def]) => ({
      label: key,
      type: 'variable',
      detail: [def?.name ?? key, resolveTerrainKind(def), ...(geometry ? [] : [g])].join(' · '),
    }))
  );
}

/** The new-feature snippet, on a list item of `features:` (or a blank line, when asked). */
function featureSnippet(context: CompletionContext, before: string, from: number) {
  const item = /^(\s*)-?\s*$/.exec(before);
  if (!(item && (context.explicit || before.includes('-')))) return null;
  return { from: from + item[1].length, options: [FEATURE_SNIPPET] };
}

/** Completes `.hexmap.yaml` values from the map's own vocabulary and the format's enums. */
export function hexmapCompletionSource(options: CompletionOptions = {}): CompletionSource {
  return (context: CompletionContext): CompletionResult | null => {
    const { state, pos } = context;
    const line = state.doc.lineAt(pos);
    const before = line.text.slice(0, pos - line.from);
    const root = rootKeyAt(state.doc, line.number);

    const snippet = root === 'features' && featureSnippet(context, before, line.from);
    if (snippet) return snippet;

    const entry = keyBefore(before);
    if (!entry) return null;
    const word = /[\w-]*$/.exec(entry.value)?.[0] ?? '';
    const from = pos - word.length;
    if (entry.key === 'terrain' && root === 'features') {
      return { from, options: terrainOptions(state.doc.toString(), pos, options) };
    }
    if (entry.key === 'kind' && root === 'terrain') {
      return { from, options: enumOptions(TERRAIN_KINDS) };
    }
    if (entry.key === 'orientation' && root === 'layout') {
      return { from, options: enumOptions(Hex.ORIENTATIONS) };
    }
    return null;
  };
}
