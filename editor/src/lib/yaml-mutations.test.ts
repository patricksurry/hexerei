import { MapModel } from '@hexmap/canvas';
import { HexMapDocument } from '@hexmap/core';
import { buildRenderGraph, renderSvg } from '@hexmap/renderer';
import { describe, expect, it } from 'vitest';
import { SAMPLE_MAPS } from './sample-maps';
import {
  type AtomEditMode,
  appendFeatureStub,
  applyEdit,
  atomText,
  editFeatureAt,
  geometryOfPath,
  hexPathFor,
  type MapAtom,
  simplifyPaths,
} from './yaml-mutations';

const HEADER = `hexmap: "1.0"
layout:
  orientation: flat-down
  all: "0101 - 0501 - 0505 - 0105 fill"
terrain:
  hex:
    clear: {}
    forest: {}
    road: { kind: path }
  edge:
    river: {}
`;

const MAP = `${HEADER}features:
  - at: "@all"
    terrain: clear
  - at: "0202 0303" # woods
    terrain: forest
  - at: "0202 - 0203"
    terrain: road
  - at: "0303/N"
    terrain: river
  - at: ""
    terrain: forest
`;

const model = MapModel.load(MAP);
const hexPath = hexPathFor(model);
const hex = (label: string): MapAtom => ({ id: hexPath.resolve(label).items[0], geometry: 'hex' });
const edge = (atom: string): MapAtom => ({ id: hexPath.resolve(atom).items[0], geometry: 'edge' });

/** The `at:` of a feature after an edit, and the whole YAML. */
function edited(index: number, atom: MapAtom, mode: AtomEditMode, source = MAP) {
  const result = editFeatureAt(source, model, index, atom, mode);
  if (!result.ok) throw new Error(result.reason);
  const yaml = applyEdit(source, result.edit);
  return { yaml, at: new HexMapDocument(yaml).getFeatures()[index].at };
}

function refusal(index: number, atom: MapAtom, mode: AtomEditMode, source = MAP): string {
  const result = editFeatureAt(source, model, index, atom, mode);
  return result.ok ? '' : result.reason;
}

