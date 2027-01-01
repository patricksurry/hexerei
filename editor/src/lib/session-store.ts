import { createStore, del, get, set, values } from 'idb-keyval';
import { type MapSession, type ScanState, type SessionInfo, toInfo } from './session';

/** Where sessions are kept between visits. */
export interface SessionStore {
  /** Newest first. */
  list(): Promise<SessionInfo[]>;
  load(id: string): Promise<MapSession | undefined>;
  put(session: MapSession): Promise<void>;
  remove(id: string): Promise<void>;
}

function newestFirst(infos: SessionInfo[]): SessionInfo[] {
  return infos.sort((a, b) => b.openedAt - a.openedAt);
}

/** Keeps sessions only as long as the page, for tests. */
export function createMemorySessionStore(): SessionStore {
  const sessions = new Map<string, MapSession>();
  return {
    list: async () => newestFirst([...sessions.values()].map(toInfo)),
    load: async (id) => sessions.get(id),
    put: async (session) => {
      sessions.set(session.id, session);
    },
    remove: async (id) => {
      sessions.delete(id);
    },
  };
}

/** A session as stored: its image, which can be many megabytes, is kept apart. */
type StoredSession = Omit<MapSession, 'scan'> & { scan?: Omit<ScanState, 'image'> };

export function createIdbSessionStore(): SessionStore {
  const sessions = createStore('hexerei-sessions', 'sessions');
  const scans = createStore('hexerei-scans', 'scans');
  /**
   * The image (or none) stored for each session. An autosave that need not touch it is a single
   * write, which is what completes when the page is closing.
   */
  const storedImages = new Map<string, Blob | undefined>();
  let persistRequested = false;

  const putImage = async (id: string, image: Blob | undefined) => {
    if (storedImages.has(id) && storedImages.get(id) === image) return;
    if (image) await set(id, image, scans);
    else await del(id, scans);
    storedImages.set(id, image);
  };

  return {
    list: async () => newestFirst((await values<StoredSession>(sessions)).map(toInfo)),
    load: async (id) => {
      const stored = await get<StoredSession>(id, sessions);
      if (!stored) return undefined;
      const image = stored.scan && (await get<Blob>(id, scans));
      if (!(stored.scan && image)) return { ...stored, scan: undefined };
      storedImages.set(id, image);
      return { ...stored, scan: { ...stored.scan, image } };
    },
    put: async (session) => {
      if (!persistRequested) {
        persistRequested = true;
        // Without this the browser may clear the data when disk space runs low.
        navigator.storage?.persist?.().catch(() => undefined);
      }
      const { scan, ...rest } = session;
      await putImage(session.id, scan?.image);
      if (!scan) return set(session.id, rest, sessions);
      const { image: _image, ...placement } = scan;
      return set(session.id, { ...rest, scan: placement }, sessions);
    },
    remove: async (id) => {
      storedImages.delete(id);
      await Promise.all([del(id, sessions), del(id, scans)]);
    },
  };
}
