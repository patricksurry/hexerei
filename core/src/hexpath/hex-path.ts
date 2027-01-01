import * as Hex from '../math/hex-math.js';
import type { MeshMap } from '../mesh/types.js';
import type { GeometryType, HexPathResult, SegmentExits } from './types.js';

enum ParseMode {
  ADD = 'include',
  SUB = 'exclude',
}

/** A resolved absolute atom, with the hex its label names (either side, for an edge). */
interface ResolvedAtom {
  id: string;
  type: GeometryType;
  hex: Hex.Cube;
}

/** A segment under construction, paired with the hexsides it enters/leaves by. */
interface SegmentWithExits {
  ids: string[];
  exits: SegmentExits;
}

interface Cursor {
  lastHex: Hex.Cube | null;
  segmentStart: Hex.Cube | null;
  type: GeometryType | null;
  mode: ParseMode;
  floatingSteps: { dir: number; count: number }[];
  currentSegment: string[];
  currentExits: SegmentExits;
  pendingConnector: 'none' | 'standard' | 'flipped';
}

/**
 * Extended layout type that includes optional coordinate configuration.
 * Used for parsing grid configuration from various sources.
 */
interface LayoutWithCoordinates {
  label?: string;
  orientation?: Hex.Orientation;
  coordinates?: {
    label?: string;
    first?: [number, number];
  };
}

/**
 * Type guard to check if a value has the shape of LayoutWithCoordinates.
 */
function isLayoutLike(value: unknown): value is LayoutWithCoordinates {
  if (typeof value !== 'object' || value === null) return false;
  const obj = value as Record<string, unknown>;

  // Check optional properties have correct types if present
  if ('label' in obj && typeof obj.label !== 'string') return false;
  if ('orientation' in obj && typeof obj.orientation !== 'string') return false;

  if ('coordinates' in obj) {
    const coords = obj.coordinates;
    if (typeof coords !== 'object' || coords === null) return false;
    const coordsObj = coords as Record<string, unknown>;

    if ('label' in coordsObj && typeof coordsObj.label !== 'string') return false;
    if ('first' in coordsObj) {
      const { first } = coordsObj;
      if (!Array.isArray(first) || first.length !== 2) return false;
      if (typeof first[0] !== 'number' || typeof first[1] !== 'number') return false;
    }
  }

  return true;
}

/** Stands in for a lifted `[label]`, numbered, while a HexPath is split into tokens. */
const LABEL_MARK = '';
const MARKED_TOKEN = /^(.*?)(\d+)$/;
const MARKS = /(\d+)/g;

/** HexPath tokens, each with the inline label (`ATOM[Label]`) that followed it, if any. */
interface Tokens {
  tokens: string[];
  labels: (string | undefined)[];
}

/**
 * Lifts each `[label]` out of a HexPath, leaving a numbered mark in its place, so that labels
 * may hold whitespace and connector characters.
 */
function liftLabels(path: string): { text: string; labels: string[] } {
  const labels: string[] = [];
  let text = '';
  for (let i = 0; i < path.length; i++) {
    if (path[i] === ']') throw new Error(`Unexpected ']' at position ${i}`);
    if (path[i] !== '[') {
      text += path[i];
      continue;
    }
    const end = path.indexOf(']', i + 1);
    if (end === -1) throw new Error(`Unclosed '[' in atom label at position ${i}`);
    const raw = path.slice(i + 1, end);
    if (raw.includes('[')) throw new Error(`Nested '[' in atom label '[${raw}]'`);
    const label = raw.trim();
    if (label === '') throw new Error(`Empty atom label '[${raw}]' at position ${i}`);
    text += `${LABEL_MARK}${labels.length}${LABEL_MARK}`;
    labels.push(label);
    i = end;
  }
  return { text, labels };
}

/** Relative steps: 3n, 2ne, sw, 3*s, etc. */
const STEP = /^(\d*)\*?(n|ne|se|s|sw|nw|e|w)$/i;

/** What a path may hold, besides atoms, for `simplify` to touch it. */
const PLAIN_OPERATORS: readonly string[] = ['-', '~', ','];

/** Options passed to HexPath constructor — all fields optional (defaults applied). */
export interface HexPathOptions {
  labelFormat?: string; // "CCRR", "RRCC", "Axx", etc.
  orientation?: Hex.Orientation;
  firstCol?: number;
  firstRow?: number;
  context?: Map<string, string[]>;
}

/** Resolved options with defaults applied — non-optional fields guaranteed. */
interface ResolvedHexPathOptions {
  labelFormat: string;
  orientation: Hex.Orientation;
  firstCol: number;
  firstRow: number;
  context?: Map<string, string[]>;
}

/** The furthest index that a route from `ids[from]` reaches by way of exactly the ids between. */
type Reach = (ids: string[], from: number) => number;

/** The ids of a connected segment that its route cannot do without. */
function waypointsOf(ids: string[], reach: Reach): string[] {
  const waypoints = [ids[0]];
  for (let at = 0; at < ids.length - 1; ) {
    at = Math.max(at + 1, reach(ids, at));
    waypoints.push(ids[at]);
  }
  return waypoints;
}

/** The shortest run of atoms worth connecting: two are no shorter for it. */
const MIN_RUN = 3;

