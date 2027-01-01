/**
 * Everything worth keeping about a map being edited, so that closing the page loses nothing.
 * It lives in the browser (see `session-store`), never in the `.hexmap.yaml` file.
 */
import type { DetailLevel } from '@hexmap/renderer';
import type { CompareMode } from '../components/map-stage';
import type { SimilarityTransform } from './calibration';
import { SAMPLE_MAPS } from './sample-maps';
import { defaultKnobs, type EditorStyleId, type StyleKnobs } from './styles';

/** A reference scan under the map, and where it sits. */
export interface ScanState {
  image: Blob;
  name: string;
  /** From scan pixels to world units. */
  transform: SimilarityTransform;
  /** False until two hexes lock the transform, or a calibration file is loaded. */
  calibrated: boolean;
}

export interface ViewSettings {
  styleId: EditorStyleId;
  knobs: StyleKnobs;
  detail: DetailLevel;
  compare: CompareMode;
  /** Opacity of the map over the scan in 'opacity' mode, 0..1. */
  opacity: number;
}

export interface MapSession {
  id: string;
  /** File name, with its extension. */
  name: string;
  /** Never opened from a file or saved to one. */
  untitled: boolean;
  /** The file to save to, where the browser can write to files. */
  handle?: FileSystemFileHandle;
  draft: string;
  /** The text last opened or saved. */
  saved: string;
  /** When the map was last switched to, in ms; the newest session is the one resumed. */
  openedAt: number;
  scan?: ScanState;
  view: ViewSettings;
}

/** A session as listed, without its heavier parts. */
export type SessionInfo = Omit<MapSession, 'scan' | 'view'> & { hasScan: boolean };

const NEW_MAP_NAME = 'untitled';
const NEW_MAP_YAML = `hexmap: "1.0"
metadata:
  title: "Untitled Map"
layout:
  orientation: flat-down
  all: "0101 - 1001 - 1010 - 0110 fill"
terrain:
  hex:
    clear: {}
features:
  - at: "@all"
    terrain: clear
`;

export function createSession(
  from: Pick<MapSession, 'name' | 'untitled' | 'handle'> & { text: string }
): MapSession {
  const { text, ...file } = from;
  return {
    ...file,
    id: crypto.randomUUID(),
    draft: text,
    saved: text,
    openedAt: Date.now(),
    view: {
      styleId: 'watercolor',
      knobs: defaultKnobs('watercolor'),
      detail: 'auto',
      compare: 'opacity',
      opacity: 0.6,
    },
  };
}

function untitledSession(baseName: string, text: string): MapSession {
  return createSession({ name: `${baseName}.hexmap.yaml`, text, untitled: true });
}

export function newMapSession(): MapSession {
  return untitledSession(NEW_MAP_NAME, NEW_MAP_YAML);
}

/** An untitled copy of a sample map, so saving it never touches the original. */
export function exampleSession(sampleId: string): MapSession {
  const sample = SAMPLE_MAPS.find(({ id }) => id === sampleId);
  if (!sample) throw new Error(`No sample map ${sampleId}`);
  return untitledSession(sample.id, sample.yaml);
}

export function isDirty({ draft, saved }: Pick<MapSession, 'draft' | 'saved'>): boolean {
  return draft !== saved;
}

/** Whether nothing would be missed if the session were dropped. */
export function isDisposable(info: SessionInfo): boolean {
  return info.untitled && !info.hasScan && !isDirty(info);
}

export function toInfo({
  scan,
  view: _view,
  ...info
}: Omit<MapSession, 'scan'> & { scan?: object }): SessionInfo {
  return { ...info, hasScan: scan !== undefined };
}

export function baseNameOf(fileName: string): string {
  return fileName.replace(/(\.hexmap)?\.ya?ml$/i, '');
}
