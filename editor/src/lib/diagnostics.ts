/**
 * Checks a `.hexmap.yaml` source as the user types: YAML syntax, required fields, terrain
 * vocabulary keys, feature HexPaths and terrain references. Also records which lines each feature
 * occupies, which links the YAML cursor and the map in both directions.
 */
import type { Diagnostic } from '@codemirror/lint';
import { MapModel } from '@hexmap/canvas';
import {
  type GeometryType,
  HexMapDocument,
  HexMapLoader,
  type HexMesh,
  HexPath,
  isValidTerrainKey,
  type TerrainVocabulary,
} from '@hexmap/core';
import { type Document, isMap, isSeq } from 'yaml';
import { readMapExtension } from './map-extension';
import { pairOf, type Range, rangeOf, stringValue } from './yaml-ast';

type Severity = Diagnostic['severity'];

export interface HexmapDiagnostic {
  /** Character offsets of the underlined text. */
  from: number;
  to: number;
  /** 1-based, like CodeMirror's lines. */
  line: number;
  /** 1-based. */
  column: number;
  severity: Severity;
  message: string;
}

/** The lines (1-based, inclusive) of one entry of `features:`. */
export interface FeatureLineRange {
  index: number;
  startLine: number;
  endLine: number;
  /** The line of its `at:` field. */
  atLine?: number;
}

export interface HexmapAnalysis {
  diagnostics: HexmapDiagnostic[];
  featureLineRanges: FeatureLineRange[];
  /** The map to render, or null when the source is too broken to load. */
  model: MapModel | null;
}

const GEOMETRIES: readonly GeometryType[] = ['hex', 'edge', 'vertex'];

/** Converts offsets to 1-based lines and columns. */
class LineIndex {
  private starts = [0];

  constructor(source: string) {
    for (let i = 0; i < source.length; i++) {
      if (source[i] === '\n') this.starts.push(i + 1);
    }
  }

  line(offset: number): number {
    let low = 0;
    let high = this.starts.length - 1;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      if (this.starts[mid] <= offset) low = mid;
      else high = mid - 1;
    }
    return low + 1;
  }

  column(offset: number): number {
    return offset - this.starts[this.line(offset) - 1] + 1;
  }
}

class Analyzer {
  readonly diagnostics: HexmapDiagnostic[] = [];

  private readonly lines: LineIndex;

  constructor(private readonly source: string) {
    this.lines = new LineIndex(source);
  }

  report(range: Range, severity: Severity, message: string): void {
    const [from, to] = range;
    const line = this.lines.line(from);
    this.diagnostics.push({ from, to, line, column: this.lines.column(from), severity, message });
  }

  hasErrors(): boolean {
    return this.diagnostics.some((d) => d.severity === 'error');
  }

  syntax(doc: Document): void {
    for (const error of doc.errors) {
      const [from, to] = error.pos;
      // The editor shows where the error is, so drop the parser's position and code frame.
      this.report([from, Math.max(from, to)], 'error', error.message.split(' at line')[0]);
    }
  }

  requiredFields(doc: Document): void {
    const root = doc.contents;
    if (!pairOf(root, 'hexmap')) {
      this.report([0, 0], 'error', 'Missing required field "hexmap" (the format version)');
    }
    const layout = pairOf(root, 'layout');
    if (!layout) {
      this.report([0, 0], 'error', 'Missing required section "layout"');
      return;
    }
    for (const field of ['orientation', 'all']) {
      if (!pairOf(layout.value, field)) {
        this.report(rangeOf(layout.key), 'error', `Missing required field "layout.${field}"`);
      }
    }
  }

  terrainKeys(doc: Document): void {
    const terrain = pairOf(doc.contents, 'terrain');
    for (const geometry of GEOMETRIES) {
      const section = pairOf(terrain?.value, geometry)?.value;
      if (!isMap(section)) continue;
      for (const { key } of section.items) {
        const name = stringValue(key);
        if (name !== undefined && !isValidTerrainKey(name)) {
          this.report(
            rangeOf(key),
            'error',
            `Invalid terrain key "${name}": use lowercase snake_case, e.g. "dark_forest"`
          );
        }
      }
    }
  }

  lineRanges(doc: Document): FeatureLineRange[] {
    const features = pairOf(doc.contents, 'features')?.value;
    if (!isSeq(features)) return [];
    return features.items.map((item, index) => {
      const [from, to] = rangeOf(item);
      const at = pairOf(item, 'at');
      return {
        index,
        startLine: this.lines.line(from),
        // The range of a block ends past its last newline.
        endLine: this.lines.line(Math.max(from, to - 1)),
        ...(at && { atLine: this.lines.line(rangeOf(at.value)[0]) }),
      };
    });
  }

  /** Resolves the layout's hexes alone, so features can be checked one by one. */
  emptyMesh(doc: Document): HexMesh | null {
    const bare = doc.clone();
    bare.delete('features');
    try {
      return HexMapLoader.load(bare.toString());
    } catch (error) {
      const all = pairOf(pairOf(doc.contents, 'layout')?.value, 'all');
      this.report(rangeOf(all?.value), 'error', `Invalid layout.all: ${messageOf(error)}`);
      return null;
    }
  }

