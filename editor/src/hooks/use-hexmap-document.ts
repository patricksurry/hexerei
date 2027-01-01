import type { MapModel } from '@hexmap/canvas';
import { useMemo, useRef } from 'react';
import { analyzeHexmap } from '../lib/diagnostics';
import { useDebouncedValue } from './use-debounced-value';

/** Typing pauses this long before the map is checked and redrawn. */
const ANALYZE_DELAY_MS = 120;

/**
 * The analysis of the YAML once typing pauses, and the last map that loaded, which stays on
 * screen while the YAML is broken.
 */
export function useHexmapDocument(yaml: string) {
  const analyzedYaml = useDebouncedValue(yaml, ANALYZE_DELAY_MS);
  const lastModel = useRef<MapModel | null>(null);
  const analysis = useMemo(() => analyzeHexmap(analyzedYaml), [analyzedYaml]);
  if (analysis.model) lastModel.current = analysis.model;
  return { analysis, model: analysis.model ?? lastModel.current };
}