/** Connects each run of atoms, from whatever segments, that one route names in order. */
function joinRuns(segments: string[][], reach: Reach): string[][] {
  const ids = segments.flat();
  /** Where a new segment starts. */
  const starts = new Set<number>();
  let offset = 0;
  for (const segment of segments) {
    starts.add(offset);
    offset += segment.length;
  }
  for (let at = 0; at < ids.length; ) {
    const end = reach(ids, at);
    const isRun = end - at + 1 >= MIN_RUN;
    if (isRun) for (let i = at + 1; i <= end; i++) starts.delete(i);
    at = isRun ? end : at + 1;
  }
  const bounds = [...starts, ids.length];
  return bounds.slice(1).map((end, i) => ids.slice(bounds[i], end));
}

/** Whether two results name the same atoms alike; if `joinable`, however they are connected. */
function isSamePath(a: HexPathResult, b: HexPathResult, joinable: boolean): boolean {
  const described = ({ segments, ...rest }: HexPathResult) =>
    JSON.stringify([rest, joinable || segments]);
  return described(a) === described(b);
}

export class HexPath {
  /**
   * === HexPath Mutation Pattern ===
   *
   * All code that builds or modifies HexPath strings MUST use:
   *   1. resolve(string) -> HexPathResult { items, segments, type, segmentExits? }
   *   2. Modify the segments array (append, remove, reorder), keeping
   *      segmentExits index-aligned with it
   *   3. serialize(segments, type, segmentExits) -> canonical string
   *
   * NEVER build HexPath strings via string concatenation or regex.
   */
  private mesh: MeshMap;

  private options: ResolvedHexPathOptions;

  constructor(mesh: MeshMap, options?: HexPathOptions) {
    this.mesh = mesh;
    const rawLayout: unknown = mesh.layout;
    const layout: LayoutWithCoordinates = isLayoutLike(rawLayout) ? rawLayout : {};

    this.options = {
      labelFormat: options?.labelFormat || layout.label || layout.coordinates?.label || 'XXYY',
      orientation: options?.orientation ?? layout.orientation ?? 'flat-down',
      firstCol: options?.firstCol ?? layout.coordinates?.first?.[0] ?? 1,
      firstRow: options?.firstRow ?? layout.coordinates?.first?.[1] ?? 1,
      context: options?.context,
    };
  }

