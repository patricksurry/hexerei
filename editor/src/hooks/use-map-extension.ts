import { useMemo, useRef } from 'react';
import { isMap, parseDocument } from 'yaml';
import { type MapExtension, readMapExtension } from '../lib/map-extension';

const EMPTY: MapExtension = { style: { knobs: {} }, problems: [] };

/** The value, as the same object for as long as it stays equal. */
function useStable<T>(value: T): T {
  const kept = useRef({ value, json: JSON.stringify(value) });
  const json = JSON.stringify(value);
  if (json !== kept.current.json) kept.current = { value, json };
  return kept.current.value;
}

/**
 * The map's scan and style as its YAML has them right now, so that controls never lag behind.
 * While the YAML is broken the last good ones stay, and cannot be edited.
 */
export function useMapExtension(yaml: string) {
  const lastGood = useRef(EMPTY);
  const extension = useMemo(() => {
    const doc = parseDocument(yaml);
    return doc.errors.length === 0 && isMap(doc.contents)
      ? readMapExtension(doc.contents, yaml)
      : undefined;
  }, [yaml]);
  if (extension) lastGood.current = extension;
  const { underlay, style } = lastGood.current;
  // A new object would redraw the map, on every key typed.
  return { underlay, style: useStable(style), editable: extension !== undefined };
}