describe('editFeatureAt', () => {
  describe('toggle', () => {
    it('adds a hex the feature lacks as a separate atom', () => {
      expect(edited(1, hex('0404'), 'toggle').at).toBe('0202, 0303, 0404');
    });

    it('removes a hex the feature already has', () => {
      expect(edited(1, hex('0303'), 'toggle').at).toBe('0202');
    });

    it('starts an empty feature with the atom', () => {
      expect(edited(4, hex('0404'), 'toggle').at).toBe('0404');
    });

    it('adds hexsides to an edge feature', () => {
      // HexPath writes each hexside canonically: 0303/N is 0302/S.
      expect(edited(3, edge('0303/S'), 'toggle').at).toBe('0302/S, 0303/S');
    });
  });

  describe('extend', () => {
    it('continues the last segment to the clicked atom', () => {
      expect(edited(2, hex('0204'), 'extend').at).toBe('0202 - 0204');
    });

    it('starts a path in an empty feature', () => {
      expect(edited(4, hex('0404'), 'extend').at).toBe('0404');
    });

    it('keeps the hexside a path enters by', () => {
      const source = MAP.replace('"0202 - 0203"', '"0202/N - 0202 - 0203"');
      expect(edited(2, hex('0204'), 'extend', source).at).toBe('0202/N - 0202 - 0204');
    });

    it('refuses to extend a path to the atom it already ends at', () => {
      expect(refusal(2, hex('0203'), 'extend')).toMatch(/already/);
    });
  });

  describe('remove', () => {
    it('splits a path around a removed hex', () => {
      const source = MAP.replace('"0202 - 0203"', '"0202 - 0203 - 0204"');
      expect(edited(2, hex('0203'), 'remove', source).at).toBe('0202, 0204');
    });

    it('keeps the exits at the far ends of a split path', () => {
      const source = MAP.replace('"0202 - 0203"', '"0202/N - 0202 - 0203 - 0204 - 0204/S"');
      expect(edited(2, hex('0203'), 'remove', source).at).toBe('0202/N - 0202, 0204 - 0204/S');
    });

    it('refuses to remove an atom the feature does not have', () => {
      expect(refusal(1, hex('0404'), 'remove')).toMatch(/not part/);
    });
  });

  describe('inline atom labels', () => {
    const labeled = (at: string, path: string) => MAP.replace(at, JSON.stringify(path));
    const woods = (path: string) => labeled('"0202 0303"', path);
    const road = (path: string) => labeled('"0202 - 0203"', path);

    it('keeps the labels of untouched atoms when adding one', () => {
      const source = woods('0202[North Wood] 0303[South Wood]');
      expect(edited(1, hex('0404'), 'toggle', source).at).toBe(
        '0202[North Wood], 0303[South Wood], 0404'
      );
    });

    it('drops the label of a toggled-off atom, for good', () => {
      const source = woods('0202[North Wood] 0303[South Wood]');
      const { yaml, at } = edited(1, hex('0303'), 'toggle', source);
      expect(at).toBe('0202[North Wood]');
      expect(edited(1, hex('0303'), 'toggle', yaml).at).toBe('0202[North Wood], 0303');
    });

    it('keeps labels along a path that is extended', () => {
      const source = road('0202[Start] - 0203[Bend]');
      expect(edited(2, hex('0204'), 'extend', source).at).toBe('0202[Start] - 0203[Bend] - 0204');
    });

    it('keeps the labels on both sides of a removed hex, and drops its own', () => {
      const source = road('0202[A] - 0203[B] - 0204[C]');
      expect(edited(2, hex('0203'), 'remove', source).at).toBe('0202[A], 0204[C]');
    });

    it('keeps the label of the hexside a path enters by', () => {
      const source = road('0202/N[Gate] - 0202 - 0203');
      expect(edited(2, hex('0204'), 'extend', source).at).toBe('0202/N[Gate] - 0202 - 0204');
    });

    it('drops the label of the hexside a path no longer leaves by', () => {
      const source = road('0202 - 0203 - 0203/S[Exit]');
      expect(edited(2, hex('0204'), 'extend', source).at).toBe('0202 - 0204');
    });

    it('keeps the labels of hexsides', () => {
      const source = labeled('"0303/N"', '0303/N[Ford]');
      expect(edited(3, edge('0303/S'), 'toggle', source).at).toBe('0302/S[Ford], 0303/S');
    });
  });

  it('changes only the at: value, keeping quotes, comments and the rest of the file', () => {
    const { yaml } = edited(1, hex('0404'), 'toggle');
    expect(yaml).toBe(MAP.replace('"0202 0303" # woods', '"0202, 0303, 0404" # woods'));
  });

  it('refuses the @all base, other geometries, broken paths and missing features', () => {
    expect(refusal(0, hex('0404'), 'toggle')).toMatch(/@all/);
    expect(refusal(1, edge('0303/S'), 'toggle')).toMatch(/hex feature/);
    expect(refusal(9, hex('0404'), 'toggle')).toMatch(/No feature/);
    const broken = MAP.replace('"0202 0303"', '"0202 ~~"');
    expect(refusal(1, hex('0404'), 'toggle', broken)).toMatch(/Invalid HexPath/);
    const noAt = MAP.replace('  - at: "0202 0303" # woods\n    terrain', '  - terrain');
    expect(refusal(1, hex('0404'), 'toggle', noAt)).toMatch(/no at:/);
  });
});

describe('short paths', () => {
  const at = (from: string, path: string) => MAP.replace(from, JSON.stringify(path));
  const Woods = '"0202 0303"';
  const Road = '"0202 - 0203"';
  const River = '"0303/N"';

  it('joins a straight run of clicked forest hexes', () => {
    const source = at(Woods, '0201, 0202, 0303');
    expect(edited(1, hex('0203'), 'toggle', source).at).toBe('0201, 0202, 0303, 0203');
    expect(edited(1, hex('0203'), 'toggle', at(Woods, '0201, 0202')).at).toBe('0201 - 0203');
  });

  it('drops the waypoints of an extended road', () => {
    expect(edited(2, hex('0205'), 'extend', at(Road, '0202 - 0203 - 0204')).at).toBe('0202 - 0205');
  });

  it('never joins separate hexes of a road, or of a feature with no terrain yet', () => {
    expect(edited(2, hex('0204'), 'toggle', at(Road, '0202, 0203')).at).toBe('0202, 0203, 0204');
    const stub = at(Woods, '0202, 0203').replace('terrain: forest', 'terrain: ');
    expect(edited(1, hex('0204'), 'toggle', stub).at).toBe('0202, 0203, 0204');
  });

  it('joins a run of hexsides', () => {
    const run = hexPath.resolve('0303/N - 0503/N').items;
    const [last, ...others] = [...run].reverse();
    const clicked = hexPath.serialize(
      others.reverse().map((id) => [id]),
      'edge'
    );
    const result = edited(3, { id: last, geometry: 'edge' }, 'toggle', at(River, clicked));
    expect(hexPath.resolve(String(result.at)).items).toEqual(run);
    expect(String(result.at).length).toBeLessThan(clicked.length / 2);
  });

  it('keeps the hexes inside a filled outline', () => {
    const source = at(Woods, '0101 - 0301 - 0303 - 0103 fill');
    const before = hexPath.resolve('0101 - 0301 - 0303 - 0103 fill').items;
    const after = hexPath.resolve(String(edited(1, hex('0505'), 'toggle', source).at)).items;
    expect([...after].sort()).toEqual([...before, hex('0505').id].sort());
    const without = hexPath.resolve(String(edited(1, hex('0202'), 'remove', source).at)).items;
    expect([...without].sort()).toEqual(before.filter((id) => id !== hex('0202').id).sort());
  });

  it('extends the last path written, not a hex inside a filled outline', () => {
    const source = at(Woods, '0101 - 0301 - 0303 - 0103 fill, 0503');
    const before = hexPath.resolve('0101 - 0301 - 0303 - 0103 fill, 0503 - 0505').items;
    const after = hexPath.resolve(String(edited(1, hex('0505'), 'extend', source).at)).items;
    expect([...after].sort()).toEqual([...before].sort());
  });

  it.each(['>', '|', '>-'])('replaces a path written as a %s block', (style) => {
    const source = MAP.replace('"0202 0303" # woods', `${style}\n      0202\n      0303`);
    expect(edited(1, hex('0404'), 'toggle', source).yaml).toBe(
      MAP.replace('"0202 0303" # woods', '"0202, 0303, 0404"')
    );
  });
});

