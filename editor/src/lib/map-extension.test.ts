import { describe, expect, it } from 'vitest';
import { parseDocument, stringify } from 'yaml';
import { analyzeHexmap } from './diagnostics';
import { readMapExtension, writeStyle, writeUnderlay } from './map-extension';
import { defaultKnobs } from './styles';

const MAP = `hexmap: "1.0"
layout:
  orientation: flat-down
  all: "0101 - 0505 fill"
# last words
`;
const BLOCK = `extensions:
  hexerei:
    underlay:
      image: ../images/scan.jpg # the good one
      anchors: # hex -> pixel
        "0101": [10, 20.5]
        "0505": [300, 400]
    style:
      pack: classic
      seed: 7
`;
const CSS_BLOCK = `extensions:
  hexerei:
    style:
      margin: [0, 10, 20.5, 150] # for the title
      css: |
        .label.terrain-city { font-weight: 700 }
        .label.hex-0101 { text-anchor: end } /* Rzhev */
      pack: classic
`;
const ANCHORS = [
  { label: '0101', image: { x: 10, y: 20.5 } },
  { label: '0505', image: { x: 300, y: 400 } },
];
const read = (source = '') => readMapExtension(parseDocument(source).contents, source);
const classic = defaultKnobs('classic');

describe('reading the hexerei extension', () => {
  it('finds the underlay and the style', () => {
    const { underlay, style, problems } = read(MAP + BLOCK);
    expect(underlay).toMatchObject({ image: '../images/scan.jpg', anchors: ANCHORS });
    expect(style).toEqual({ pack: 'classic', knobs: { seed: 7 } });
    expect(problems).toEqual([]);
  });

  it('is empty in a map without one', () => {
    expect(read(MAP)).toEqual({ underlay: undefined, style: { knobs: {} }, problems: [] });
  });

  it('keeps the zeros of unquoted labels', () => {
    const { underlay } = read((MAP + BLOCK).replace('"0101"', '0101').replace('"0505"', '0505'));
    expect(underlay?.anchors.map(({ label }) => label)).toEqual(['0101', '0505']);
  });

  it('reads every knob', () => {
    const style = `extensions:
  hexerei:
    style: { grid: dots, region_noise: 0.1, path_relaxation: 0.2, river_meander: 0.3, seed: 4 }
`;
    expect(read(MAP + style).style).toEqual({
      knobs: {
        gridMode: 'dots',
        regionNoise: 0.1,
        pathRelaxation: 0.2,
        riverMeander: 0.3,
        seed: 4,
      },
    });
  });

  it('reads CSS and the margin', () => {
    const { style, problems } = read(MAP + CSS_BLOCK);
    expect(style.css).toBe(
      '.label.terrain-city { font-weight: 700 }\n.label.hex-0101 { text-anchor: end } /* Rzhev */\n'
    );
    expect(style.margin).toEqual([0, 10, 20.5, 150]);
    expect(problems).toEqual([]);
  });

  it.each([
    '[1, 2, 3]',
    '[1, 2, 3, -4]',
    '[1, 2, 3, wide]',
    '20',
    '[1, 2, 3, .inf]',
  ])('warns about a margin of %s', (margin) => {
    const source = (MAP + CSS_BLOCK).replace('[0, 10, 20.5, 150]', margin);
    const { style, problems } = read(source);
    expect(style.margin).toBeUndefined();
    expect(problems.map(({ message }) => message)).toEqual([
      'style.margin needs [top, right, bottom, left], in hundredths of a hex',
    ]);
    expect(source.slice(...problems[0].range)).toBe(margin);
  });

  it.each([
    ['in a block', CSS_BLOCK.replace('text-anchor: end', 'fill: url(x.png)')],
    ['on one line', 'extensions: { hexerei: { style: { css: "a { fill: url(x.png) }" } } }\n'],
  ])('warns about CSS that could load something, where it is %s', (_, block) => {
    const { style, problems } = read(MAP + block);
    expect(style.css).toBeUndefined();
    expect(problems.map(({ message }) => message)).toEqual([
      'CSS in a map may not use url(, so none of it is applied',
    ]);
    expect((MAP + block).slice(...problems[0].range)).toBe('url(');
  });

  it('points at the whole text when what is wrong was written with escapes', () => {
    const block = 'extensions: { hexerei: { style: { css: "a{fill:u\\x72l(x)}" } } }\n';
    const { problems } = read(MAP + block);
    expect((MAP + block).slice(...problems[0].range)).toBe('"a{fill:u\\x72l(x)}"');
  });

  it('warns about CSS that is not text', () => {
    const { style, problems } = read(
      'extensions: { hexerei: { style: { css: { label: bold } } } }\n'
    );
    expect(style.css).toBeUndefined();
    expect(problems.map(({ message }) => message)).toEqual(['style.css should be text']);
  });

  it.each([
    ['pack: classic', 'pack: crayon', 'Unknown style pack "crayon"'],
    ['pack: classic', 'pack: xray', 'Unknown style pack "xray"'],
    ['seed: 7', 'seed: lots', 'style.seed must be a number'],
    ['seed: 7', 'grid: wavy', 'Unknown grid "wavy"'],
    ['        "0505": [300, 400]\n', '', 'Calibration needs exactly two anchors'],
    ['[300, 400]', '[300]', 'An anchor needs the [x, y] pixel of its hex on the scan'],
    ['"0505"', '"9999"', 'No hex 9999 on this map'],
    ['    style:\n      pack: classic\n      seed: 7', '    style: dark', 'style should be a map'],
  ])('warns about a bad value: %s -> %s', (before, after, message) => {
    const source = (MAP + BLOCK).replace(before, after);
    const { diagnostics, model } = analyzeHexmap(source);
    expect(diagnostics.map((d) => [d.severity, d.message])).toEqual([['warning', message]]);
    const line = source.split('\n')[diagnostics[0].line - 1];
    expect(line).toContain(after === '' ? 'anchors' : after.split(':')[0]);
    expect(model).not.toBeNull();
  });
});