  /**
   * Resolves a HexPath string into a structured result.
   */
  resolve(path: string): HexPathResult {
    if (path === '@all') {
      return {
        type: 'hex',
        items: Array.from(this.mesh.getAllHexes()).map((a) => a.id),
        segments: [],
      };
    }

    const items = new Set<string>();
    const pathOrder: string[] = [];
    const segments: SegmentWithExits[] = [];
    const cursor: Cursor = {
      lastHex: null,
      segmentStart: null,
      type: null,
      mode: ParseMode.ADD,
      floatingSteps: [],
      currentSegment: [],
      currentExits: {},
      pendingConnector: 'none',
    };

    const { tokens, labels } = this.tokenize(path);
    const atomLabels = new Map<string, string>();
    /** Names the atom `id` after the token at `index`, when that token carries a label. */
    const labelAtom = (id: string, index: number) => {
      const label = labels[index];
      if (label !== undefined && cursor.mode === ParseMode.ADD) atomLabels.set(id, label);
    };

    /** Remove all occurrences of an id from pathOrder */
    const removeFromPathOrder = (id: string) => {
      let idx = pathOrder.indexOf(id);
      while (idx !== -1) {
        pathOrder.splice(idx, 1);
        idx = pathOrder.indexOf(id);
      }
    };

    /** Remove excluded IDs from existing segments, splitting as needed */
    const splitSegmentsOnExclude = (excludedIds: Set<string>) => {
      const newSegments = segments.flatMap((seg) => this.splitSegment(seg, excludedIds));
      segments.length = 0;
      segments.push(...newSegments);
    };

    const applyIds = (ids: string[]) => {
      if (cursor.mode === ParseMode.ADD) {
        ids.forEach((id) => {
          items.add(id);
          pathOrder.push(id);
        });
        cursor.currentSegment.push(...ids);
      } else {
        const excludedSet = new Set<string>();
        ids.forEach((id) => {
          items.delete(id);
          removeFromPathOrder(id);
          excludedSet.add(id);
        });
        splitSegmentsOnExclude(excludedSet);
      }
    };

    /** Flush the current segment to the segments array */
    const flushSegment = () => {
      if (cursor.currentSegment.length > 0) {
        segments.push({ ids: [...cursor.currentSegment], exits: cursor.currentExits });
      }
      cursor.currentExits = {};
    };

    /** A trailing edge atom ends its segment: nothing may connect to it. */
    const assertNotExited = (token: string) => {
      if (cursor.currentExits.endEdge !== undefined) {
        throw new Error(
          `Inconsistent geometry type: '${token}' follows an edge atom, which is only allowed at the start or end of a hex path`
        );
      }
    };

    const handleCloseOrFill = (flip: boolean, doFill: boolean) => {
      assertNotExited(doFill ? 'fill' : 'close');
      if (cursor.segmentStart && cursor.lastHex) {
        const pathBack = this.resolveShortestPath(cursor.lastHex, cursor.segmentStart, flip);
        const ids = pathBack.slice(1).map((c) => this.formatId(c));
        applyIds(ids);

        if (doFill) {
          const interior = this.fill(cursor.currentSegment);
          if (cursor.mode === ParseMode.ADD) {
            interior.forEach((id) => {
              items.add(id);
            });
          } else {
            interior.forEach((id) => {
              items.delete(id);
              removeFromPathOrder(id);
            });
          }
        }
      }
      flushSegment();
      cursor.lastHex = null;
      cursor.segmentStart = null;
      cursor.currentSegment = [];
      cursor.pendingConnector = 'none';
    };

    for (const [tokenIndex, token] of tokens.entries()) {
      if (token === 'include') {
        flushSegment();
        cursor.mode = ParseMode.ADD;
        cursor.lastHex = null;
        cursor.segmentStart = null;
        cursor.currentSegment = [];
        continue;
      }
      if (token === 'exclude') {
        flushSegment();
        cursor.mode = ParseMode.SUB;
        cursor.lastHex = null;
        cursor.segmentStart = null;
        cursor.currentSegment = [];
        continue;
      }
      if (token === '-' || token === '~') {
        // Validate: no consecutive connectors
        if (cursor.pendingConnector !== 'none') {
          throw new Error(`Consecutive connectors: '${token}' follows a pending connector`);
        }
        // Allow connector when floating steps are pending (e.g. '1n - 0101')
        // Validate: connector requires a left-hand operand (or pending floating steps)
        if (cursor.lastHex === null && cursor.floatingSteps.length === 0) {
          throw new Error(`Connector '${token}' has no left-hand operand`);
        }
        assertNotExited(token);
        cursor.pendingConnector = token === '-' ? 'standard' : 'flipped';
        continue;
      }
      if (token === ',') {
        flushSegment();
        cursor.lastHex = null;
        cursor.segmentStart = null;
        cursor.currentSegment = [];
        cursor.pendingConnector = 'none';
        continue;
      }

      if (token === 'close') {
        handleCloseOrFill(false, false);
        continue;
      }
      if (token === '~close') {
        handleCloseOrFill(true, false);
        continue;
      }
      if (token === 'fill') {
        handleCloseOrFill(false, true);
        continue;
      }
      if (token === '~fill') {
        handleCloseOrFill(true, true);
        continue;
      }

      const stepMatch = token.match(STEP);
      if (stepMatch) {
        const count = parseInt(stepMatch[1] || '1', 10);
        const dir = this.parseDirection(stepMatch[2]);
        if (cursor.lastHex) {
          if (cursor.pendingConnector === 'none') {
            flushSegment();
            cursor.segmentStart = null;
            cursor.currentSegment = [];
          }
          // Capture the first stepped hex for correct segment anchor
          let firstStepped: Hex.Cube | null = null;
          for (let i = 0; i < count; i++) {
            cursor.lastHex = Hex.hexNeighbor(cursor.lastHex, dir);
            if (i === 0) firstStepped = cursor.lastHex;
            applyIds([this.formatId(cursor.lastHex)]);
          }
          if (!cursor.segmentStart && firstStepped) cursor.segmentStart = firstStepped;
        } else {
          cursor.floatingSteps.push({ dir, count });
        }
        cursor.pendingConnector = 'none';
        continue;
      }

      const resolved = this.resolveAtom(token);
      if (resolved) {
        const { id, type } = resolved;
        labelAtom(id, tokenIndex);

        if (this.isTrailingExit(cursor, type)) {
          const { lastHex } = cursor;
          const terminal = this.exitHex(resolved, lastHex);
          const flip = cursor.pendingConnector === 'flipped';
          const route = this.resolveShortestPath(lastHex, terminal, flip);
          applyIds(route.slice(1).map((c) => this.formatId(c)));
          cursor.lastHex = terminal;
          cursor.currentExits.endEdge = id;
          cursor.pendingConnector = 'none';
          continue;
        }

        const nextHex = this.leadingExitTarget(cursor, type, tokens, tokenIndex);
        if (nextHex) {
          const start = this.exitHex(resolved, nextHex);
          flushSegment();
          cursor.type = 'hex';
          cursor.currentExits = { startEdge: id };
          cursor.segmentStart = start;
          cursor.lastHex = start;
          cursor.currentSegment = [];
          applyIds([this.formatId(start)]);
          continue;
        }

        if (cursor.type === null) cursor.type = type;
        else if (cursor.type !== type)
          throw new Error(`Inconsistent geometry type: expected ${cursor.type}, got ${type}`);

        const cube = this.getCubeFromId(id);

        if (cursor.lastHex === null && cursor.floatingSteps.length > 0) {
          let startPoint = cube;
          for (let i = cursor.floatingSteps.length - 1; i >= 0; i--) {
            const { dir, count } = cursor.floatingSteps[i];
            const oppositeDir = (dir + 3) % 6;
            for (let j = 0; j < count; j++) {
              startPoint = Hex.hexNeighbor(startPoint, oppositeDir);
            }
          }
          cursor.lastHex = startPoint;
          if (!cursor.segmentStart) cursor.segmentStart = startPoint;
          applyIds([this.formatId(startPoint)]);

          for (const { dir, count } of cursor.floatingSteps) {
            for (let j = 0; j < count; j++) {
              cursor.lastHex = Hex.hexNeighbor(cursor.lastHex, dir);
              applyIds([this.formatId(cursor.lastHex)]);
            }
          }
          cursor.floatingSteps = [];
        }

        if (cursor.lastHex && cursor.pendingConnector !== 'none') {
          const flip = cursor.pendingConnector === 'flipped';
          if (cursor.type === 'edge' && cursor.currentSegment.length > 0) {
            const lastEdgeId = cursor.currentSegment[cursor.currentSegment.length - 1];
            const edgePath = this.resolveEdgeShortestPath(lastEdgeId, id, flip);
            if (!edgePath) {
              const [from, to] = [lastEdgeId, id].map((edge) => this.idToAtom(edge, 'edge'));
              throw new Error(`Hexsides ${from} and ${to} are too far apart to connect`);
            }
            applyIds(edgePath.slice(1));
          } else {
            const pathBetween = this.resolveShortestPath(cursor.lastHex, cube, flip);
            applyIds(pathBetween.slice(1).map((c) => this.formatId(c)));
          }
        } else {
          flushSegment();
          cursor.segmentStart = cube;
          cursor.currentSegment = [];
          applyIds([id]);
        }
        cursor.lastHex = cube;
        cursor.pendingConnector = 'none';
      } else {
        throw new Error(`Unrecognized token: '${token}'`);
      }
    }

    // Flush final segment
    flushSegment();

    const exitIds = new Set(segments.flatMap(({ exits }) => [exits.startEdge, exits.endEdge]));
    exitIds.delete(undefined);
    // Atoms excluded after being labeled lose their labels.
    const labeled = [...atomLabels].filter(([id]) => items.has(id) || exitIds.has(id));
    return {
      type: cursor.type || 'hex',
      items: Array.from(items),
      path: pathOrder,
      segments: segments.map(({ ids }) => ids),
      ...(exitIds.size > 0 && { segmentExits: segments.map(({ exits }) => exits) }),
      ...(labeled.length > 0 && { atomLabels: Object.fromEntries(labeled) }),
    };
  }

