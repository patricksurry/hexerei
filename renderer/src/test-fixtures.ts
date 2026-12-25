import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MapModel } from '@hexmap/canvas';
import type { Hex } from '@hexmap/core';
import { buildRenderGraph } from './render-graph.js';
import type { Point, RenderGraph } from './types.js';

export const SIZE = 10;

/** Loads a 5x5 map with the given feature lines appended to an all-clear base. */
export function loadMap(features: string[], orientation: Hex.Orientation = 'flat-down'): MapModel {
  return MapModel.load(`
hexmap: "1.0"
layout:
  orientation: ${orientation}
  all: "0101 - 0501 - 0505 - 0105 fill"
terrain:
  hex:
    clear: {}
    forest: {}
    water: {}
    fortification: { modifier: true }
    city: { modifier: true }
    german_setup: { modifier: true }
    road: { path: true, modifier: true }
    trail: { kind: path }
    oil_field: { kind: point }
    minor_town: { kind: point, modifier: false }
    big_town: { kind: point, modifier: false }
    supply_setup: { kind: point }
    lone_city: { kind: area }
  edge:
    river: {}
    canal: {}
  vertex:
    bridge: {}
features:
  - { at: "@all", terrain: clear }
${features.map((f) => `  - { ${f} }`).join('\n')}
`);
}

export function graphOf(features: string[], orientation?: Hex.Orientation): RenderGraph {
  return buildRenderGraph(loadMap(features, orientation), { hexSize: SIZE });
}

function loadDefinition(name: string): MapModel {
  return MapModel.load(
    readFileSync(join(__dirname, `../../maps/definitions/${name}.hexmap.yaml`), 'utf-8')
  );
}

export function loadBattleForMoscow(): MapModel {
  return loadDefinition('battle-for-moscow');
}

export function loadRussianCampaign(): MapModel {
  return loadDefinition('russian-campaign');
}

export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