describe('writing the underlay', () => {
  it('adds the block to a map without one', () => {
    const source = writeUnderlay(MAP, { image: 'my scan.jpg', anchors: ANCHORS });
    expect(source).toBe(`${MAP}extensions:
  hexerei:
    underlay:
      image: my scan.jpg
      anchors:
        "0101": [10, 20.5]
        "0505": [300, 400]
`);
  });

  it('changes only the values that differ, rounded to a tenth of a pixel', () => {
    const anchors = [{ label: '0101', image: { x: 11.26, y: 20.5 } }, ANCHORS[1]];
    const source = writeUnderlay(MAP + BLOCK, { image: '../images/scan.jpg', anchors });
    expect(source).toBe((MAP + BLOCK).replace('[10, 20.5]', '[11.3, 20.5]'));
  });

  it('replaces anchors on other hexes', () => {
    const anchors = [{ label: '0202', image: { x: 1, y: 2 } }, ANCHORS[1]];
    const source = writeUnderlay(MAP + BLOCK, { image: '../images/scan.jpg', anchors });
    expect(
      read(source)
        .underlay?.anchors.map(({ label }) => label)
        .sort()
    ).toEqual(['0202', '0505']);
    expect(source).toContain('# the good one');
  });

  it('drops the anchors of a new image', () => {
    const source = writeUnderlay(MAP + BLOCK, { image: 'other.jpg', anchors: [] });
    expect(source).not.toContain('anchors');
    expect(read(source)).toMatchObject({
      underlay: { image: 'other.jpg', anchors: [] },
      style: { pack: 'classic' },
    });
  });

  it('removes the block, and what it leaves empty', () => {
    expect(writeUnderlay(MAP + BLOCK, undefined)).toBe(`${MAP}extensions:
  hexerei:
    style:
      pack: classic
      seed: 7
`);
    const alone = writeUnderlay(MAP, { image: 'a.jpg', anchors: [] });
    expect(writeUnderlay(alone ?? '', undefined)).toBe(MAP);
    expect(writeUnderlay(MAP, undefined)).toBe(MAP);
  });

  it('leaves the keys and comments of others alone', () => {
    const others = `extensions:
  # a game engine's
  my_engine:
    fog_of_war: true
  hexerei:
    underlay:
      scanned_by: pat # thanks
      image: a.jpg
# features follow
features: []
`;
    const written = writeUnderlay(MAP + others, { image: 'b.jpg', anchors: ANCHORS });
    for (const kept of ["# a game engine's", 'fog_of_war: true', 'scanned_by: pat # thanks']) {
      expect(written).toContain(kept);
    }
    expect(written).toContain('# features follow\nfeatures: []\n');
    expect(read(written).underlay).toMatchObject({ image: 'b.jpg', anchors: ANCHORS });
    const cleared = writeUnderlay(written ?? '', undefined);
    expect(cleared).toContain('scanned_by: pat # thanks');
    expect(cleared).not.toContain('b.jpg');
  });

  it.each([
    ['extensions: {}\n'],
    ['extensions:\n'],
    ['extensions:\n  hexerei:\n'],
    ['extensions: { hexerei: { style: { seed: 3 } } }\n'],
    ['extensions:\n  hexerei: { underlay: { image: a.jpg }, style: { seed: 3 } }\n'],
    ['extensions:\n    hexerei:\n        style:\n            seed: 3'],
  ])('copes with %j', (start) => {
    const before = read(MAP + start);
    const written = writeUnderlay(MAP + start, { image: 'b.jpg', anchors: ANCHORS });
    expect(parseDocument(written ?? '').errors).toEqual([]);
    expect(read(written)).toMatchObject({
      underlay: { image: 'b.jpg', anchors: ANCHORS },
      style: before.style,
      problems: [],
    });
  });

  it('quotes awkward file names', () => {
    for (const image of ['a: b.jpg', '#1.png', '12', 'it\'s "x".png']) {
      expect(read(writeUnderlay(MAP, { image, anchors: [] })).underlay?.image).toBe(image);
    }
  });
});