  /** True when an atom of `type` ends the connected hex path under the cursor with an edge. */
  private isTrailingExit(
    cursor: Cursor,
    type: GeometryType
  ): cursor is Cursor & { lastHex: Hex.Cube } {
    return (
      type === 'edge' &&
      cursor.type === 'hex' &&
      cursor.mode === ParseMode.ADD &&
      cursor.lastHex !== null &&
      cursor.pendingConnector !== 'none'
    );
  }

  /**
   * If the edge atom at `index` begins a hex path (i.e. it is connected to a
   * following hex atom), returns that next hex; otherwise null.
   */
  private leadingExitTarget(
    cursor: Cursor,
    type: GeometryType,
    tokens: string[],
    index: number
  ): Hex.Cube | null {
    const startsHexSegment =
      type === 'edge' &&
      cursor.type !== 'edge' &&
      cursor.mode === ParseMode.ADD &&
      cursor.pendingConnector === 'none' &&
      cursor.floatingSteps.length === 0;
    if (!startsHexSegment) return null;

    const connector = tokens[index + 1];
    const nextToken = tokens[index + 2];
    if ((connector !== '-' && connector !== '~') || nextToken === undefined) return null;
    const next = this.resolveAtom(nextToken);
    return next?.type === 'hex' ? next.hex : null;
  }

  /**
   * Chooses the hex on which an edge-terminated path starts/ends.
   *
   * - Explicit form: the adjacent path hex already borders the edge, so use it.
   * - Short form: use the hex named by the edge atom, unless that is off-map
   *   and the hex on the other side of the edge is on-map.
   */
  private exitHex(edge: ResolvedAtom, pathHex: Hex.Cube): Hex.Cube {
    if (Hex.boundaryDirection(pathHex, edge.id) !== null) return pathHex;
    if (this.mesh.getHex(this.formatId(edge.hex))) return edge.hex;
    const { hexA, hexB } = Hex.parseBoundaryId(edge.id);
    const onMap = [hexA, hexB].find((c) => c !== null && this.mesh.getHex(this.formatId(c)));
    return onMap ?? edge.hex;
  }

  /** Splits a segment around excluded IDs; exits survive only with their terminal hex. */
  private splitSegment(segment: SegmentWithExits, excludedIds: Set<string>): SegmentWithExits[] {
    const { ids, exits } = segment;
    const pieces: SegmentWithExits[] = [];
    let current: SegmentWithExits | null = null;
    ids.forEach((id, i) => {
      if (excludedIds.has(id)) {
        current = null;
        return;
      }
      if (!current) {
        current = { ids: [], exits: {} };
        pieces.push(current);
      }
      current.ids.push(id);
      if (i === 0 && exits.startEdge) current.exits.startEdge = exits.startEdge;
      if (i === ids.length - 1 && exits.endEdge) current.exits.endEdge = exits.endEdge;
    });
    return pieces;
  }

