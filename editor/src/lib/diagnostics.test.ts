import { describe, expect, it } from 'vitest';
import { parseDocument } from 'yaml';
import {
  analyzeHexmap,
  atLineOfFeature,
  featureAtLine,
  type HexmapDiagnostic,
} from './diagnostics';

const HEADER = `hexmap: "1.0"
layout:
  orientation: flat-down
  all: "0101 - 0301 - 0303 - 0103 fill"
terrain:
  hex:
    clear: { name: Clear }
    forest: { name: Forest }
    road: { name: Road, kind: path }
  edge:
    river: { name: River }
`;

/** Line 12 starts the features. */
const VALID = `${HEADER}features:
  - at: "@all"
    terrain: clear
  - at: "0101 0202"
    terrain: forest
    label: Woods

  - at: "0101 - 0303"
    terrain: road
  - at: "0101/N - 0201/N"
    terrain: river
`;

function withFeatures(features: string): string {
  return `${HEADER}features:\n${features}`;
}

/** The text a diagnostic underlines. */
function marked(source: string, d: HexmapDiagnostic): string {
  return source.slice(d.from, d.to);
}

function only(source: string): HexmapDiagnostic {
  const { diagnostics } = analyzeHexmap(source);
  expect(diagnostics).toHaveLength(1);
  return diagnostics[0];
}

describe('analyzeHexmap on a valid map', () => {
  it('reports nothing and loads the model', () => {
    const analysis = analyzeHexmap(VALID);
    expect(analysis.diagnostics).toEqual([]);
    expect(analysis.model?.features).toHaveLength(4);
  });

  it('accepts the sample maps without errors', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    for (const name of ['battle-for-moscow', 'russian-campaign']) {
      const file = join(__dirname, `../../../maps/definitions/${name}.hexmap.yaml`);
      const source = readFileSync(file, 'utf-8');
      const errors = analyzeHexmap(source).diagnostics.filter((d) => d.severity === 'error');
      expect(errors, name).toEqual([]);
    }
  });
});

describe('YAML syntax errors', () => {
  it('are reported at their exact line and column', () => {
    const source = `${HEADER}features:\n  - at: "0101\n    terrain: [forest\n`;
    const { diagnostics, model } = analyzeHexmap(source);
    expect(diagnostics.length).toBeGreaterThan(0);
    expect(diagnostics.every((d) => d.severity === 'error')).toBe(true);
    expect(diagnostics[0].line).toBeGreaterThanOrEqual(13);
    expect(diagnostics[0].column).toBeGreaterThan(0);
    expect(model).toBeNull();
  });

  it.each([
    ['a bad indent', 'hexmap: "1.0"\nlayout:\n  orientation: flat-down\n   all: x\n'],
    ['an unclosed flow sequence', 'hexmap: "1.0"\nlayout:\n  all: [x\n'],
  ])('point exactly where the YAML parser does, for %s', (_, source) => {
    const [parserError] = parseDocument(source).errors;
    const [{ line, col }] = parserError.linePos ?? [{ line: 0, col: 0 }];
    const d = analyzeHexmap(source).diagnostics[0];
    expect({ line: d.line, column: d.column }).toEqual({ line, column: col });
    expect(d.message).toBe(parserError.message.split(' at line')[0]);
  });
});

describe('required fields', () => {
  it('reports a missing hexmap version at the top', () => {
    const d = only(VALID.replace('hexmap: "1.0"\n', ''));
    expect(d.message).toMatch(/hexmap/);
    expect(d.line).toBe(1);
    expect(d.severity).toBe('error');
  });

  it('reports a missing layout', () => {
    const { diagnostics, model } = analyzeHexmap('hexmap: "1.0"\nfeatures: []\n');
    expect(diagnostics.map((d) => d.message)).toEqual([expect.stringMatching(/layout/)]);
    expect(model).toBeNull();
  });

  it('reports missing layout fields on the layout key', () => {
    const source = 'hexmap: "1.0"\nlayout:\n  label: XXYY\n';
    const { diagnostics } = analyzeHexmap(source);
    expect(diagnostics.map((d) => d.message)).toEqual([
      expect.stringMatching(/layout\.orientation/),
      expect.stringMatching(/layout\.all/),
    ]);
    expect(diagnostics.map((d) => marked(source, d))).toEqual(['layout', 'layout']);
  });

  it('reports a bad layout.all HexPath on its value', () => {
    const source = VALID.replace('"0101 - 0301 - 0303 - 0103 fill"', '"0101 !! 0303"');
    const d = only(source);
    expect(marked(source, d)).toBe('"0101 !! 0303"');
    expect(d.message).toMatch(/!!/);
    expect(analyzeHexmap(source).model).toBeNull();
  });
});

