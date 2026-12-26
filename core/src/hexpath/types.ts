export type GeometryType = 'hex' | 'edge' | 'vertex';

/**
 * Hexsides (canonical boundary IDs) through which an edge-terminated hex path
 * segment enters and/or leaves, e.g. `1702/NW - 1702 - 1801 - 1801/NE`.
 */
export interface SegmentExits {
  startEdge?: string;
  endEdge?: string;
}

/**
 * Result of a HexPath resolution.
 * A collection of unique identifiers for hexes, edges, or vertices.
 */
export interface HexPathResult {
  type: GeometryType;
  items: string[]; // deduplicated set of all resolved IDs
  path?: string[]; // traversal order, preserving repeated visits (for line drawing)
  segments?: string[][]; // ordered segments, split at jumps/keywords/excludes
  segmentExits?: SegmentExits[]; // index-aligned with segments; omitted when no segment has an exit
  /** Inline `ATOM[Label]` names, by canonical atom ID; omitted when no atom is labeled. */
  atomLabels?: Record<string, string>;
}

/**
 * Metadata for a path item (internal use).
 */