  /**
   * Convert an internal geometry ID back to a HexPath atom string.
   *
   * - hex: cube ID "q,r,s" -> user label e.g. "0101"
   * - edge: boundary ID "q1,r1,s1|q2,r2,s2" -> "label/DIR"
   * - vertex: vertex ID "q1,r1,s1^q2,r2,s2^q3,r3,s3" -> "label.corner"
   */
  idToAtom(id: string, type: GeometryType): string {
    const { labelFormat, orientation, firstCol, firstRow } = this.options;
    const top = Hex.orientationTop(orientation);

    if (type === 'hex') {
      const cube = Hex.hexFromId(id);
      return Hex.formatHexLabel(cube, labelFormat, orientation, firstCol, firstRow);
    }

    if (type === 'edge') {
      const { hexA, direction } = Hex.parseBoundaryId(id);
      const dir = direction ?? Hex.boundaryDirection(hexA, id);
      return dir === null ? this.idToAtom(Hex.hexId(hexA), 'hex') : this.formatEdgeAtom(hexA, dir);
    }

    if (type === 'vertex') {
      const parts = Hex.parseVertexId(id);
      const label = Hex.formatHexLabel(parts[0], labelFormat, orientation, firstCol, firstRow);
      const isPointy = top === 'pointy';
      for (let i = 0; i < 6; i++) {
        const n1 = Hex.hexId(Hex.hexNeighbor(parts[0], i));
        const n2 = Hex.hexId(Hex.hexNeighbor(parts[0], (i + 1) % 6));
        const ids = parts.map(Hex.hexId);
        if (ids.includes(n1) && ids.includes(n2)) {
          return `${label}.${(i - (isPointy ? 1 : 0) + 6) % 6}`;
        }
      }
      return label;
    }

    return id; // fallback
  }

  /**
   * Serialize structured segments back to a canonical HexPath string.
   *
   * Within a segment, consecutive IDs are joined with ` - ` (connected path).
   * Segments are separated with `, ` (disconnected).
   * Singleton segments are rendered as bare atoms.
   * Empty segments are skipped.
   *
   * Pass the `segmentExits` from resolve() to preserve edge-terminated hex
   * paths. They are written in the explicit form (`0101/N - 0101 - ...`). An
   * exit that a mutation has invalidated — its edge no longer leads off the
   * segment's terminal hex — is dropped.
   *
   * Pass the `atomLabels` from resolve() to keep inline labels: each labeled
   * atom is written as `ATOM[Label]` where it first appears. Labels of atoms
   * that are no longer in `segments` are left out.
   *
   * Design pattern: all HexPath mutations MUST go through
   *   resolve(string) -> modify segments -> serialize(segments)
   * Never build HexPath strings via concatenation.
   */
  serialize(
    segments: string[][],
    type: GeometryType,
    segmentExits?: SegmentExits[],
    { atomLabels = {} }: { atomLabels?: Readonly<Record<string, string>> } = {}
  ): string {
    const written = new Set<string>();
    /** The atom text of `id` (none if null), with its label the first time it is written. */
    const labeled = (id: string | undefined, atom: string | null): string[] => {
      if (atom === null) return [];
      if (id === undefined || written.has(id) || !Object.hasOwn(atomLabels, id)) return [atom];
      written.add(id);
      return [`${atom}[${atomLabels[id]}]`];
    };
    return segments
      .map((segment, i) => {
        const { startEdge, endEdge } = segmentExits?.[i] ?? {};
        const start = this.exitAtom(startEdge, segment[0], segment[1]);
        const end = this.exitAtom(endEdge, segment.at(-1), segment.at(-2));
        return [
          ...labeled(startEdge, start),
          ...segment.flatMap((id) => labeled(id, this.idToAtom(id, type))),
          ...labeled(endEdge, end),
        ];
      })
      .filter((atoms) => atoms.length > 0)
      .map((atoms) => atoms.join(' - '))
      .join(', ');
  }

  /**
   * The same path with no more atoms than it needs: each connected path drops the waypoints its
   * route passes anyway, e.g. `0101 - 0102 - 0103` becomes `0101 - 0103`.
   *
   * With `joinable`, for features that look the same whether or not their atoms are connected,
   * runs of three or more separate atoms that a route would name in order are connected too.
   *
   * The result names the same atoms in the same order, with the same exits and labels. A path
   * that would not be shorter is returned as it is, and so is one written with keywords or
   * relative steps, or made of vertices. Throws if the path does not resolve.
   */
  simplify(path: string, { joinable = false }: { joinable?: boolean } = {}): string {
    const before = this.resolve(path);
    const atomCount = this.plainAtomCount(path);
    if (atomCount === undefined || before.type === 'vertex') return path;

    const { type, atomLabels = {}, segmentExits, segments = [] } = before;
    const isLabeled = (id: string) => Object.hasOwn(atomLabels, id);
    const reach = (ids: string[], from: number) => this.routeReach(ids, from, type, isLabeled);
    const connected = joinable && !segmentExits ? joinRuns(segments, reach) : segments;
    const waypoints = connected.map((ids) => waypointsOf(ids, reach));
    const short = this.serialize(waypoints, type, segmentExits, { atomLabels });

    const isShorter = waypoints.flat().length < atomCount && short.length <= path.length;
    return isShorter && this.isWrittenAs(short, before, joinable) ? short : path;
  }