  /** Returns the indices of features whose HexPath does not parse. */
  features(doc: Document, hexPath: HexPath, mesh: HexMesh): number[] {
    const features = pairOf(doc.contents, 'features')?.value;
    if (!isSeq(features)) return [];
    const vocabulary = new HexMapDocument(this.source).getTerrain();
    return features.items.flatMap((item, index) => {
      const geometry = this.featureHexPath(pairOf(item, 'at')?.value, hexPath, mesh);
      this.featureTerrain(pairOf(item, 'terrain')?.value, geometry, vocabulary);
      return geometry === null ? [index] : [];
    });
  }

  /** The geometry the `at:` value resolves to: undefined without one, null when broken. */
  private featureHexPath(
    atNode: unknown,
    hexPath: HexPath,
    mesh: HexMesh
  ): GeometryType | undefined | null {
    const at = stringValue(atNode);
    if (at === undefined) return undefined;
    try {
      const result = hexPath.resolve(at);
      const offMap = result.type === 'hex' ? result.items.filter((id) => !mesh.getHex(id)) : [];
      if (offMap.length > 0) {
        const count = offMap.length === 1 ? '1 hex is' : `${offMap.length} hexes are`;
        this.report(rangeOf(atNode), 'warning', `${count} off the map`);
      }
      return result.type;
    } catch (error) {
      this.report(rangeOf(atNode), 'error', `Invalid HexPath: ${messageOf(error)}`);
      return null;
    }
  }

  /** Warns about values of the editor's own block that it has to ignore. */
  extension(doc: Document, hexPath: HexPath, mesh: HexMesh): void {
    const { problems, underlay } = readMapExtension(doc.contents, this.source);
    for (const { range, message } of problems) this.report(range, 'warning', message);
    for (const { label, range } of underlay?.anchors ?? []) {
      if (!isHexOnMap(label, hexPath, mesh)) {
        this.report(range ?? [0, 0], 'warning', `No hex ${label} on this map`);
      }
    }
  }

  /** Warns about terrain keys the vocabulary does not define for the feature's geometry. */
  private featureTerrain(
    terrainNode: unknown,
    geometry: GeometryType | undefined | null,
    vocabulary: TerrainVocabulary
  ): void {
    for (const key of stringValue(terrainNode)?.split(/\s+/).filter(Boolean) ?? []) {
      const known = (g: GeometryType) => Object.hasOwn(vocabulary[g] ?? {}, key);
      const isKnown = geometry ? known(geometry) : GEOMETRIES.some(known);
      if (isKnown) continue;
      const scope = geometry ? `${geometry} terrain` : 'terrain';
      const message = `Unknown ${scope} "${key}": define it under terrain.${geometry ?? 'hex'}`;
      this.report(rangeOf(terrainNode), 'warning', message);
    }
  }
}

function isHexOnMap(label: string, hexPath: HexPath, mesh: HexMesh): boolean {
  try {
    const { type, items } = hexPath.resolve(label);
    return type === 'hex' && items.length === 1 && mesh.getHex(items[0]) !== undefined;
  } catch {
    return false;
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Loads the map with broken features emptied, so they render as nothing yet keep their index. */
function loadModel(doc: Document, broken: number[]): MapModel {
  const sanitized = doc.clone();
  for (const index of broken) sanitized.setIn(['features', index, 'at'], '');
  return MapModel.load(sanitized.toString());
}

export function analyzeHexmap(source: string): HexmapAnalysis {
  const doc = new HexMapDocument(source).raw;
  const analyzer = new Analyzer(source);
  analyzer.syntax(doc);
  if (analyzer.hasErrors()) {
    return { diagnostics: analyzer.diagnostics, featureLineRanges: [], model: null };
  }
  const featureLineRanges = analyzer.lineRanges(doc);
  analyzer.requiredFields(doc);
  analyzer.terrainKeys(doc);
  const mesh = analyzer.hasErrors() ? null : analyzer.emptyMesh(doc);
  let model: MapModel | null = null;
  if (mesh) {
    // The same coordinate options as MapModel, so both resolve every HexPath alike.
    const layout = new HexMapDocument(source).getLayout();
    const hexPath = new HexPath(mesh, {
      labelFormat: layout.label || 'XXYY',
      orientation: layout.orientation,
      firstCol: 0,
      firstRow: 0,
    });
    const broken = analyzer.features(doc, hexPath, mesh);
    analyzer.extension(doc, hexPath, mesh);
    try {
      model = loadModel(doc, broken);
    } catch (error) {
      analyzer.report([0, 0], 'error', `Could not load the map: ${messageOf(error)}`);
    }
  }
  return { diagnostics: analyzer.diagnostics, featureLineRanges, model };
}

/** The feature whose YAML block contains the line, if any. */
export function featureAtLine(ranges: FeatureLineRange[], line: number): number | undefined {
  return ranges.find((r) => r.startLine <= line && line <= r.endLine)?.index;
}

/** The line of a feature's `at:` field, if it has one. */
export function atLineOfFeature(ranges: FeatureLineRange[], index: number): number | undefined {
  return ranges[index]?.atLine;
}
