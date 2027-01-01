import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  canSaveInPlace,
  hasReadAccess,
  type OpenedFile,
  pickMapFile,
  pickSaveTarget,
  readMapFile,
  requestAccess,
  writeMapFile,
} from '../lib/map-files';
import { SAMPLE_MAPS } from '../lib/sample-maps';
import {
  createSession,
  exampleSession,
  isDirty,
  isDisposable,
  type MapSession,
  newMapSession,
  type SessionInfo,
  toInfo,
} from '../lib/session';
import type { SessionStore } from '../lib/session-store';
import { downloadFile } from '../utils/download';

/** Changes pause this long before they are kept. */
const AUTOSAVE_DELAY_MS = 300;
/** How many files without unsaved work are listed; other maps are always within reach. */
const MAX_RECENT_FILES = 10;
const STORAGE_FAILED = 'Cannot keep your work in this browser; save to a file before leaving';

export type SessionChange = Partial<MapSession> | ((session: MapSession) => Partial<MapSession>);

export interface SessionApi {
  /** Undefined until startup finishes. */
  session: MapSession | undefined;
  /** The other maps that can be resumed, newest first. */
  recents: SessionInfo[];
  /** Changes the current map; a change meant for another one (`forId`) is ignored. */
  update: (change: SessionChange, forId?: string) => void;
  newMap: () => Promise<void>;
  openExample: (sampleId: string) => Promise<void>;
  open: () => Promise<void>;
  openFile: (file: OpenedFile) => Promise<void>;
  openRecent: (id: string) => Promise<void>;
  removeRecent: (id: string) => Promise<void>;
  save: () => Promise<void>;
  saveAs: () => Promise<void>;
  revert: () => Promise<void>;
}

function messageOf(error: unknown): string {
  // A DOMException is not always an Error, but has a message all the same.
  return error instanceof Error || error instanceof DOMException ? error.message : String(error);
}

/** Whether the session holds something its file does not. */
function hasWork(info: SessionInfo): boolean {
  return isDirty(info) || info.hasScan;
}

/** A stored session, with the file's current text unless there is a draft to protect. */
async function refreshed(session: MapSession): Promise<MapSession> {
  const { handle } = session;
  if (!handle || isDirty(session)) return session;
  try {
    if (!(await hasReadAccess(handle))) return session;
    const text = await readMapFile(handle);
    return { ...session, draft: text, saved: text };
  } catch {
    // Saving will say what is wrong with the file.
    return session;
  }
}

/** Writes the draft over the file. Returns why not, or false when the user decides against it. */
async function overwrite(
  handle: FileSystemFileHandle,
  { name, draft, saved }: MapSession
): Promise<true | false | string> {
  if (!(await requestAccess(handle, 'readwrite')))
    return `Not saved: access to ${name} was refused`;
  try {
    const onDisk = await readMapFile(handle);
    const changed = onDisk !== saved && onDisk !== draft;
    const question = `${name} has changed on disk since you opened it. Overwrite it with your version?`;
    if (changed && !window.confirm(question)) return false;
    await writeMapFile(handle, draft);
    return true;
  } catch (error) {
    return error instanceof DOMException && error.name === 'NotFoundError'
      ? `Not saved: ${name} was moved or deleted. Use Save As`
      : `Not saved: ${messageOf(error)}`;
  }
}

/**
 * The map being edited and the file commands on it. Every change is kept in the store, so the
 * next visit resumes where this one ended.
 */
