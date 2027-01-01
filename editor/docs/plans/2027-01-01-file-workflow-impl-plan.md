# Editor File Workflow Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the editor open and save real files, resume exactly where the user left off, and offer File / View / Underlay menus.

**Architecture:** One `MapSession` object holds everything worth keeping about a map. `useSession` owns the current session, autosaves it through a `SessionStore` (IndexedDB) and runs the file commands. `App` becomes a shell around a `Workspace` keyed by session ID, so undo history, the last good model and the selection never cross maps.

**Tech Stack:** React 18, CodeMirror 6, File System Access API, `idb-keyval` ^6.3.0, `fake-indexeddb` ^6.2.9 (dev), Vitest + Testing Library.

**Spec:** [editor/docs/file-workflow-design.md](../file-workflow-design.md)

## Global Constraints

- Nothing about the session goes in `.hexmap.yaml`.
- No tabs, project folders, file tree or backend.
- Without the File System Access API, Open uses a file picker and Save downloads.
- `npm run hygiene` passes: kebab-case files, no new clones above 50 tokens. Export only what is used elsewhere.
- Install with `npm install --legacy-peer-deps`.
- Never suppress a failing test. Existing `app.test.tsx` tests change only in how they start the app (startup is now async) and reach controls (now inside menus); their assertions stay, except where this plan replaces a behavior.
- Paths below are relative to `editor/`. Run tests with `npm test -w editor -- <file>` from the repo root.

## Review Focus

1. Undo after switching maps must not bring the previous map's text into this one (and so into its file). Task 4.
2. Typing while a save is being written: the new text stays, and stays marked unsaved. Task 3.
3. File access refused, or the file deleted or moved: the draft is kept and the status bar says it was not saved. Task 3.
4. A CRLF file must not show as unsaved on opening, nor report a false conflict on saving. Task 2.
5. A file dropped on the window saves back to that file, like one chosen with Open. Tasks 2 and 4.

---

### Task 1: Session model and stores

**Files:**
- Create: `src/lib/session.ts`, `src/lib/session-store.ts`
- Modify: `package.json` (add `idb-keyval`, dev `fake-indexeddb`)
- Test: `src/lib/session.test.ts`, `src/lib/session-store.test.ts`

**Interfaces:**
- Consumes: `EditorStyleId`, `StyleKnobs`, `defaultKnobs` (`lib/styles`), `CompareMode` (`components/map-stage`), `SimilarityTransform` (`lib/calibration`), `DetailLevel` (`@hexmap/renderer`), `SAMPLE_MAPS`.
- Produces:

```ts
// session.ts
export interface ScanState { image: Blob; name: string; transform: SimilarityTransform; calibrated: boolean }
export interface ViewSettings {
  styleId: EditorStyleId; knobs: StyleKnobs; detail: DetailLevel; compare: CompareMode; opacity: number;
}
export interface MapSession {
  id: string;            // crypto.randomUUID()
  name: string;          // file name, e.g. 'battle-for-moscow.hexmap.yaml'
  untitled: boolean;     // never opened from or saved to a file
  handle?: FileSystemFileHandle;
  draft: string;
  saved: string;         // text last opened or saved
  openedAt: number;      // ms; the newest session is the one resumed
  scan?: ScanState;
  view: ViewSettings;
}
export type SessionInfo = Omit<MapSession, 'scan' | 'view'> & { hasScan: boolean };
export function createSession(from: { name: string; text: string; untitled: boolean; handle?: FileSystemFileHandle }): MapSession;
export function newMapSession(): MapSession;              // 'untitled.hexmap.yaml'
export function exampleSession(sampleId: string): MapSession;  // untitled; throws on an unknown ID
export function isDirty(s: Pick<MapSession, 'draft' | 'saved'>): boolean;
export function isDisposable(s: SessionInfo): boolean;    // untitled, not dirty and without a scan
export function toInfo(s: MapSession): SessionInfo;
export function baseNameOf(fileName: string): string;     // strips .hexmap.yaml / .yaml / .yml

// session-store.ts
export interface SessionStore {
  list(): Promise<SessionInfo[]>;                         // newest openedAt first
  load(id: string): Promise<MapSession | undefined>;
  put(session: MapSession): Promise<void>;
  remove(id: string): Promise<void>;
}
export function createMemorySessionStore(): SessionStore; // for tests
export function createIdbSessionStore(): SessionStore;
```