it('keeps a comment beside the header of a block', () => {
  const source = MAP.replace('"0202 0303" # woods', '> # woods\n      0202\n      0303');
  expect(edited(1, hex('0404'), 'toggle', source).yaml).toBe(
    MAP.replace('"0202 0303" # woods', '"0202, 0303, 0404" # woods')
  );
});

describe('simplifyPaths', () => {
  const Features = `features:
  - at: "@all"
    terrain: clear
  - at: 0101 0102 0103 # woods
    terrain: forest
  - at: '0201 0202 0203'
    terrain: road
  - at: "0201 - 0202 - 0203"
    terrain: road
  - at: >
      0501 0502
      0503
    terrain: forest
  - at: "0101 0102 0103"
    label: Line
  - at: "0301 - 0302 - 0303 - 0203 fill"
    terrain: forest
  - at: "0301 ~~"
    terrain: forest
  - at: &shared "0401 0402 0403"
    terrain: forest
  - terrain: forest
`;

  it('shortens what it can, and leaves the rest of the text alone', () => {
    const { source, count } = simplifyPaths(HEADER + Features, model);
    expect(source).toBe(
      HEADER +
        Features.replace('0101 0102 0103 # woods', '"0101 - 0103" # woods')
          .replace('"0201 - 0202 - 0203"', '"0201 - 0203"')
          .replace('>\n      0501 0502\n      0503', '"0501 - 0503"')
    );
    expect(count).toBe(3);
  });

  it('has nothing left to do the second time', () => {
    const { source } = simplifyPaths(HEADER + Features, model);
    expect(simplifyPaths(source, model)).toEqual({ source, count: 0 });
    expect(simplifyPaths(HEADER, model)).toEqual({ source: HEADER, count: 0 });
  });
});

describe('rivers on other maps', () => {
  const riverMap = (layout: string, at: string) => `hexmap: "1.0"
layout:
  orientation: flat-down
  ${layout}
terrain:
  edge:
    river: {}
features:
  - at: "${at}"
    terrain: river
`;
  const click = (source: string, atom: string, mode: AtomEditMode) => {
    const map = MapModel.load(source);
    const [id] = hexPathFor(map).resolve(atom).items;
    return editFeatureAt(source, map, 0, { id, geometry: 'edge' }, mode);
  };
  const edited = (source: string, atom: string, mode: AtomEditMode) => {
    const result = click(source, atom, mode);
    if (!result.ok) throw new Error(result.reason);
    return applyEdit(source, result.edit);
  };

  it('extends a river right across a big map', () => {
    const layout = 'all: "0101 - 4001 - 4040 - 0140 fill"';
    const yaml = edited(riverMap(layout, '0120/N'), '3820/N', 'extend');
    const river = MapModel.load(yaml).features[0];
    expect(river.edgeIds?.length).toBeGreaterThan(50);
  });

  it('writes the labels of the map', () => {
    const layout = 'label: XX.YY\n  all: "01.01 - 05.01 - 05.05 - 01.05 fill"';
    const yaml = edited(riverMap(layout, '03.03/N'), '01.01/N', 'toggle');
    expect(yaml).toMatch(/at: "03\.0\d\/[NS], 01\.01\/N"/);
  });

  it('traces the border of a map that starts at 0000', () => {
    const layout = 'all: "0000 - 0500 - 0505 - 0005 fill"';
    expect(edited(riverMap(layout, '0000/NW'), '0000/SW', 'toggle')).toContain(
      'at: "0000/NW, 0000/SW"'
    );
  });

  it('says so when it cannot write a path, and leaves it alone', () => {
    const layout = 'all: "0101 - 0501 - 0505 - 0105 fill"';
    const source = riverMap(layout, '9999/SE - 9999/S - 9999/SW');
    expect(simplifyPaths(source, MapModel.load(source)).count).toBe(0);
    expect(click(source, '9999/SE', 'remove')).toEqual({
      ok: false,
      reason: expect.stringContaining('cannot be written'),
    });
  });
});