describe('writing the style', () => {
  it('writes only what differs from the pack', () => {
    const source = writeStyle(MAP, 'classic', { ...classic, riverMeander: 0.25 });
    expect(source).toBe(`${MAP}extensions:
  hexerei:
    style:
      pack: classic
      river_meander: 0.25
`);
  });

  it('removes knobs that are back at their defaults', () => {
    expect(writeStyle(MAP + CSS_BLOCK, 'watercolor', defaultKnobs('watercolor'))).toBe(
      (MAP + CSS_BLOCK).replace('pack: classic', 'pack: watercolor')
    );
    expect(writeStyle(MAP + BLOCK, 'classic', classic)).toBe(
      (MAP + BLOCK).replace('      seed: 7\n', '')
    );
  });
});

describe('writing into YAML laid out by others', () => {
  const Features = `features: [{ at: "0101", label: here }] # keep\n`;
  const Scan = { image: 'a.jpg', anchors: ANCHORS };
  const Shifted = ANCHORS.map(({ label, image }) => ({
    label,
    image: { x: image.x + 1, y: image.y },
  }));
  const shapes: Record<string, string> = {
    'block lists': stringify({
      extensions: {
        hexerei: { underlay: { image: 'a.jpg', anchors: { '0101': [1, 2], '0505': [3, 4] } } },
      },
    }),
    'block lists level with their keys': `extensions:
  hexerei:
    underlay:
      anchors:
        "0101":
        - 1
        - 2
        "0505":
        - 3
        - 4
# about the features
`,
    "another tool's block list": 'extensions:\n  engine:\n    units:\n      - tank\n      - foot\n',
    "another tool's text": 'extensions:\n  engine:\n    notes: |\n      one\n      two\n\n',
    'folded image': 'extensions:\n  hexerei:\n    underlay:\n      image: >-\n        a.jpg\n',
    'one line':
      'extensions: { hexerei: { underlay: { image: a.jpg, anchors: { 0101: [1, 2], 0505: [3, 4] } } } }\n',
    'one-line anchors':
      'extensions:\n  hexerei:\n    underlay:\n      anchors: { "0101": [1, 2], "0505": [3, 4] }\n',
    'one line of others':
      'extensions: { engine: { 0202: 0x1F, big: 12345678901234567890 }, hexerei: {} }\n',
    'braces over lines':
      'extensions: {\n  engine: 1, # mine\n  hexerei: { style: { seed: 3 } },\n}\n',
    'null word': 'extensions: null\n',
    'null tilde': 'extensions:\n  hexerei: ~\n',
    'null in braces': 'extensions: { hexerei: null }\n',
    alias: 'base: &b { x: 1 }\nextensions: { engine: *b }\n',
  };
  const withoutOurs = (source: string) => {
    const { extensions, ...map } = parseDocument(source).toJS();
    const { hexerei: _, ...others } = extensions ?? {};
    return { map, others };
  };

  it.each(Object.entries(shapes))('%s', (_, block) => {
    const source = MAP + block + Features;
    const comments = (text: string) => text.match(/#.*/g);
    const check = (written: string | undefined) => {
      expect(parseDocument(written ?? '').errors).toEqual([]);
      expect(withoutOurs(written ?? '')).toEqual(withoutOurs(source));
      expect(comments(written ?? '')).toEqual(comments(source));
      expect(written).toContain(Features);
      return written ?? '';
    };
    const { underlay } = read(source);
    const styled = check(writeStyle(source, 'classic', { ...classic, seed: 9 }));
    expect(read(styled)).toMatchObject({ style: { pack: 'classic', knobs: { seed: 9 } } });
    expect(read(styled).underlay?.anchors.map((a) => a.label)).toEqual(
      underlay?.anchors.map((a) => a.label)
    );
    const calibrated = check(writeUnderlay(source, Scan));
    expect(read(calibrated).underlay).toMatchObject(Scan);
    const nudged = check(writeUnderlay(calibrated, { ...Scan, anchors: Shifted }));
    expect(read(nudged).underlay).toMatchObject({ anchors: Shifted });
    const reloaded = check(writeUnderlay(nudged, { image: 'b, c.jpg', anchors: [] }));
    expect(read(reloaded).underlay).toMatchObject({ image: 'b, c.jpg', anchors: [] });
    expect(read(check(writeUnderlay(nudged, undefined))).underlay).toBeUndefined();
  });

  it('keeps source text that YAML would rewrite', () => {
    const written = writeStyle(MAP + shapes['one line of others'], 'classic', classic);
    expect(written).toContain('{ 0202: 0x1F, big: 12345678901234567890 }');
  });

  it('writes inside the document, before its end marker', () => {
    const written = writeUnderlay(`${MAP}...\n`, Scan);
    expect(written).toMatch(/\n\.\.\.\n$/);
    expect(read(written).underlay).toMatchObject(Scan);
  });

  it('writes into a map in braces, or indented', () => {
    for (const source of ['{ hexmap: "1.0", layout: { all: "0101" } }\n', '  hexmap: "1.0"\n']) {
      expect(read(writeUnderlay(source, Scan)).underlay).toMatchObject(Scan);
    }
  });

  it.each([
    ['extensions: [a]\n'],
    ['extensions: words\n'],
    ['base: &b { x: 1 }\nextensions: *b\n'],
    ['extensions:\n  hexerei: [a]\n'],
    ['extensions:\n  hexerei:\n    underlay: scan.jpg\n    style: dark\n'],
    ['oops: [\n'],
  ])('refuses rather than damage %j', (block) => {
    expect(writeUnderlay(MAP + block, Scan)).toBeUndefined();
    expect(writeStyle(MAP + block, 'classic', classic)).toBeUndefined();
  });
});