The default view is today's: watercolor with its default knobs, detail `auto`, compare `opacity`, opacity 0.6. New's template:

```yaml
hexmap: "1.0"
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
```

- [ ] **Step 1: Write the failing tests**

```ts
// session.test.ts
it('starts a new map from a template with no problems', () => {
  const s = newMapSession();
  const { diagnostics, model } = analyzeHexmap(s.draft);
  expect(diagnostics).toEqual([]);
  expect(model && buildRenderGraph(model).hexes).toHaveLength(100);
  expect(s).toMatchObject({ name: 'untitled.hexmap.yaml', untitled: true });
  expect(isDirty(s)).toBe(false);
});
it('opens examples as untitled copies', () => {
  expect(exampleSession('battle-for-moscow')).toMatchObject({
    name: 'battle-for-moscow.hexmap.yaml', untitled: true, draft: SAMPLE_MAPS[0].yaml,
  });
});
it('disposes only of untouched untitled maps', () => {
  const s = toInfo(newMapSession());
  expect(isDisposable(s)).toBe(true);
  expect(isDisposable({ ...s, draft: 'x' })).toBe(false);
  expect(isDisposable({ ...s, hasScan: true })).toBe(false);
  expect(isDisposable({ ...s, untitled: false })).toBe(false);
});

// session-store.test.ts: import 'fake-indexeddb/auto'; run each test over both stores with describe.each.
// Use Blob from 'node:buffer' for scans: jsdom's does not survive structuredClone.
it('round-trips a session with its scan', ...)     // load(id) equals what was put; image bytes equal
it('lists newest first, without scans', ...)       // openedAt 1 and 2 -> ids [second, first]; 'scan' not in info; hasScan set
it('removes a session and its scan', ...)          // load -> undefined, list -> []
it('drops the stored image when the scan is cleared', ...) // put with a scan, put without -> load().scan undefined
// IndexedDB only, with idb-keyval's set spied through vi.mock:
it('does not rewrite an unchanged image on each autosave', ...) // two puts, same image -> one write to the scans store
```

- [ ] **Step 2:** Install the dependencies and run both files. Expected: FAIL, modules not found.
- [ ] **Step 3: Implement both files.** IndexedDB store: two `idb-keyval` `createStore` databases, `hexerei-sessions` (the session without `scan.image`) and `hexerei-scans` (the Blob), both keyed by session ID. Remember the last image written per ID and write only a different one. Write the image before the session. On the first `put`, call `navigator.storage?.persist?.()` and ignore its result.
- [ ] **Step 4:** Run both files. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(editor): session model and IndexedDB store`

---

### Task 2: Reading and writing map files

**Files:**
- Create: `src/lib/map-files.ts`, `src/file-system-access.d.ts`, `src/test-utils/fake-file-handle.ts`
- Test: `src/lib/map-files.test.ts`

**Interfaces:**
- Consumes: `downloadFile`.
- Produces:

```ts
export interface OpenedFile { name: string; text: string; handle?: FileSystemFileHandle }
export function canSaveInPlace(): boolean;                              // 'showSaveFilePicker' in window
export function pickMapFile(): Promise<OpenedFile | undefined>;         // undefined when cancelled
export function pickSaveTarget(suggestedName: string): Promise<FileSystemFileHandle | undefined>;
export function readMapFile(handle: FileSystemFileHandle): Promise<string>;
export function writeMapFile(handle: FileSystemFileHandle, text: string): Promise<void>;
export function hasReadAccess(handle: FileSystemFileHandle): Promise<boolean>;      // queryPermission; never prompts
export function requestWriteAccess(handle: FileSystemFileHandle): Promise<boolean>; // may prompt
/** Call synchronously in the drop handler; the transfer is emptied once it returns. */
export function droppedFile(transfer: DataTransfer): Promise<{ file: File; handle?: FileSystemFileHandle }> | undefined;
export function toOpenedFile(file: File, handle?: FileSystemFileHandle): Promise<OpenedFile>;