describe.each(SAMPLE_MAPS)('simplifying $name', ({ yaml }) => {
  it('does not change how it is drawn', () => {
    const before = MapModel.load(yaml);
    const { source, count } = simplifyPaths(yaml, before);
    expect(count).toBeGreaterThan(0);
    expect(source.length).toBeLessThan(yaml.length);
    const svgOf = (model: MapModel) => renderSvg(buildRenderGraph(model), 'watercolor');
    expect(svgOf(MapModel.load(source)) === svgOf(before)).toBe(true);
  });
});

describe('atomText', () => {
  it('writes hexes, hexsides and vertices as HexPath atoms that resolve back to them', () => {
    expect(atomText(hexPath, hex('0404'))).toBe('0404');
    expect(atomText(hexPath, edge('0303/S'))).toBe('0303/S');
    const vertex: MapAtom = { id: hexPath.resolve('0303.2').items[0], geometry: 'vertex' };
    expect(hexPath.resolve(atomText(hexPath, vertex)).items).toEqual([vertex.id]);
  });
});

describe('geometryOfPath', () => {
  it('is the geometry a HexPath resolves to, if it names anything', () => {
    expect(geometryOfPath(hexPath, '0202 - 0203')).toBe('hex');
    expect(geometryOfPath(hexPath, '0303/N')).toBe('edge');
    expect(geometryOfPath(hexPath, '')).toBeUndefined();
    expect(geometryOfPath(hexPath, '0202 ~~')).toBeUndefined();
  });
});

describe('appendFeatureStub', () => {
  const stubbed = (source: string, at = '0404') => {
    const stub = appendFeatureStub(source, at);
    const yaml = applyEdit(source, stub.edit);
    const lines = yaml.split('\n');
    return { ...stub, yaml, lines, features: new HexMapDocument(yaml).getFeatures() };
  };

  it('adds a feature with a blank terrain after the last one', () => {
    const { yaml, index, features, lines, terrainLine } = stubbed(MAP);
    expect(index).toBe(5);
    expect(features).toHaveLength(6);
    expect(features[5]).toEqual({ at: '0404', terrain: null });
    expect(yaml.startsWith(MAP)).toBe(true);
    expect(lines[terrainLine - 1]).toBe('    terrain: ');
    expect(lines[terrainLine - 2]).toBe('  - at: "0404"');
  });

  it('matches the indentation of the list', () => {
    const flush = `${HEADER}features:\n- at: "0202"\n  terrain: forest`;
    const { lines, terrainLine, features } = stubbed(flush);
    expect(lines[terrainLine - 2]).toBe('- at: "0404"');
    expect(features.map((f) => f.at)).toEqual(['0202', '0404']);
  });

  it('can start with an empty at:', () => {
    expect(stubbed(MAP, '').features[5]).toEqual({ at: '', terrain: null });
  });

  it('creates the features list when there is none', () => {
    const { features, lines, terrainLine } = stubbed(HEADER);
    expect(features).toEqual([{ at: '0404', terrain: null }]);
    expect(lines[terrainLine - 1]).toBe('    terrain: ');
    expect(stubbed(HEADER.trimEnd()).features).toEqual([{ at: '0404', terrain: null }]);
  });

  it('replaces an empty features list', () => {
    expect(stubbed(`${HEADER}features: []\n`).features).toEqual([{ at: '0404', terrain: null }]);
    expect(stubbed(`${HEADER}features:\n`).features).toEqual([{ at: '0404', terrain: null }]);
  });

  it('loads as a map, so the new feature can be edited at once', () => {
    const { yaml, index } = stubbed(MAP);
    expect(MapModel.load(yaml).features[index].hexIds).toEqual(hex('0404').id.split(' '));
    expect(edited(index, hex('0405'), 'extend', yaml).at).toBe('0404 - 0405');
  });
});