  /** Whether `path` reads back as `expected`; some label formats are written but not read. */
  private isWrittenAs(path: string, expected: HexPathResult, joinable: boolean): boolean {
    try {
      return isSamePath(this.resolve(path), expected, joinable);
    } catch {
      return false;
    }
  }

  /** How many atoms a path writes out, or undefined if it holds more than atoms and connectors. */
  private plainAtomCount(path: string): number | undefined {
    const atoms = this.tokenize(path).tokens.filter((token) => !PLAIN_OPERATORS.includes(token));
    const isPlain = atoms.every((token) => this.isAtomLike(token) && !STEP.test(token));
    return isPlain ? atoms.length : undefined;
  }

  /**
   * Index of the furthest atom whose route from the one at `from` is exactly the atoms between,
   * going no further than the next atom that must be written out.
   */
  private routeReach(
    ids: string[],
    from: number,
    type: GeometryType,
    mustWrite: (id: string) => boolean
  ): number {
    let reach = from;
    for (let to = from + 1; to < ids.length; to++) {
      const route = this.routeBetween(ids[from], ids[to], type);
      // Part of a shortest route is a shortest route, so no longer one can match either.
      if (route.length !== to - from + 1) break;
      if (route.every((id, i) => id === ids[from + i])) reach = to;
      if (mustWrite(ids[to])) break;
    }
    return reach;
  }

  /** The atoms that `from - to` names; none if they are too far apart. */
  private routeBetween(from: string, to: string, type: GeometryType): string[] {
    if (type === 'edge') return this.resolveEdgeShortestPath(from, to) ?? [];
    const route = this.resolveShortestPath(Hex.hexFromId(from), Hex.hexFromId(to));
    return route.map((cube) => this.formatId(cube));
  }

  /**
   * Edge atom for a segment exit, named from the segment's terminal hex.
   * Returns null if the edge doesn't border that hex, or is the hexside shared
   * with the adjacent path hex (so it no longer leads off the end).
   */
  private exitAtom(edgeId?: string, terminalId?: string, adjacentId?: string): string | null {
    if (edgeId === undefined || terminalId === undefined) return null;
    const terminal = Hex.hexFromId(terminalId);
    const direction = Hex.boundaryDirection(terminal, edgeId);
    if (direction === null) return null;
    if (this.formatId(Hex.hexNeighbor(terminal, direction)) === adjacentId) return null;
    return this.formatEdgeAtom(terminal, direction);
  }

  private formatEdgeAtom(hex: Hex.Cube, direction: number): string {
    const top = Hex.orientationTop(this.options.orientation);
    const label = this.idToAtom(this.formatId(hex), 'hex');
    return `${label}/${Hex.directionName(direction, top).toUpperCase()}`;
  }

  /** Purely syntactic check — does NOT call resolveAtom */
  private isAtomLike(token: string): boolean {
    if (STEP.test(token)) return true;
    // Cube coordinates: -1,2,-1
    if (/^-?\d+,-?\d+,-?\d+$/.test(token)) return true;
    // CCRR coordinates: 0101, 0101/N, 0101.N, 0101@2
    if (/^\d{4}(?:[/.@].*)?$/.test(token)) return true;
    // Alpha coordinates: a1, B10, a1/N, a1.N, a1@2
    if (/^[a-z]+\d+(?:[/.@].*)?$/i.test(token)) return true;
    // Quoted labels: 'some label'
    if (/^'[^']*'$/.test(token)) return true;
    return false;
  }

  private tokenize(path: string): Tokens {
    const lifted = liftLabels(path);
    const result: Tokens = { tokens: [], labels: [] };
    /** Records a token, detaching the label that ends it. */
    const push = (token: string) => {
      const marked = token.match(MARKED_TOKEN);
      if (!marked) {
        if (token.includes(LABEL_MARK)) {
          const written = token.replace(MARKS, (_, n) => `[${lifted.labels[Number(n)]}]`);
          throw new Error(`Atom label in '${written}' must end its atom`);
        }
        result.tokens.push(token);
        result.labels.push(undefined);
        return;
      }
      const [, atom, n] = marked;
      const label = lifted.labels[Number(n)];
      if (STEP.test(atom) || !this.isAtomLike(atom)) {
        throw new Error(`Atom label '[${label}]' must immediately follow an atom`);
      }
      result.tokens.push(atom);
      result.labels.push(label);
    };

    for (const token of this.splitTokens(lifted.text)) push(token);
    return result;
  }

  private splitTokens(path: string): string[] {
    const rawTokens = path.split(/\s+/).filter((t) => t.length > 0);
    const tokens: string[] = [];

    for (let t of rawTokens) {
      // Strip trailing comma — serialize produces "A, B" which after whitespace
      // split yields ["A,", "B"]. The comma must become its own token.
      let trailingComma = false;
      if (t.endsWith(',')) {
        t = t.slice(0, -1);
        trailingComma = true;
      }

      const tl = t.toLowerCase();
      if (/^(include|exclude|close|~close|fill|~fill|-|~|,)$/i.test(tl)) {
        tokens.push(tl);
      } else if (this.isAtomLike(t)) {
        tokens.push(t);
      } else {
        const pieces = t.split(/([,\-~])/).filter((p) => p.length > 0);
        tokens.push(...pieces);
      }

      if (trailingComma) tokens.push(',');
    }
    return tokens;
  }

