import { describe, expect, it } from 'vitest';
import { analyzeHexmap } from './diagnostics';
import { SAMPLE_MAPS } from './sample-maps';

describe('SAMPLE_MAPS', () => {
  it.each(SAMPLE_MAPS.map(({ name, yaml }) => [name, yaml]))('has no problems in %s', (_, yaml) => {
    const { diagnostics, model } = analyzeHexmap(yaml);
    expect(model).not.toBeNull();
    expect(diagnostics).toEqual([]);
  });
});
