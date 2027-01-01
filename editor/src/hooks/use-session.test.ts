import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SAMPLE_MAPS } from '../lib/sample-maps';
import { createSession, type MapSession, newMapSession } from '../lib/session';
import { createMemorySessionStore, type SessionStore } from '../lib/session-store';
import { fakeFileHandle } from '../test-utils/fake-file-handle';
import * as download from '../utils/download';
import { type SessionApi, useSession } from './use-session';

const NAME = 'a.hexmap.yaml';
const SCAN = {
  image: new Blob(['x']),
  name: 'scan.png',
  transform: { scale: 2, rotationRad: 0, offsetX: 1, offsetY: 1 },
  calibrated: true,
};

async function start(store: SessionStore = createMemorySessionStore()) {
  const report = vi.fn();
  const hook = renderHook(() => useSession(store, report));
  await waitFor(() => expect(hook.result.current.session).toBeDefined());
  const api = () => hook.result.current;
  return {
    store,
    report,
    api,
    session: () => api().session as MapSession,
    run: (command: (api: SessionApi) => Promise<void> | void) =>
      act(async () => {
        await command(api());
      }),
    unmount: hook.unmount,
  };
}

/** Starts with a file open and, if given, an unsaved draft. */
async function startWithFile(text = 'old', draft?: string) {
  const disk = fakeFileHandle(NAME, text);
  const app = await start();
  await app.run((api) => api.openFile({ name: NAME, text, handle: disk.handle }));
  if (draft !== undefined) await app.run((api) => api.update({ draft }));
  return { ...app, ...disk };
}

function pickersReturn(handle: FileSystemFileHandle | undefined) {
  const pick = vi.fn(async (_options?: { suggestedName?: string }) => {
    if (!handle) throw new DOMException('cancelled', 'AbortError');
    return handle;
  });
  vi.stubGlobal('showSaveFilePicker', pick);
  return pick;
}

const hidePage = () => act(async () => void window.dispatchEvent(new Event('pagehide')));
const confirmWith = (answer: boolean) => vi.spyOn(window, 'confirm').mockReturnValue(answer);

