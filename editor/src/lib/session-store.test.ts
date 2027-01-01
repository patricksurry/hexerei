import 'fake-indexeddb/auto';
import { Blob as NodeBlob } from 'node:buffer';
import { clear, createStore } from 'idb-keyval';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type MapSession, newMapSession, type ScanState } from './session';
import { createIdbSessionStore, createMemorySessionStore } from './session-store';

// jsdom's Blob does not survive structuredClone; Node's does, as browsers' do.
const image = new NodeBlob(['pixels'], { type: 'image/png' }) as unknown as Blob;
const scan: ScanState = {
  image,
  name: 'scan.png',
  transform: { scale: 2, rotationRad: 0.1, offsetX: 3, offsetY: 4 },
  calibrated: true,
};

function session(changes: Partial<MapSession> = {}): MapSession {
  return { ...newMapSession(), ...changes };
}

afterEach(async () => {
  vi.restoreAllMocks();
  await clear(createStore('hexerei-sessions', 'sessions'));
  await clear(createStore('hexerei-scans', 'scans'));
});

describe.each([
  ['in memory', createMemorySessionStore],
  ['in IndexedDB', createIdbSessionStore],
])('session store %s', (_name, create) => {
  it('round-trips a session with its scan', async () => {
    const store = create();
    const original = session({ draft: 'edited', scan });
    await store.put(original);
    const loaded = await store.load(original.id);
    expect({ ...loaded, scan: undefined }).toEqual({ ...original, scan: undefined });
    expect(loaded?.scan).toMatchObject({
      name: 'scan.png',
      transform: scan.transform,
      calibrated: true,
    });
    expect(await loaded?.scan?.image.text()).toBe('pixels');
  });

  it('knows nothing of a session it never stored', async () => {
    expect(await create().load('nope')).toBeUndefined();
  });

  it('lists newest first, without scans', async () => {
    const store = create();
    const older = session({ openedAt: 1, scan });
    const newer = session({ openedAt: 2 });
    await store.put(older);
    await store.put(newer);
    const list = await store.list();
    expect(list.map(({ id, hasScan }) => [id, hasScan])).toEqual([
      [newer.id, false],
      [older.id, true],
    ]);
    expect(list[1]).not.toHaveProperty('scan');
  });

  it('removes a session and its scan', async () => {
    const store = create();
    const original = session({ scan });
    await store.put(original);
    await store.remove(original.id);
    expect(await store.load(original.id)).toBeUndefined();
    expect(await store.list()).toEqual([]);
  });

  it('drops the scan when it is cleared', async () => {
    const store = create();
    const original = session({ scan });
    await store.put(original);
    await store.put({ ...original, scan: undefined });
    expect((await store.load(original.id))?.scan).toBeUndefined();
  });
});

describe('session store in IndexedDB', () => {
  it('survives a restart', async () => {
    const original = session({ scan });
    await createIdbSessionStore().put(original);
    const loaded = await createIdbSessionStore().load(original.id);
    expect(await loaded?.scan?.image.text()).toBe('pixels');
  });

  it('does not rewrite an unchanged image on each autosave', async () => {
    const put = vi.spyOn(IDBObjectStore.prototype, 'put');
    const imageWrites = () => put.mock.calls.filter(([value]) => value instanceof NodeBlob).length;
    const store = createIdbSessionStore();
    const original = session({ scan });
    await store.put(original);
    await store.put({ ...original, draft: 'later' });
    expect(imageWrites()).toBe(1);
    // A session loaded after a restart already has its image stored, too.
    const restarted = createIdbSessionStore();
    const loaded = (await restarted.load(original.id)) as MapSession;
    await restarted.put({ ...loaded, draft: 'later still' });
    expect(imageWrites()).toBe(1);
  });
});
