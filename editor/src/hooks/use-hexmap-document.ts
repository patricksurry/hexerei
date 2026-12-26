import type { MapModel } from '@hexmap/canvas';
import { useEffect, useMemo, useRef, useState } from 'react';
import { analyzeHexmap } from '../lib/diagnostics';
import { SAMPLE_MAPS } from '../lib/sample-maps';

/** Typing pauses this long before the map is checked and redrawn. */
const ANALYZE_DELAY_MS = 120;

export interface OpenMap {
  /** A sample map's ID, or '' for a file. */
  id: string;
  /** Base name for saved and exported files. */
  name: string;
}

function mapName(fileName: string): string {
  return fileName.replace(/(\.hexmap)?\.ya?ml$/i, '');
}

/**
 * The YAML being edited, its analysis once typing pauses, and the last map that loaded, which
 * stays on screen while the YAML is broken.
 */
export function useHexmapDocument() {
  const [open, setOpen] = useState<OpenMap>({ id: SAMPLE_MAPS[0].id, name: SAMPLE_MAPS[0].id });
  const [yaml, setYaml] = useState(SAMPLE_MAPS[0].yaml);
  const [analyzedYaml, setAnalyzedYaml] = useState(yaml);
  const lastModel = useRef<MapModel | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setAnalyzedYaml(yaml), ANALYZE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [yaml]);

  const analysis = useMemo(() => analyzeHexmap(analyzedYaml), [analyzedYaml]);
  if (analysis.model) lastModel.current = analysis.model;

  /** Shows a new document at once, without waiting for the typing delay. */
  const load = (next: OpenMap, text: string) => {
    setOpen(next);
    setYaml(text);
    setAnalyzedYaml(text);
  };

  return {
    open,
    yaml,
    setYaml,
    analysis,
    model: analysis.model ?? lastModel.current,
    openSample: (id: string) => {
      const sample = SAMPLE_MAPS.find((map) => map.id === id);
      if (sample) load({ id, name: id }, sample.yaml);
    },
    openFile: async (file: File) => load({ id: '', name: mapName(file.name) }, await file.text()),
  };
}