export function useSession(
  store: SessionStore,
  report: (message: string | undefined) => void
): SessionApi {
  const [session, setSession] = useState<MapSession>();
  const [recents, setRecents] = useState<SessionInfo[]>([]);
  // Commands outlive renders, so they read the session here.
  const current = useRef<MapSession | undefined>(undefined);
  const unstored = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const storageFailed = useRef(false);
  const busy = useRef(false);
  const reporter = useRef(report);
  reporter.current = report;

  /** Runs a store operation; a failure is reported and becomes undefined. */
  const tryStore = useCallback(async <T>(operation: Promise<T>): Promise<T | undefined> => {
    try {
      return await operation;
    } catch {
      storageFailed.current = true;
      reporter.current(STORAGE_FAILED);
      return undefined;
    }
  }, []);

  /** Keeps any change not stored yet; false if the browser could not. */
  const flush = useCallback(async (): Promise<boolean> => {
    clearTimeout(timer.current);
    if (!(current.current && unstored.current)) return true;
    unstored.current = false;
    const put = store.put(current.current).then(() => true);
    const kept = (await tryStore(put)) ?? false;
    if (kept) storageFailed.current = false;
    else unstored.current = true;
    return kept;
  }, [store, tryStore]);

  const replace = useCallback(
    (next: MapSession) => {
      current.current = next;
      unstored.current = true;
      setSession(next);
      clearTimeout(timer.current);
      timer.current = setTimeout(flush, AUTOSAVE_DELAY_MS);
    },
    [flush]
  );

  const update = useCallback(
    (change: SessionChange, forId?: string) => {
      const before = current.current;
      if (!before || (forId !== undefined && forId !== before.id)) return;
      replace({ ...before, ...(typeof change === 'function' ? change(before) : change) });
    },
    [replace]
  );

  const listRecents = useCallback(async () => {
    const infos = (await tryStore(store.list())) ?? [];
    const others = infos.filter((info) => info.id !== current.current?.id && !isDisposable(info));
    const isIdleFile = (info: SessionInfo) => !(info.untitled || isDirty(info));
    const surplus = new Set(others.filter(isIdleFile).slice(MAX_RECENT_FILES));
    setRecents(others.filter((info) => !surplus.has(info)));
  }, [store, tryStore]);

  const switchTo = useCallback(
    async (next: MapSession) => {
      let kept = await flush();
      // Whatever was typed while the last change was being written has to be kept as well.
      while (kept && unstored.current) kept = await flush();
      const before = current.current;
      const question = `This browser cannot keep ${before?.name}. Switch anyway and lose its unsaved work?`;
      if (!kept && before && hasWork(toInfo(before)) && !window.confirm(question)) return;
      reporter.current(undefined);
      replace({ ...next, openedAt: Date.now() });
      if (before && before.id !== next.id && isDisposable(toInfo(before))) {
        await tryStore(store.remove(before.id));
      }
      await flush();
      await listRecents();
    },
    [store, flush, replace, tryStore, listRecents]
  );

  useEffect(() => {
    let cancelled = false;
    const resume = async () => {
      const [newest] = (await tryStore(store.list())) ?? [];
      const stored = newest && (await tryStore(store.load(newest.id)));
      const next = stored ? await refreshed(stored) : exampleSession(SAMPLE_MAPS[0].id);
      if (!cancelled) await switchTo(next);
    };
    resume();
    return () => {
      cancelled = true;
    };
  }, [store, switchTo, tryStore]);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (storageFailed.current && current.current && isDirty(current.current)) {
        event.preventDefault();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', flush);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', flush);
      window.removeEventListener('beforeunload', onBeforeUnload);
      flush();
    };
  }, [flush]);

  const commands = useMemo(() => {
    /** One command at a time: a second Save, say, must not race the first. */
    const command =
      <A extends unknown[]>(failure: string, run: (...args: A) => Promise<void>) =>
      async (...args: A) => {
        if (busy.current || !current.current) return;
        busy.current = true;
        try {
          await run(...args);
        } catch (error) {
          reporter.current(`${failure}: ${messageOf(error)}`);
        } finally {
          busy.current = false;
        }
      };

    /** The other stored sessions of the same file. */
    const sessionsOf = async (handle: FileSystemFileHandle) => {
      const infos = (await tryStore(store.list())) ?? [];
      const matches = await Promise.all(
        infos.map(
          async (info) =>
            info.id !== current.current?.id && (await info.handle?.isSameEntry(handle))
        )
      );
      return infos.filter((_, i) => matches[i]);
    };

    /** Drops a session whose file another map has taken over, unless work would go with it. */
    const releaseFile = async (info: SessionInfo) => {
      const other = hasWork(info) ? await store.load(info.id) : undefined;
      if (other) await store.put({ ...other, handle: undefined, untitled: true });
      else await store.remove(info.id);
    };

    const openFile = async ({ name, text, handle }: OpenedFile) => {
      // A draft outlives reopening its file; saving it will notice if the file has changed.
      const textFor = (known: MapSession) => (isDirty(known) ? {} : { draft: text, saved: text });
      if (handle && (await current.current?.handle?.isSameEntry(handle))) {
        update(textFor);
        return;
      }
      const [other] = handle ? await sessionsOf(handle) : [];
      const known = other && (await tryStore(store.load(other.id)));
      await switchTo(
        known
          ? { ...known, ...textFor(known) }
          : createSession({ name, text, untitled: false, handle })
      );
    };

    const download = (session: MapSession) => {
      downloadFile(session.draft, session.name, 'text/yaml');
      update({ saved: session.draft, untitled: false });
      reporter.current(`Downloaded ${session.name}; this browser cannot save in place`);
    };

    const saveAs = async (session: MapSession) => {
      if (!canSaveInPlace()) {
        download(session);
        return;
      }
      const handle = await pickSaveTarget(session.name);
      if (!handle) return;
      await writeMapFile(handle, session.draft);
      update({ handle, name: handle.name, saved: session.draft, untitled: false });
      reporter.current(`Saved ${handle.name}`);
      for (const info of await sessionsOf(handle)) await tryStore(releaseFile(info));
      await listRecents();
    };

    const save = async (session: MapSession) => {
      if (!session.handle) {
        await saveAs(session);
        return;
      }
      const result = await overwrite(session.handle, session);
      // Not the current draft, which may have moved on while the file was written.
      if (result === true) update({ saved: session.draft });
      if (result !== false) {
        reporter.current(result === true ? `Saved ${session.name}` : result);
      }
    };

    const revert = async (session: MapSession) => {
      const { handle, name, saved } = session;
      // Asked first, while the user's click still allows the browser to ask.
      if (handle && !(await requestAccess(handle, 'read'))) {
        throw new Error(`access to ${name} was refused`);
      }
      if (isDirty(session) && !window.confirm(`Discard your unsaved changes to ${name}?`)) return;
      const text = handle ? await readMapFile(handle) : saved;
      update({ draft: text, saved: text });
    };

    const ofCurrent = (run: (session: MapSession) => Promise<void>) => () =>
      run(current.current as MapSession);

    return {
      newMap: command('Could not start a map', () => switchTo(newMapSession())),
      openExample: command('Could not open the example', (id: string) =>
        switchTo(exampleSession(id))
      ),
      open: command('Could not open the file', async () => {
        const file = await pickMapFile();
        if (file) await openFile(file);
      }),
      openFile: command('Could not open the file', openFile),
      openRecent: command('Could not open the map', async (id: string) => {
        const stored = await tryStore(store.load(id));
        if (stored) await switchTo(await refreshed(stored));
      }),
      removeRecent: command('Could not remove the map', async (id: string) => {
        const info = (await tryStore(store.list()))?.find((other) => other.id === id);
        if (!info) return;
        const question = `Remove ${info.name} and its unsaved changes?`;
        if (isDirty(info) && !window.confirm(question)) return;
        await tryStore(store.remove(id));
        await listRecents();
      }),
      save: command('Not saved', ofCurrent(save)),
      saveAs: command('Not saved', ofCurrent(saveAs)),
      revert: command('Could not revert', ofCurrent(revert)),
    };
  }, [store, switchTo, update, tryStore, listRecents]);

  return { session, recents, update, ...commands };
}