beforeEach(() => {
  // jsdom's confirm only logs; a test that reaches it unexpectedly should fail.
  vi.spyOn(window, 'confirm').mockImplementation((text) => {
    throw new Error(`unexpected confirm: ${text}`);
  });
  vi.stubGlobal('showSaveFilePicker', () => {
    throw new Error('unexpected picker');
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('starting and resuming', () => {
  it('starts with the example', async () => {
    const { session } = await start();
    expect(session()).toMatchObject({ untitled: true, draft: SAMPLE_MAPS[0].yaml });
  });

  it('keeps a draft, scan and view across a restart', async () => {
    const first = await start();
    await first.run((api) => api.newMap());
    await first.run((api) =>
      api.update(({ view }) => ({
        draft: 'edited',
        scan: SCAN,
        view: { ...view, styleId: 'classic' },
      }))
    );
    const before = first.session();
    await hidePage();
    first.unmount();
    const second = await start(first.store);
    expect({ ...second.session(), openedAt: 0 }).toEqual({ ...before, openedAt: 0 });
  });

  it('autosaves once after a pause', async () => {
    const { store, run } = await start();
    const put = vi.spyOn(store, 'put');
    vi.useFakeTimers();
    await run((api) => api.update({ draft: 'a' }));
    await run((api) => api.update({ draft: 'ab' }));
    await act(() => vi.advanceTimersByTimeAsync(299));
    expect(put).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(put).toHaveBeenCalledTimes(1);
    expect(put.mock.calls[0][0].draft).toBe('ab');
  });

  it('saves at once when the page is hidden', async () => {
    const { store, run, session } = await start();
    await run((api) => api.update({ draft: 'a' }));
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
    expect((await store.load(session().id))?.draft).toBe('a');
  });

  it('takes newer text from disk for a clean session, but keeps a draft', async () => {
    const clean = await startWithFile('old');
    await hidePage();
    clean.file.text = 'new on disk';
    clean.unmount();
    const resumed = await start(clean.store);
    expect(resumed.session()).toMatchObject({ draft: 'new on disk', saved: 'new on disk' });
    await resumed.run((api) => api.update({ draft: 'mine' }));
    await hidePage();
    clean.file.text = 'newer on disk';
    resumed.unmount();
    const again = await start(clean.store);
    expect(again.session()).toMatchObject({ draft: 'mine', saved: 'new on disk' });
  });

  it('resumes the stored text when the file cannot be read', async () => {
    const first = await startWithFile('old');
    await hidePage();
    first.file.missing = true;
    first.unmount();
    expect((await start(first.store)).session().draft).toBe('old');
  });
});

describe('opening', () => {
  it('opens the picked file', async () => {
    const { handle } = fakeFileHandle(NAME, 'text');
    vi.stubGlobal('showOpenFilePicker', async () => [handle]);
    const { run, session } = await start();
    await run((api) => api.open());
    expect(session()).toMatchObject({ name: NAME, draft: 'text', untitled: false, handle });
  });

  it('reports a file that cannot be opened', async () => {
    vi.stubGlobal('showOpenFilePicker', () => Promise.reject(new Error('broken')));
    const { run, report } = await start();
    await run((api) => api.open());
    expect(report).toHaveBeenLastCalledWith('Could not open the file: broken');
  });

  it('resumes the session of a file opened again, with its draft', async () => {
    const { run, session, store, handle } = await startWithFile('old', 'mine');
    const { id } = session();
    await run((api) => api.newMap());
    await run((api) => api.openFile({ name: NAME, text: 'old', handle }));
    expect(session()).toMatchObject({ id, draft: 'mine' });
    expect((await store.list()).filter(({ name }) => name === NAME)).toHaveLength(1);
  });

  it('takes the text of a file opened again without a draft', async () => {
    const { run, session, handle } = await startWithFile('old');
    const { id } = session();
    await run((api) => api.openFile({ name: NAME, text: 'newer', handle }));
    expect(session()).toMatchObject({ id, draft: 'newer', saved: 'newer' });
  });
});

describe('recent maps', () => {
  it('drops an untouched untitled map, and keeps an edited one', async () => {
    const { run, session, api } = await start();
    const untouched = session().id;
    await run((a) => a.newMap());
    await run((a) => a.update({ draft: 'edited' }));
    const edited = session().id;
    await run((a) => a.openExample('russian-campaign'));
    expect(api().recents.map(({ id }) => id)).toEqual([edited]);
    expect(untouched).not.toBe(edited);
    await run((a) => a.openRecent(edited));
    expect(session().draft).toBe('edited');
    expect(api().recents).toEqual([]);
  });

  it('asks before removing one with unsaved changes', async () => {
    const { run, api, session } = await startWithFile('old', 'mine');
    const { id } = session();
    await run((a) => a.newMap());
    const confirm = confirmWith(false);
    await run((a) => a.removeRecent(id));
    expect(confirm).toHaveBeenCalledWith(`Remove ${NAME} and its unsaved changes?`);
    expect(api().recents).toHaveLength(1);
    confirmWith(true);
    await run((a) => a.removeRecent(id));
    expect(api().recents).toEqual([]);
  });
});

describe('switching maps', () => {
  /** Makes the next write to the store wait until released. */
  function holdNextPut(store: SessionStore) {
    const put = store.put.bind(store);
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.spyOn(store, 'put').mockImplementationOnce(async (session) => {
      await held;
      await put(session);
    });
    return () => release();
  }

  it('keeps an edit made while the old map is being stored', async () => {
    const { run, session, store, api } = await start();
    await run((a) => a.newMap());
    const { id } = session();
    await run((a) => a.update({ view: { ...session().view, opacity: 0.1 } }));
    const release = holdNextPut(store);
    let switching: Promise<void> | undefined;
    await run((a) => {
      switching = a.openExample('russian-campaign');
    });
    await run((a) => a.update({ draft: 'typed meanwhile' }));
    release();
    await act(async () => switching);
    expect((await store.load(id))?.draft).toBe('typed meanwhile');
    expect(api().recents.map((info) => info.id)).toEqual([id]);
  });

  it('ignores a late change meant for the map just left', async () => {
    const { run, session } = await start();
    const left = session().id;
    await run((api) => api.newMap());
    await run((api) => api.update({ draft: 'from the old map' }, left));
    expect(session().draft).toBe(newMapSession().draft);
    await run((api) => api.update({ draft: 'mine' }, session().id));
    expect(session().draft).toBe('mine');
  });

  it('lists every map with unsaved work, and only the latest ten files without', async () => {
    const store = createMemorySessionStore();
    const files = Array.from({ length: 12 }, (_, i) => ({
      ...createSession({ name: `file-${i}`, text: 'x', untitled: false }),
      openedAt: 100 + i,
    }));
    const drafts = Array.from({ length: 12 }, (_, i) => ({
      ...createSession({ name: `draft-${i}`, text: 'x', untitled: true }),
      draft: 'edited',
      openedAt: i,
    }));
    for (const stored of [...files, ...drafts]) await store.put(stored);
    const { api } = await start(store);
    const names = api().recents.map(({ name }) => name);
    expect(names.filter((name) => name.startsWith('draft'))).toHaveLength(12);
    // The newest file is the one open.
    expect(names.filter((name) => name.startsWith('file'))).toHaveLength(10);
    expect(names[0]).toBe('file-10');
  });
});

describe('saving', () => {
  it('writes to the file that was opened', async () => {
    const { run, session, file, report } = await startWithFile('old', 'new');
    await run((api) => api.save());
    expect(file.writes).toEqual(['new']);
    expect(session().saved).toBe('new');
    expect(report).toHaveBeenLastCalledWith(`Saved ${NAME}`);
  });

  it('keeps text typed during a save as unsaved', async () => {
    const { run, session, file, api } = await startWithFile('old', 'first');
    let release = () => {};
    file.hold = new Promise((resolve) => {
      release = resolve;
    });
    let saving: Promise<void> | undefined;
    await run((a) => {
      saving = a.save();
    });
    await run((a) => a.update({ draft: 'later' }));
    // A second save while the first is running does nothing.
    await run(() => api().save());
    release();
    await act(async () => saving);
    expect(file.writes).toEqual(['first']);
    expect(session()).toMatchObject({ saved: 'first', draft: 'later' });
  });

  it('asks before overwriting a file changed on disk', async () => {
    const { run, session, file } = await startWithFile('old', 'mine');
    file.text = 'theirs';
    const confirm = confirmWith(false);
    await run((api) => api.save());
    expect(confirm).toHaveBeenCalledWith(
      `${NAME} has changed on disk since you opened it. Overwrite it with your version?`
    );
    expect(file.writes).toEqual([]);
    expect(session()).toMatchObject({ draft: 'mine', saved: 'old' });
    confirmWith(true);
    await run((api) => api.save());
    expect(file.writes).toEqual(['mine']);
  });

  it('does not ask when the file already has this text', async () => {
    const { run, session, file } = await startWithFile('old', 'mine');
    file.text = 'mine';
    await run((api) => api.save());
    expect(session().saved).toBe('mine');
  });

  it.each([
    [
      'access is refused',
      { permission: 'denied', answer: 'denied' },
      `Not saved: access to ${NAME} was refused`,
    ],
    ['the file is gone', { missing: true }, `Not saved: ${NAME} was moved or deleted. Use Save As`],
  ])('keeps the draft when %s', async (_case, trouble, message) => {
    const { run, session, file, report } = await startWithFile('old', 'mine');
    Object.assign(file, trouble);
    await run((api) => api.save());
    expect(report).toHaveBeenLastCalledWith(message);
    expect(session()).toMatchObject({ draft: 'mine', saved: 'old' });
    expect(file.writes).toEqual([]);
  });

  it('reports any other failure', async () => {
    const { run, handle, report } = await startWithFile('old', 'mine');
    vi.spyOn(handle, 'createWritable').mockRejectedValue(new Error('disk full'));
    await run((api) => api.save());
    expect(report).toHaveBeenLastCalledWith('Not saved: disk full');
  });

  it('saves an untitled map through Save As', async () => {
    const { handle, file } = fakeFileHandle('mine.yaml', '');
    const pick = pickersReturn(handle);
    const { run, session } = await start();
    await run((api) => api.newMap());
    await run((api) => api.save());
    expect(pick.mock.calls[0][0]?.suggestedName).toBe('untitled.hexmap.yaml');
    expect(file.writes).toEqual([newMapSession().draft]);
    expect(session()).toMatchObject({ name: 'mine.yaml', untitled: false, handle });
  });

  it('does nothing when Save As is cancelled', async () => {
    pickersReturn(undefined);
    const { run, session } = await startWithFile('old', 'mine');
    const before = session();
    await run((api) => api.saveAs());
    expect(session()).toEqual(before);
  });

  it('forgets an idle session of the file saved over', async () => {
    const { run, store, handle, session } = await startWithFile('old');
    await run((api) => api.newMap());
    pickersReturn(handle);
    await run((api) => api.saveAs());
    await hidePage();
    expect((await store.list()).map(({ id }) => id)).toEqual([session().id]);
  });

  it('keeps the draft and scan of a session whose file is saved over, without the file', async () => {
    const { run, store, handle, session, api } = await startWithFile('old', 'draft');
    const { id } = session();
    await run((a) => a.update({ scan: SCAN }));
    await run((a) => a.newMap());
    pickersReturn(handle);
    await run((a) => a.saveAs());
    expect(api().recents.map((info) => info.id)).toEqual([id]);
    expect(await store.load(id)).toMatchObject({
      draft: 'draft',
      scan: SCAN,
      untitled: true,
      handle: undefined,
    });
  });

  it('downloads where files cannot be saved in place', async () => {
    vi.stubGlobal('showSaveFilePicker', undefined);
    const downloadFile = vi.spyOn(download, 'downloadFile').mockImplementation(() => {});
    const { run, session, report } = await start();
    await run((api) => api.openFile({ name: NAME, text: 'old' }));
    await run((api) => api.update({ draft: 'new' }));
    await run((api) => api.save());
    expect(downloadFile).toHaveBeenCalledWith('new', NAME, 'text/yaml');
    expect(session().saved).toBe('new');
    expect(report).toHaveBeenLastCalledWith(
      `Downloaded ${NAME}; this browser cannot save in place`
    );
  });
});

describe('reverting', () => {
  it('rereads the file after confirmation', async () => {
    const { run, session, file } = await startWithFile('old', 'mine');
    file.text = 'theirs';
    const confirm = confirmWith(false);
    await run((api) => api.revert());
    expect(confirm).toHaveBeenCalledWith(`Discard your unsaved changes to ${NAME}?`);
    expect(session().draft).toBe('mine');
    confirmWith(true);
    await run((api) => api.revert());
    expect(session()).toMatchObject({ draft: 'theirs', saved: 'theirs' });
  });

  it('goes back to the opened text without a file', async () => {
    const { run, session } = await start();
    await run((api) => api.update({ draft: 'mine' }));
    confirmWith(true);
    await run((api) => api.revert());
    expect(session().draft).toBe(SAMPLE_MAPS[0].yaml);
  });

  it('asks for access after a restart, and keeps the draft when refused', async () => {
    const { run, session, file, report } = await startWithFile('old', 'mine');
    Object.assign(file, { permission: 'prompt', answer: 'denied' });
    await run((api) => api.revert());
    expect(report).toHaveBeenLastCalledWith(`Could not revert: access to ${NAME} was refused`);
    expect(session().draft).toBe('mine');
    Object.assign(file, { permission: 'prompt', answer: 'granted' });
    confirmWith(true);
    await run((api) => api.revert());
    expect(session().draft).toBe('old');
  });

  it('keeps the draft when the file is gone', async () => {
    const { run, session, file, report } = await startWithFile('old', 'mine');
    file.missing = true;
    confirmWith(true);
    await run((api) => api.revert());
    expect(session().draft).toBe('mine');
    expect(report).toHaveBeenLastCalledWith('Could not revert: gone');
  });
});

describe('when the browser cannot store sessions', () => {
  const leaving = () => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  };

  it('says so, and warns before leaving with unsaved changes', async () => {
    const store = createMemorySessionStore();
    const { run, report } = await start(store);
    const put = vi.spyOn(store, 'put').mockRejectedValue(new Error('full'));
    await run((api) => api.update({ draft: 'mine' }));
    expect(leaving()).toBe(false);
    await hidePage();
    expect(report).toHaveBeenLastCalledWith(
      'Cannot keep your work in this browser; save to a file before leaving'
    );
    expect(leaving()).toBe(true);
    await run((api) => api.update(({ saved }) => ({ draft: saved })));
    expect(leaving()).toBe(false);
    put.mockRestore();
    await run((api) => api.update({ draft: 'mine' }));
    await hidePage();
    expect(leaving()).toBe(false);
  });

  it('asks before switching away from work it cannot keep', async () => {
    const store = createMemorySessionStore();
    const { run, session } = await start(store);
    vi.spyOn(store, 'put').mockRejectedValue(new Error('full'));
    await run((api) => api.update({ draft: 'mine' }));
    const confirm = confirmWith(false);
    await run((api) => api.newMap());
    expect(confirm).toHaveBeenCalledWith(
      'This browser cannot keep battle-for-moscow.hexmap.yaml. Switch anyway and lose its unsaved work?'
    );
    expect(session().draft).toBe('mine');
    confirmWith(true);
    await run((api) => api.newMap());
    expect(session().draft).toBe(newMapSession().draft);
  });

  it('tries again to store what it could not', async () => {
    const store = createMemorySessionStore();
    const { run, session } = await start(store);
    vi.spyOn(store, 'put').mockRejectedValueOnce(new Error('full'));
    await run((api) => api.update({ draft: 'mine' }));
    await hidePage();
    await hidePage();
    expect((await store.load(session().id))?.draft).toBe('mine');
  });

  it('still starts, with the example, and switches maps', async () => {
    const broken = () => Promise.reject(new Error('no storage'));
    const { session, run } = await start({
      list: broken,
      load: broken,
      put: broken,
      remove: broken,
    });
    expect(session().draft).toBe(SAMPLE_MAPS[0].yaml);
    await run((api) => api.newMap());
    expect(session().draft).toBe(newMapSession().draft);
  });
});

it('resumes the map last switched to, not the last one created', async () => {
  const store = createMemorySessionStore();
  await store.put({ ...createSession({ name: 'x', text: 'x', untitled: false }), openedAt: 1 });
  await store.put({ ...createSession({ name: 'y', text: 'y', untitled: false }), openedAt: 2 });
  const first = await start(store);
  expect(first.session().name).toBe('y');
  await first.run((api) => api.openRecent(api.recents[0].id));
  first.unmount();
  expect((await start(store)).session().name).toBe('x');
});