// fake-file-handle.ts
export interface FakeFile { text: string; permission: PermissionState; missing: boolean; writes: string[] }
export function fakeFileHandle(name: string, text: string): { handle: FileSystemFileHandle; file: FakeFile };
```

The `.d.ts` declares only what TypeScript's DOM lib lacks: the two pickers, `queryPermission`, `requestPermission` and `DataTransferItem.getAsFileSystemHandle`. Both pickers accept `.yaml` and `.yml`.

- [ ] **Step 1: Write the failing tests**

```ts
it('opens through the file system picker', ...)             // {name, text, handle}
it('returns undefined when a picker is cancelled', ...)      // picker rejects with DOMException 'AbortError'; other errors propagate
it('falls back to a file input, without a handle', ...)      // no showOpenFilePicker: spy on input.click, fire change -> handle undefined
it('reads CRLF and CR line endings as LF', async () => {
  const { handle } = fakeFileHandle('a.yaml', 'a: 1\r\nb: 2\r');
  expect(await readMapFile(handle)).toBe('a: 1\nb: 2\n');
});
it('writes the whole text and closes the file', ...)         // file.writes equals ['new']
it('asks for write access only when it is not yet granted', ...) // 'granted' -> no requestPermission call; 'prompt' -> one; 'denied' -> false
it('keeps the handle of a dropped file', ...)                // item with getAsFileSystemHandle -> handle; without it -> file only
```

- [ ] **Step 2:** Run. Expected: FAIL, module not found.
- [ ] **Step 3: Implement.** `toOpenedFile` and `readMapFile` share the line-ending normalization. The fallback input resolves `undefined` on its `cancel` event.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(editor): read and write map files in place`

---

### Task 3: `useSession`: startup, autosave and file commands

**Files:**
- Create: `src/hooks/use-session.ts`
- Test: `src/hooks/use-session.test.ts`

**Interfaces:**
- Consumes: everything from Tasks 1 and 2.
- Produces:

```ts
export type SessionChange = Partial<MapSession> | ((s: MapSession) => Partial<MapSession>);
export interface SessionApi {
  session: MapSession | undefined;   // undefined until startup finishes
  recents: SessionInfo[];            // newest first, at most 10; excludes the current and disposable ones
  update: (change: SessionChange) => void;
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
export function useSession(store: SessionStore, report: (message: string | undefined) => void): SessionApi;
```

**Rules:**
- *Startup:* load the newest session, or `exampleSession('battle-for-moscow')` if there is none or the store fails.
- *Autosave:* `put` 300 ms after the last change, and at once on `visibilitychange` to hidden, on `pagehide` and before switching maps.
- *Switching:* flush, remove the old session if disposable, set the new one's `openedAt` to now, refresh `recents`.
- *Resuming* (startup, recent, or Open on a known file): if the session is clean and `hasReadAccess`, refresh `draft` and `saved` from disk; on a read error keep the stored text. A dirty session keeps both its `draft` and its `saved`.
- *`openFile` with a handle:* resume the stored session whose handle `isSameEntry`; a clean one takes the file's text. Otherwise create one. A file without a handle always gets a new session.
- *Save with a handle:* `requestWriteAccess`, read the disk, `window.confirm` if the disk text is neither `saved` nor the text being saved, write, then set `saved` to the text written (not the current draft).
- *Save without a handle, and Save As:* pick a target, write, set `handle`, `name`, `saved` and `untitled: false`, and remove any other stored session for the same file. If `!canSaveInPlace()`, download instead and set `saved` and `untitled: false`.
- *Revert:* `window.confirm` if dirty; reread the handle, or go back to `saved` when there is none.
- *`removeRecent`:* `window.confirm` if that session is dirty.
- *Overlap:* one command at a time; a command issued while another is running is ignored.
- *Storage failure:* report it, and while dirty cancel `beforeunload`. A later successful `put` ends this state.