describe('terrain vocabulary', () => {
  it('flags keys that are not lowercase snake_case', () => {
    const source = VALID.replace('forest: { name: Forest }', 'Dark-Forest: { name: Forest }');
    const errors = analyzeHexmap(source).diagnostics.filter((d) => d.severity === 'error');
    expect(errors).toHaveLength(1);
    expect(marked(source, errors[0])).toBe('Dark-Forest');
    expect(errors[0].line).toBe(8);
  });
});

describe('feature HexPaths', () => {
  it('flag an invalid HexPath on the at: value of that feature', () => {
    const source = withFeatures('  - at: "0101"\n    terrain: forest\n  - at: "0101 @nope"\n');
    const d = only(source);
    expect(d.severity).toBe('error');
    expect(d.line).toBe(15);
    expect(marked(source, d)).toBe('"0101 @nope"');
    expect(d.message).toMatch(/@nope/);
  });

  it('still load the rest of the map, leaving the broken feature empty', () => {
    const source = withFeatures('  - at: "0101"\n    terrain: forest\n  - at: "0101 @nope"\n');
    const model = analyzeHexmap(source).model;
    expect(model?.features).toHaveLength(2);
    expect(model?.features[1].hexIds).toEqual([]);
    expect(model?.features[0].hexIds).toHaveLength(1);
  });

  it('warn about hexes that are off the map', () => {
    const source = withFeatures('  - at: "0101 0909"\n    terrain: forest\n');
    const d = only(source);
    expect(d.severity).toBe('warning');
    expect(d.message).toMatch(/off the map/);
    expect(marked(source, d)).toBe('"0101 0909"');
  });
});

describe('feature terrain references', () => {
  it('warn about terrain the vocabulary does not define, on the terrain value', () => {
    const source = withFeatures('  - at: "0101"\n    terrain: jungle\n');
    const d = only(source);
    expect(d.severity).toBe('warning');
    expect(d.message).toMatch(/jungle/);
    expect(marked(source, d)).toBe('jungle');
  });

  it('check terrain against the geometry the HexPath resolves to', () => {
    const source = withFeatures('  - at: "0101"\n    terrain: river\n');
    expect(only(source).message).toMatch(/hex terrain "river"/);
  });

  it('accept terrain-less label-only features', () => {
    const source = withFeatures('  - at: "0101 - 0303"\n    label: GERMANY\n');
    expect(analyzeHexmap(source).diagnostics).toEqual([]);
  });
});

describe('feature line ranges', () => {
  const { featureLineRanges } = analyzeHexmap(VALID);

  it('cover each feature block, starting at its at: line', () => {
    expect(featureLineRanges).toEqual([
      { index: 0, startLine: 13, endLine: 14, atLine: 13 },
      { index: 1, startLine: 15, endLine: 17, atLine: 15 },
      { index: 2, startLine: 19, endLine: 20, atLine: 19 },
      { index: 3, startLine: 21, endLine: 22, atLine: 21 },
    ]);
  });

  it('find the at: line even when it is not first', () => {
    const ranges = analyzeHexmap(
      withFeatures('  - terrain: forest\n    at: "0101"\n')
    ).featureLineRanges;
    expect(ranges[0]).toEqual({ index: 0, startLine: 13, endLine: 14, atLine: 14 });
  });

  it('are empty without features', () => {
    expect(analyzeHexmap(HEADER).featureLineRanges).toEqual([]);
  });

  it('map a cursor line to the feature it is in (YAML → map)', () => {
    expect(featureAtLine(featureLineRanges, 16)).toBe(1);
    expect(featureAtLine(featureLineRanges, 20)).toBe(2);
    expect(featureAtLine(featureLineRanges, 18)).toBeUndefined();
    expect(featureAtLine(featureLineRanges, 3)).toBeUndefined();
  });

  it('map a feature to its at: line (map → YAML)', () => {
    expect(atLineOfFeature(featureLineRanges, 3)).toBe(21);
    expect(atLineOfFeature(featureLineRanges, 9)).toBeUndefined();
  });
});
