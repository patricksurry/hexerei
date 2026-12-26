import { MapModel } from '@hexmap/canvas';
import { buildRenderGraph } from '@hexmap/renderer';
import { describe, expect, it } from 'vitest';
import { type AuditIssue, auditMap } from './audit';

/** A 5 × 5 map: 0101–0505, with interior hexes in columns and rows 2–4. */
function graphOf(features: string) {
  return buildRenderGraph(
    MapModel.load(`hexmap: "1.0"
layout:
  orientation: flat-down
  all: "0101 - 0501 - 0505 - 0105 fill"
terrain:
  hex:
    clear: {}
    lake: {}
    road: { kind: path }
    city: { kind: point }
  edge:
    river: {}
features:
  - at: "@all"
    terrain: clear
${features}`)
  );
}

const isWater = (terrain: string) => terrain === 'lake';

function labelsOf(issues: AuditIssue[], kind: AuditIssue['kind']): string[] {
  return issues
    .filter((issue) => issue.kind === kind)
    .map((issue) => issue.hexLabel)
    .sort();
}

function dangling(features: string): string[] {
  return labelsOf(auditMap(graphOf(features), { isWater }), 'dangling-endpoint');
}

describe('auditMap: hex paths', () => {
  it('flags both ends of a road that stops in the middle of nowhere', () => {
    expect(dangling('  - at: "0202 - 0403"\n    terrain: road\n')).toEqual(['0202', '0403']);
  });

  it('accepts an end at a settlement', () => {
    const features =
      '  - at: "0202 - 0403"\n    terrain: road\n  - at: "0403"\n    terrain: city\n    label: Town\n';
    expect(dangling(features)).toEqual(['0202']);
  });

  it('accepts an end on the edge of the map', () => {
    expect(dangling('  - at: "0101 - 0403"\n    terrain: road\n')).toEqual(['0403']);
  });

  it('accepts an end beside water', () => {
    const features =
      '  - at: "0404"\n    terrain: lake\n  - at: "0202 - 0403"\n    terrain: road\n';
    expect(dangling(features)).toEqual(['0202']);
  });

  it('accepts an end that meets another path', () => {
    const features =
      '  - at: "0202 - 0303"\n    terrain: road\n  - at: "0303 - 0404"\n    terrain: road\n';
    expect(dangling(features)).toEqual(['0202', '0404']);
  });

  it('accepts an end that leaves through a hexside', () => {
    expect(dangling('  - at: "0202/N - 0202 - 0403"\n    terrain: road\n')).toEqual(['0403']);
  });

  it('places each flag on the center of its hex', () => {
    const graph = graphOf('  - at: "0202 - 0403"\n    terrain: road\n');
    const [issue] = auditMap(graph, { isWater }).filter((i) => i.hexLabel === '0202');
    const hex = graph.hexes.find((h) => h.label === '0202');
    expect(issue.position).toEqual(hex?.center);
  });
});

describe('auditMap: edge chains', () => {
  it('flags both ends of a river that runs between interior hexes', () => {
    const issues = auditMap(graphOf('  - at: "0303/N - 0303/NE"\n    terrain: river\n'), {
      isWater,
    });
    expect(issues.filter((i) => i.kind === 'dangling-endpoint')).toHaveLength(2);
  });

  it('accepts a river running off the edge of the map', () => {
    const issues = auditMap(graphOf('  - at: "0101/N"\n    terrain: river\n'), { isWater });
    expect(issues).toEqual([]);
  });

  it('accepts a river flowing into water', () => {
    const features =
      '  - at: "0303"\n    terrain: lake\n  - at: "0303/N - 0303/NE"\n    terrain: river\n';
    expect(auditMap(graphOf(features), { isWater })).toEqual([]);
  });
});

describe('auditMap: settlements', () => {
  it('flags settlements without a name', () => {
    const issues = auditMap(graphOf('  - at: "0303"\n    terrain: city\n'), { isWater });
    expect(labelsOf(issues, 'unlabeled-settlement')).toEqual(['0303']);
    expect(issues[0].message).toMatch(/name/);
  });

  it('is quiet about named settlements', () => {
    const graph = graphOf('  - at: "0303"\n    terrain: city\n    label: Tula\n');
    expect(auditMap(graph, { isWater })).toEqual([]);
  });
});