  private resolveAtom(token: string): ResolvedAtom | null {
    if (token.startsWith("'") && token.endsWith("'")) token = token.slice(1, -1);

    // Canonical Hex ID
    if (/^-?\d+,-?\d+,-?\d+$/.test(token)) {
      return { id: token, type: 'hex', hex: Hex.hexFromId(token) };
    }

    // Alpha1 notation (e.g. A1, B10)
    const alphaMatch = token.match(/^([a-z]+)(\d+)(?:(?:\/|\.|@)(.*))?$/i);
    if (alphaMatch) {
      const colStr = alphaMatch[1].toLowerCase();
      const row = parseInt(alphaMatch[2], 10);
      let col = 0;
      for (let i = 0; i < colStr.length; i++) {
        col = col * 26 + (colStr.charCodeAt(i) - 'a'.charCodeAt(0) + 1);
      }
      // Use raw col/row directly - offsetToCube handles stagger parity correctly for Alpha1
      const cube = Hex.offsetToCube(col, row, this.options.orientation);
      return this.resolveSuffix(cube, token, alphaMatch[3]);
    }

    // CCRR notation (e.g. 0101)
    const numericMatch = token.match(/^(\d{4})(?:(?:\/|\.|@)(.*))?$/);
    if (numericMatch) {
      const coords = numericMatch[1];
      const format = this.options.labelFormat;
      let col: number;
      let row: number;
      if (format === 'RRCC') {
        row = parseInt(coords.substring(0, 2), 10);
        col = parseInt(coords.substring(2, 4), 10);
      } else {
        col = parseInt(coords.substring(0, 2), 10);
        row = parseInt(coords.substring(2, 4), 10);
      }
      // Use raw col/row directly - offsetToCube handles stagger parity
      const cube = Hex.offsetToCube(col, row, this.options.orientation);
      return this.resolveSuffix(cube, token, numericMatch[2]);
    }

    return null;
  }

  /** Applies an atom's edge/vertex suffix (`/N`, `.2`, `@12`), if any, to its labelled hex. */
  private resolveSuffix(hex: Hex.Cube, token: string, suffix?: string): ResolvedAtom | null {
    const hexId = Hex.hexId(hex);
    const type = this.inferType(token);
    if (type === 'hex') return { id: hexId, type, hex };
    if (!suffix) return null;

    const isHour = !(token.includes('/') || token.includes('.'));
    const direction = isHour ? parseInt(suffix, 10).toString() : suffix;
    const id =
      type === 'edge' ? this.resolveEdge(hexId, direction) : this.resolveVertex(hexId, direction);
    return { id, type, hex };
  }

  private resolveEdge(hexId: string, dirOrHour: string): string {
    const cube = Hex.hexFromId(hexId);
    const dirIndex = this.parseDirection(dirOrHour);
    const neighbor = Hex.hexNeighbor(cube, dirIndex);
    return Hex.getCanonicalBoundaryId(cube, neighbor, dirIndex);
  }

  private resolveVertex(hexId: string, dirOrHour: string): string {
    const cube = Hex.hexFromId(hexId);
    const dirIndex = this.parseDirection(dirOrHour);
    return Hex.getCanonicalVertexId(cube, dirIndex, Hex.orientationTop(this.options.orientation));
  }

  private getCubeFromId(id: string): Hex.Cube {
    if (id.includes('|')) return Hex.hexFromId(id.split('|')[0]);
    if (id.includes('^')) return Hex.hexFromId(id.split('^')[0]);
    if (id.includes('@')) return Hex.hexFromId(id.split('@')[0]);
    return Hex.hexFromId(id);
  }

  private formatId(cube: Hex.Cube): string {
    return Hex.hexId(cube);
  }

  private inferType(token: string): GeometryType {
    if (token.includes('/')) return 'edge';
    if (token.includes('.')) return 'vertex';
    if (token.includes('@')) return 'edge';
    return 'hex';
  }

  private resolveShortestPath(start: Hex.Cube, end: Hex.Cube, flip: boolean = false): Hex.Cube[] {
    const base = Hex.defaultNudge(this.options.orientation);
    // Parity correction: ensures constant-row (flat) or constant-col (pointy)
    // paths always resolve to the axis-preserving hex. Uses min(a, b) for
    // reversal symmetry. See spec §7 for the full formula.
    const minCoord =
      Hex.orientationTop(this.options.orientation) === 'flat'
        ? Math.min(start.q, end.q)
        : Math.min(start.r, end.r);
    const parity = ((minCoord % 2) + 2) % 2 === 1 ? 1 : -1;
    let nudge = (base * parity) as 1 | -1;
    if (flip) nudge = nudge === 1 ? -1 : 1;
    return Hex.hexLine(start, end, nudge);
  }

