import { buildRenderGraph } from '@hexmap/renderer';
import { describe, expect, it } from 'vitest';
import { analyzeHexmap } from './diagnostics';
import { SAMPLE_MAPS } from './sample-maps';
import {
  baseNameOf,
  exampleSession,
  isDirty,
  isDisposable,
  newMapSession,
  toInfo,
} from './session';

describe('sessions', () => {
  it('starts a new map from a template with no problems', () => {
    const session = newMapSession();
    const { diagnostics, model } = analyzeHexmap(session.draft);
    expect(diagnostics).toEqual([]);
    expect(model && buildRenderGraph(model).hexes).toHaveLength(100);
    expect(session).toMatchObject({ name: 'untitled.hexmap.yaml', untitled: true });
    expect(isDirty(session)).toBe(false);
    expect(isDirty({ ...session, draft: 'changed' })).toBe(true);
  });

  it('gives every session its own ID', () => {
    expect(newMapSession().id).not.toBe(newMapSession().id);
  });

  it('opens examples as untitled copies', () => {
    expect(exampleSession('battle-for-moscow')).toMatchObject({
      name: 'battle-for-moscow.hexmap.yaml',
      untitled: true,
      draft: SAMPLE_MAPS[0].yaml,
      saved: SAMPLE_MAPS[0].yaml,
    });
    expect(() => exampleSession('atlantis')).toThrow('atlantis');
  });

  it('disposes only of untouched untitled maps', () => {
    const info = toInfo(newMapSession());
    expect(isDisposable(info)).toBe(true);
    expect(isDisposable({ ...info, draft: 'changed' })).toBe(false);
    expect(isDisposable({ ...info, hasScan: true })).toBe(false);
    expect(isDisposable({ ...info, untitled: false })).toBe(false);
  });

  it('strips map extensions from a file name', () => {
    expect(['a.hexmap.yaml', 'b.yml', 'c.d.YAML', 'e'].map(baseNameOf)).toEqual([
      'a',
      'b',
      'c.d',
      'e',
    ]);
  });
});
