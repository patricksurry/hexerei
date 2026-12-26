import { CompletionContext, type CompletionResult } from '@codemirror/autocomplete';
import { EditorState } from '@codemirror/state';
import type { GeometryType } from '@hexmap/core';
import { describe, expect, it } from 'vitest';
import { hexmapCompletionSource } from './yaml-completion';

const MAP = `hexmap: "1.0"
layout:
  orientation: flat-down
  all: "0101 - 0505"
terrain:
  hex:
    clear: {}
    forest: { name: Woods }
    road: { kind: path, name: Road }
    city:
      kind: point
  edge:
    river: { name: River }
features:
  - at: "0202"
    terrain: forest
  - at: "0303/N"
    terrain: river
`;

/** Geometry by the shape of the atom, standing in for resolving it against the map. */
const geometryOf = (at: string): GeometryType | undefined =>
  at.includes('/') ? 'edge' : /^\d{4}$/.test(at) ? 'hex' : undefined;
const source = hexmapCompletionSource({ geometryOf });

/** Completes at the `|` in the text. */
function complete(text: string, explicit = false): CompletionResult | null {
  const pos = text.indexOf('|');
  const doc = text.slice(0, pos) + text.slice(pos + 1);
  const state = EditorState.create({ doc });
  return source(new CompletionContext(state, pos, explicit)) as CompletionResult | null;
}

const labels = (result: CompletionResult | null) => result?.options.map((o) => o.label);

describe('hexmapCompletionSource', () => {
  describe('terrain: of a feature', () => {
    it('offers the hex terrain of a hex feature, with names and kinds', () => {
      const result = complete(MAP.replace('terrain: forest', 'terrain: |'));
      expect(labels(result)).toEqual(['clear', 'forest', 'road', 'city']);
      expect(result?.options.find((o) => o.label === 'road')?.detail).toBe('Road · path');
      expect(result?.options.find((o) => o.label === 'city')?.detail).toBe('city · point');
    });

    it('offers edge terrain for an edge feature', () => {
      expect(labels(complete(MAP.replace('terrain: river', 'terrain: |')))).toEqual(['river']);
    });

    it('replaces the word being typed, after any other terrain', () => {
      const text = MAP.replace('terrain: forest', 'terrain: road fo|');
      const result = complete(text);
      expect(result?.from).toBe(text.indexOf('fo|'));
      expect(labels(result)).toContain('forest');
    });

    it('offers every geometry while the at: does not resolve', () => {
      const text = MAP.replace('"0202"', '"bad"').replace('terrain: forest', 'terrain: |');
      const result = complete(text);
      expect(labels(result)).toEqual(['clear', 'forest', 'road', 'city', 'river']);
      expect(result?.options.find((o) => o.label === 'river')?.detail).toBe('River · area · edge');
    });

    it('works on a new feature whose terrain is still blank', () => {
      const text = `${MAP}  - at: "0404"\n    terrain: |\n`;
      expect(labels(complete(text))).toEqual(['clear', 'forest', 'road', 'city']);
    });
  });

  it('offers the terrain kinds after kind: in the terrain section', () => {
    expect(labels(complete(MAP.replace('kind: point', 'kind: |')))).toEqual([
      'area',
      'path',
      'point',
    ]);
    expect(labels(complete(MAP.replace('{ kind: path,', '{ kind: p|,')))).toEqual([
      'area',
      'path',
      'point',
    ]);
  });

  it('offers the orientations after orientation: in the layout', () => {
    expect(labels(complete(MAP.replace('orientation: flat-down', 'orientation: fl|')))).toEqual([
      'flat-down',
      'flat-up',
      'pointy-right',
      'pointy-left',
    ]);
  });

  describe('a new feature', () => {
    it('offers a feature snippet on a list item in features:', () => {
      const result = complete(`${MAP}  -|`);
      expect(labels(result)).toEqual(['- at: … terrain:']);
      expect(result?.from).toBe(MAP.length + 2);
    });

    it('offers it on a blank line only when asked', () => {
      expect(complete(`${MAP}  |`)).toBeNull();
      expect(labels(complete(`${MAP}  |`, true))).toEqual(['- at: … terrain:']);
    });
  });

  it('offers nothing elsewhere', () => {
    expect(complete(MAP.replace('terrain:\n  hex', 'terrain: |\n  hex'))).toBeNull();
    expect(complete(MAP.replace('orientation: flat-down', 'orientation: "fl|"'))).toBeNull();
    expect(complete(MAP.replace('all: "0101', 'all: |"0101'))).toBeNull();
    expect(complete(`${MAP.replace('features:', 'other:')}  -|`)).toBeNull();
    expect(complete(MAP.replace('kind: point', 'kind: point # a |'))).toBeNull();
    expect(complete(`|${MAP}`)).toBeNull();
  });
});
