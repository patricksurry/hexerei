/** Small helpers for reading the `yaml` package's AST. */
import { isMap, isScalar, type Node, type Pair, type YAMLMap } from 'yaml';

export type Range = readonly [from: number, to: number];

/** The source offsets of a node's value, without any trailing comment. */
export function rangeOf(node: unknown): Range {
  const range = (node as Node | null)?.range;
  return range ? [range[0], range[1]] : [0, 0];
}

export function pairOf(map: unknown, key: string): Pair | undefined {
  if (!isMap(map)) return undefined;
  return (map as YAMLMap).items.find((pair) => isScalar(pair.key) && pair.key.value === key);
}

export function stringValue(node: unknown): string | undefined {
  return isScalar(node) && typeof node.value === 'string' ? node.value : undefined;
}