  /**
   * BFS shortest path between two edges in the edge adjacency graph.
   * Two edges are adjacent if they share a vertex.
   * Returns the sequence of boundary IDs from start to end (inclusive), or undefined if the end
   * is further away than the search goes.
   *
   * Note: flip (~ operator) is best-effort — BFS marks nodes visited globally,
   * so alternate paths sharing intermediate nodes with the first path won't be
   * found. This matches the hex path ~ semantics (best-effort alternate).
   */
  private resolveEdgeShortestPath(
    startId: string,
    endId: string,
    flip: boolean = false
  ): string[] | undefined {
    if (startId === endId) return [startId];

    const MaxVisited = 1000;
    const visited = new Set<string>([startId]);
    const queue: string[][] = [[startId]];
    const foundPaths: string[][] = [];
    let foundDepth = -1;

    while (queue.length > 0 && visited.size < MaxVisited) {
      const path = queue.shift()!;

      // If we already found paths at a certain depth, don't go deeper
      if (foundDepth >= 0 && path.length > foundDepth) break;

      const current = path[path.length - 1];
      const neighbors = Hex.getEdgeNeighbors(current);

      for (const neighbor of neighbors) {
        if (neighbor === endId) {
          const newPath = [...path, neighbor];
          foundPaths.push(newPath);
          foundDepth = newPath.length;
          if (foundPaths.length >= 2) break;
          continue;
        }

        if (!visited.has(neighbor)) {
          visited.add(neighbor);
          queue.push([...path, neighbor]);
        }
      }

      if (foundPaths.length >= 2) break;
    }

    return flip && foundPaths.length > 1 ? foundPaths[1] : foundPaths[0];
  }

  private fill(boundaryIds: string[]): string[] {
    const hexes = boundaryIds.map((id) => Hex.hexFromId(id));
    if (hexes.length < 3) return [];

    let minQ = Infinity;
    let maxQ = -Infinity;
    let minR = Infinity;
    let maxR = -Infinity;

    for (const h of hexes) {
      minQ = Math.min(minQ, h.q);
      maxQ = Math.max(maxQ, h.q);
      minR = Math.min(minR, h.r);
      maxR = Math.max(maxR, h.r);
    }

    const interior: string[] = [];
    const boundarySet = new Set(boundaryIds);

    for (let q = minQ; q <= maxQ; q++) {
      for (let r = minR; r <= maxR; r++) {
        const cube = { q, r, s: -q - r };
        const id = Hex.hexId(cube);
        if (boundarySet.has(id)) continue;

        if (this.isPointInPolygon(cube, hexes)) {
          interior.push(id);
        }
      }
    }
    return interior;
  }

  private isPointInPolygon(p: Hex.Cube, polygon: Hex.Cube[]): boolean {
    let inside = false;
    const orientation = Hex.orientationTop(this.options.orientation);
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const vi = polygon[i];
      const vj = polygon[j];

      const pixI = Hex.hexToPixel(vi, 10, orientation);
      const pixJ = Hex.hexToPixel(vj, 10, orientation);
      const pixP = Hex.hexToPixel(p, 10, orientation);

      if (
        pixI.y > pixP.y !== pixJ.y > pixP.y &&
        pixP.x < ((pixJ.x - pixI.x) * (pixP.y - pixI.y)) / (pixJ.y - pixI.y) + pixI.x
      ) {
        inside = !inside;
      }
    }
    return inside;
  }

  private parseDirection(dir: string): number {
    // DIRECTIONS index → vector → flat-top name → pointy-top name
    //   0: (1,-1, 0)  NE   E
    //   1: (1, 0,-1)  SE   NE
    //   2: (0, 1,-1)  S    NW
    //   3: (-1,1, 0)  SW   W
    //   4: (-1,0, 1)  NW   SW
    //   5: (0,-1, 1)  N    SE
    const top = Hex.orientationTop(this.options.orientation);
    const d = dir.toLowerCase();

    // Compass → DIRECTIONS index, orientation-dependent
    const flatMapping: Record<string, number> = {
      ne: 0,
      se: 1,
      s: 2,
      sw: 3,
      nw: 4,
      n: 5,
    };
    const pointyMapping: Record<string, number> = {
      ne: 0,
      e: 1,
      se: 2,
      sw: 3,
      w: 4,
      nw: 5,
    };

    // Validate orientation-specific cardinals
    if ((d === 'e' || d === 'w') && top === 'flat') {
      throw new Error(`Invalid direction: ${d} is not valid for flat-top grids`);
    }
    if ((d === 'n' || d === 's') && top === 'pointy') {
      throw new Error(`Invalid direction: ${d} is not valid for pointy-top grids`);
    }

    const mapping = top === 'flat' ? flatMapping : pointyMapping;
    const val = mapping[d];
    if (val !== undefined) return val;

    // Clock hours → DIRECTIONS index
    // Flat-top: edges at even hours (CW from 12=N)
    // Pointy-top: edges at odd hours (CW from 1=NE)
    const clockMappingFlat: Record<string, number> = {
      '12': 5,
      '2': 0,
      '4': 1,
      '6': 2,
      '8': 3,
      '10': 4,
    };
    const clockMappingPointy: Record<string, number> = {
      '1': 0,
      '3': 1,
      '5': 2,
      '7': 3,
      '9': 4,
      '11': 5,
    };

    if (top === 'flat' && clockMappingFlat[d] !== undefined) return clockMappingFlat[d];
    if (top === 'pointy' && clockMappingPointy[d] !== undefined) return clockMappingPointy[d];

    const numeric = parseInt(dir, 10);
    if (!Number.isNaN(numeric)) return ((numeric % 6) + 6) % 6;
    throw new Error(`Unrecognized direction: '${dir}'`);
  }
}