Exact messages (`NAME` is the file name):

| When | Text |
|---|---|
| Saved | `Saved NAME` |
| Downloaded | `Downloaded NAME; this browser cannot save in place` |
| Access refused | `Not saved: access to NAME was refused` |
| File missing (`NotFoundError`) | `Not saved: NAME was moved or deleted. Use Save As` |
| Other save error | `Not saved: ERROR` |
| Storage failed | `Cannot keep your work in this browser; save to a file before leaving` |
| Confirm overwrite | `NAME has changed on disk since you opened it. Overwrite it with your version?` |
| Confirm revert | `Discard your unsaved changes to NAME?` |
| Confirm remove | `Remove NAME and its unsaved changes?` |

- [ ] **Step 1: Write the failing tests** with `renderHook`, a memory store and `fakeFileHandle`:

```ts
it('starts with the example, and resumes the newest session after that', ...)
it('keeps a draft, scan and view across a restart', ...)  // update, hide the page, unmount, new hook on the same store -> deep equal
it('autosaves after a pause', ...)                        // fake timers: no put at 299 ms, one at 300
it('saves to the file that was opened', ...)              // file.writes = [draft]; dirty -> clean; 'Saved a.hexmap.yaml'
it('stays unsaved when text is typed during a save', ...) // hold the write, update({draft:'later'}), release -> saved 'first', draft 'later'
it('asks before overwriting a file changed on disk', ...) // confirm false -> no writes, still dirty; true -> written
it('does not ask when the disk already has this text', ...)
it('keeps the draft when access is refused', ...)         // permission 'denied' -> message, draft unchanged, no writes
it('keeps the draft when the file is gone', ...)          // missing -> message
it('saves an untitled map through Save As', ...)          // picker suggested the name; then untitled false, handle set
it('does nothing when Save As is cancelled', ...)
it('downloads where files cannot be saved in place', ...)
it('resumes the session of a file opened again', ...)     // dirty draft kept; same id; no second record
it('takes newer disk text for a clean session', ...)
it('drops an untouched untitled map when switching, and keeps an edited one in recents', ...)
it('reverts to the text on disk after confirmation', ...)
it('ignores a command while another is running', ...)     // second save during a held write -> one write
it('warns when storage fails, and before leaving with unsaved changes', ...) // put rejects -> message; beforeunload defaultPrevented only while dirty
```

- [ ] **Step 2:** Run. Expected: FAIL, module not found.
- [ ] **Step 3: Implement.** Keep the current session in a ref mirrored to state, so async commands and page-hide handlers read the latest. Guard startup against StrictMode's double effect.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(editor): sessions that autosave, resume and save in place`

---

### Task 4: Run the editor on sessions

**Files:**
- Create: `src/components/workspace.tsx` (today's `App` body), `src/hooks/use-object-url.ts`
- Modify: `src/app.tsx`, `src/hooks/use-hexmap-document.ts`, `src/hooks/use-underlay.ts`, `src/components/top-bar.tsx`
- Test: `src/app.test.tsx`

**Interfaces:**
- Consumes: `useSession`, `SessionApi`, `droppedFile`, `toOpenedFile`, `baseNameOf`.
- Produces:

```ts
export function App(props: { store?: SessionStore }): JSX.Element;  // default: one module-level IndexedDB store
export function Workspace(props: { api: SessionApi; session: MapSession; message?: string; setMessage: (m: string | undefined) => void }): JSX.Element;
export function useHexmapDocument(yaml: string): { analysis: HexmapAnalysis; model: MapModel | null };
export function useUnderlay(
  graph: RenderGraph | null,
  scan: ScanState | undefined,
  setScan: (next: (s: ScanState | undefined) => ScanState | undefined) => void,
  report: (message: string) => void
): /* same result as today */;
export function useObjectUrl(blob: Blob | undefined): string | undefined; // revokes on change and unmount
```

`App` renders `<Workspace key={session.id} …>`, or `<p className="empty-stage">Opening…</p>` before startup finishes. View settings and the scan read from `session` and write through `api.update`. Style, knobs, detail, compare and opacity leave `useState`; loud labels and pane width stay local. In this task the top bar keeps its look: the Map select calls `openExample`, and Open and Save call `api.open` and `api.save`.

- [ ] **Step 1: Adapt the startup of the existing tests and write the failing ones**

Add `async function openApp(store = createMemorySessionStore())`, which renders `App` and waits for `map-stage`; existing tests use it. The "saves the YAML" test now expects a download through the fallback, and "opens a YAML file" uses a fake picker.

```ts
it('resumes the draft, scan, calibration and style after a reload', ...) // edit, load scan, load calibration, style 'classic'; hide, unmount, openApp(store)
it('does not undo into the previous map', async () => {
  await openApp(); type('hexmap: "1.0"\n# mine\n');
  // switch to The Russian Campaign, then run undo(editorView())
  expect(yamlText()).toBe(SAMPLE_MAPS[1].yaml);
});
it('saves a dropped file back to itself', ...)  // drop with getAsFileSystemHandle, type, Save -> file.writes has the text
```

- [ ] **Step 2:** Run `src/app.test.tsx`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.** In the drop handler, call `droppedFile` before any `await`; images go to the underlay, anything else to `api.openFile`.
- [ ] **Step 4:** Run `npm test -w editor` and `npm run build -w editor`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(editor): resume the whole workspace after a reload`

---

### Task 5: Menus, shortcuts and the unsaved mark

**Files:**
- Create: `src/components/menu.tsx`, `src/components/file-menu.tsx`, `src/components/view-menu.tsx`, `src/components/underlay-menu.tsx`, `src/components/menu-bar.tsx`, `src/hooks/use-file-shortcuts.ts`
- Delete: `src/components/top-bar.tsx` (its controls move to the menus)
- Modify: `src/components/workspace.tsx`, `src/lib/keys.ts`, `src/styles.css`
- Test: `src/components/menu.test.tsx`, `src/lib/keys.test.ts`, `src/app.test.tsx`

**Interfaces:**

```ts
// menu.tsx
export function Menu(props: { label: string; children: ReactNode }): JSX.Element;   // button with aria-expanded + panel
export function MenuItem(props: { label: string; shortcut?: string; disabled?: boolean; onSelect: () => void }): JSX.Element; // closes its menu
export function Submenu(props: { label: string; children: ReactNode }): JSX.Element; // <details> that expands in place
// keys.ts
export type FileCommand = 'open' | 'save' | 'save-as';
export function fileCommandOf(event: ModifierKeys & { key: string }, mac: boolean): FileCommand | undefined;
// use-file-shortcuts.ts
export function useFileShortcuts(run: (command: FileCommand) => void): void;
```

Menu contents, in order and with these labels:
- **File:** New; Open…; Open Recent (submenu); Save; Save As…; Revert to Saved; Export (submenu: SVG, PNG); Examples (submenu: the two sample names). Shortcuts as in the spec. Revert is disabled when the session is clean and has no handle. A recent reads `NAME`, plus ` · unsaved` when dirty, with a button named `Remove NAME`. With none, show `No recent maps`.
- **View:** Style, Detail, Grid, the knobs (shown directly, without a popover), Labels+.
- **Underlay:** Load Image…; with a scan also Calibrate (2-point), Compare, Map opacity, the nudges (once calibrated), Save Calibration…, Load Calibration…, Clear.

Only one menu is open at a time. A click outside or Escape closes it, and that Escape calls `preventDefault` so it does not also clear the selection. View and Underlay stay open while their controls are used, except that Calibrate closes the menu because the next click belongs to the map. Use plain buttons and form controls, not `role="menu"`, since the panels contain sliders and selects.

Beside the menus show `NAME`, followed by ` ●` when unsaved (`aria-label="Unsaved changes"`). Set `document.title` to `● NAME · hexerei`, or `NAME · hexerei` when clean.

- [ ] **Step 1: Write the failing tests**

```ts
// keys.test.ts
it.each([
  [{ key: 's', metaKey: true }, true, 'save'],
  [{ key: 'S', metaKey: true, shiftKey: true }, true, 'save-as'],
  [{ key: 'o', metaKey: true }, true, 'open'],
  [{ key: 's', ctrlKey: true }, false, 'save'],
  [{ key: 'o', ctrlKey: true }, true, undefined],   // the Mac's Ctrl+O belongs to the text editor
  [{ key: 's', metaKey: true, altKey: true }, true, undefined],
  [{ key: 's' }, true, undefined],
])('reads the file shortcut %o', ...);
// menu.test.tsx: opens on click; closes on item, outside click and Escape; opening one closes the other; Escape is defaultPrevented
// app.test.tsx
it('saves with Cmd+S from inside the YAML editor', ...)   // event defaultPrevented; file.writes updated
it('marks unsaved changes beside the name and in the tab title', ...) // type -> mark; save -> gone
it('reopens an edited map from Open Recent', ...)
it('removes a map from Open Recent', ...)
it('starts a new map', ...)                               // svgTitle() is 'Untitled Map'
```

Existing tests that reach View, Underlay or export controls open the menu first through a helper `openMenu(name: 'File' | 'View' | 'Underlay')`.

- [ ] **Step 2:** Run. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.** Style the panels from the existing `.knobs-panel` rules and delete CSS that is no longer used.
- [ ] **Step 4:** Run `npm test`, `npm run build` and `npm run hygiene`. Expected: PASS, with no new warnings.
- [ ] **Step 5:** Commit: `feat(editor): File, View and Underlay menus`

---

### Task 6: Check in Chrome, and update the docs

**Files:**
- Modify: `README.md` ("Using it", "Layout"), `docs/design-v2.md` (§2 toolbar sketch, §4.1, and the open items on IndexedDB), `docs/file-workflow-design.md` (an "As built" note if anything differs)

The tests fake the file system and its permissions, so only this task proves them.

- [ ] **Step 1:** Copy `maps/definitions/battle-for-moscow.hexmap.yaml` and a scan from `maps/images/` to a scratch folder. Start `npm run dev -w editor`. The native file picker may need the user.
- [ ] **Step 2:** Check each and record the result:
  - Open the copy, edit it, Cmd+S: that file changes on disk and no download appears.
  - Load and calibrate the scan, press Back, then return: draft, scan, calibration and style are all there.
  - Quit and restart Chrome: the map resumes, and the next save works, asking for access at most once.
  - Change the file from a shell, then save: it asks, and Cancel leaves the file alone.
  - Drop the file on the window, edit, save: written in place.
  - Save in Safari: downloads, with the message.
- [ ] **Step 3:** For any failure, add a failing test where a fake can show it, fix it, and repeat the check.
- [ ] **Step 4:** Update the docs, then run `npm test && npm run build && npm run hygiene`. Expected: PASS.
- [ ] **Step 5:** Commit: `docs(editor): describe the file workflow`
