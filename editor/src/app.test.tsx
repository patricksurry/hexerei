import { undo } from '@codemirror/commands';
import { EditorView } from '@codemirror/view';
import { MapModel } from '@hexmap/canvas';
import { buildRenderGraph } from '@hexmap/renderer';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './app';
import { fitView, parseViewBox } from './lib/map-geometry';
import { SAMPLE_MAPS } from './lib/sample-maps';
import { createMemorySessionStore } from './lib/session-store';
import { type FakeFile, fakeFileHandle } from './test-utils/fake-file-handle';
import * as download from './utils/download';

const STAGE = { width: 1000, height: 800 };

function editorView(): EditorView {
  const dom = document.querySelector<HTMLElement>('.cm-editor');
  const view = dom && EditorView.findFromDOM(dom);
  if (!view) throw new Error('no editor');
  return view;
}

// These tests write their own extensions and features, so they start from a map without lettering.
vi.mock('./lib/sample-maps', async (importOriginal) => {
  const { SAMPLE_MAPS: samples } = await importOriginal<typeof import('./lib/sample-maps')>();
  const plain = (yaml: string) =>
    yaml.replace(/ {2}# === Free text ===\n(.+\n)+\n/, '').replace(/\nextensions:\n[\s\S]*$/, '');
  return { SAMPLE_MAPS: samples.map((sample) => ({ ...sample, yaml: plain(sample.yaml) })) };
});

const stage = () => screen.getByTestId('map-stage');
const statusBar = () => screen.getByRole('status', { name: 'Map status' });
/** The map is drawn in a shadow root, apart from the page. */
const mapRoot = () =>
  screen.queryByTestId('map-stage')?.querySelector('.map-svg')?.shadowRoot ?? undefined;
const svgTitle = () => mapRoot()?.querySelector('svg > title')?.textContent;
const select = (name: string) => screen.getByRole('combobox', { name }) as HTMLSelectElement;

const bfmGraph = buildRenderGraph(MapModel.load(SAMPLE_MAPS[0].yaml));

function centerOf(label: string) {
  const hex = bfmGraph.hexes.find((h) => h.label === label);
  if (!hex) throw new Error(`no hex ${label}`);
  return hex.center;
}

/** Where a world point appears on the freshly fitted stage. */
function worldOnStage(p: { x: number; y: number }) {
  const sheet = parseViewBox(mapRoot()?.innerHTML ?? '');
  if (!sheet) throw new Error('no map');
  const view = fitView(sheet, STAGE);
  return {
    clientX: (p.x - sheet.minX) * view.scale + view.x,
    clientY: (p.y - sheet.minY) * view.scale + view.y,
  };
}

/** Where the center of a Battle for Moscow hex appears on the freshly fitted stage. */
function hexOnStage(label: string) {
  return worldOnStage(centerOf(label));
}

type Keys = { metaKey?: boolean; shiftKey?: boolean; altKey?: boolean };

function clickHex(label: string, keys: Keys = {}) {
  const at = hexOnStage(label);
  fireEvent.pointerDown(stage(), { ...at, button: 0 });
  fireEvent.pointerUp(stage(), { ...at, ...keys });
}

/** The YAML line the cursor is on. */
function cursorLineText(): string {
  const view = editorView();
  return view.state.doc.lineAt(view.state.selection.main.head).text;
}

const yamlText = () => editorView().state.doc.toString();
const modePill = () => screen.getByRole('group', { name: 'Editing' });
const modePills = () => screen.queryByRole('group', { name: 'Editing' });
const featuresPill = () => screen.queryByRole('group', { name: 'Features here' });

function midpointOf(a: { x: number; y: number }, b: { x: number; y: number }) {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

function type(text: string) {
  const view = editorView();
  act(() => {
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
  });
}

/** Starts the editor and waits for its map. */
async function openApp(store = createMemorySessionStore()) {
  const view = render(<App store={store} />);
  // The map is drawn just after its stage appears.
  await waitFor(() => expect(svgTitle()).toBeDefined());
  return { ...view, store };
}

function dropFile(file: File, handle?: FileSystemFileHandle, target: EventTarget = document) {
  const event = new MouseEvent('drop', { bubbles: true, cancelable: true });
  const item = {
    kind: 'file',
    getAsFile: () => file,
    ...(handle && { getAsFileSystemHandle: async () => handle }),
  };
  Object.defineProperty(event, 'dataTransfer', {
    value: { items: [item], files: [file] },
  });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

const TINY_YAML = 'hexmap: "1.0"\nlayout:\n  orientation: flat-down\n  all: "0101 - 0303 fill"\n';

/** Drops a small map whose file can be saved in place. */
async function openTinyFile(): Promise<FakeFile> {
  const { handle, file } = fakeFileHandle('tiny.hexmap.yaml', TINY_YAML);
  dropFile(new File([TINY_YAML], 'tiny.hexmap.yaml'), handle);
  await waitFor(() => expect(yamlText()).toBe(TINY_YAML));
  return file;
}

type MenuName = 'File' | 'Edit' | 'View' | 'Underlay';

/** Opens one of the menus, unless it is open already. */
function openMenu(name: MenuName) {
  const button = screen.getByRole('button', { name });
  if (button.getAttribute('aria-expanded') !== 'true') fireEvent.click(button);
}

function choose(menu: MenuName, item: string | RegExp) {
  openMenu(menu);
  fireEvent.click(screen.getByRole('button', { name: item }));
}

/** Drags a slider: the browser sends input while it moves, and change on release. */
function slide(name: string, ...values: string[]) {
  const slider = screen.getByLabelText(name);
  for (const value of values) fireEvent.input(slider, { target: { value } });
  act(() => void slider.dispatchEvent(new Event('change', { bubbles: true })));
}

const mapMarkup = () => mapRoot()?.innerHTML;
const BFM = SAMPLE_MAPS[0].yaml;
const CALIBRATED = `${BFM}extensions:
  hexerei:
    underlay:
      image: ../images/bfm-scan.jpg
      anchors:
        "1701": [100, 100]
        "3010": [1100, 800]
`;

const unsavedMark = () => screen.queryByRole('img', { name: 'Unsaved changes' });

/** A file shortcut, pressed in the YAML editor; returns false once handled. */
const pressCtrl = (key: string) =>
  fireEvent.keyDown(document.querySelector('.cm-content') as HTMLElement, { key, ctrlKey: true });

describe('App', () => {
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(STAGE.width);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(STAGE.height);
    URL.createObjectURL = vi.fn(() => 'blob:scan');
    URL.revokeObjectURL = vi.fn();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('opens Battle for Moscow beside its YAML', async () => {
    await openApp();
    expect(svgTitle()).toBe('Battle for Moscow');
    expect(editorView().state.doc.toString()).toContain('id: battle-for-moscow');
    expect(statusBar()).toHaveTextContent(/\d+ ms/);
  });

  it('switches between the sample maps', async () => {
    await openApp();
    choose('File', 'The Russian Campaign');
    await waitFor(() => expect(svgTitle()).toBe('The Russian Campaign'));
    expect(editorView().state.doc.toString()).toContain('russian-campaign');
  });

  it('offers every style, detail level and grid mode', async () => {
    await openApp();
    openMenu('View');
    const options = (name: string) => [...select(name).options].map((o) => o.text);
    expect(options('Style')).toEqual([
      'Watercolor & Ink',
      '19th-Century Topographic',
      'Classic Operational',
      'X-Ray / Audit',
    ]);
    expect(options('Detail')).toEqual(['auto', 'overview', 'operational', 'tactical']);
    expect(options('Grid')).toEqual(['full', 'ticks', 'dots', 'none']);
  });

  it('renders the audit layer in the X-Ray style', async () => {
    await openApp();
    openMenu('View');
    fireEvent.change(select('Style'), { target: { value: 'xray' } });
    expect(mapRoot()?.querySelector('[data-plugin="audit"]')).toBeInstanceOf(Element);
    expect(select('Grid').value).toBe('full');
  });

  it('re-renders when a knob changes', async () => {
    await openApp();
    openMenu('View');
    const before = mapRoot()?.innerHTML;
    fireEvent.change(screen.getByLabelText('Seed'), { target: { value: '4242' } });
    expect(mapRoot()?.innerHTML).not.toBe(before);
    slide('Region noise', '0');
    fireEvent.change(select('Grid'), { target: { value: 'none' } });
    fireEvent.change(select('Detail'), { target: { value: 'tactical' } });
    expect(select('Detail').value).toBe('tactical');
  });

  it('reports YAML problems and keeps showing the last good map', async () => {
    await openApp();
    type('hexmap: "1.0"\nlayout:\n  label: XXYY\n');
    await waitFor(() => expect(statusBar()).toHaveTextContent('2 errors'));
    expect(svgTitle()).toBe('Battle for Moscow');
  });

  it('highlights the feature under the YAML cursor', async () => {
    await openApp();
    const view = editorView();
    const line = view.state.doc.toString().split('\n').indexOf('    label: "Moscow"') + 1;
    expect(line).toBeGreaterThan(0);
    act(() => view.dispatch({ selection: { anchor: view.state.doc.line(line).from } }));
    await waitFor(() => expect(stage().querySelector('.feature-highlight path')).not.toBeNull());
  });

  it('jumps the YAML cursor to the feature of a clicked hex', async () => {
    await openApp();
    clickHex('2703');
    expect(cursorLineText()).toMatch(/^\s*- at: /);
    expect(statusBar()).toHaveTextContent(/Feature \d+/);
  });

  it('shows the hex under the pointer', async () => {
    await openApp();
    fireEvent.pointerMove(stage(), hexOnStage('2909'));
    expect(statusBar()).toHaveTextContent('2909');
  });

  describe('selection', () => {
    it('cycles through the features of a hex, and jumps to one chosen from the pill', async () => {
      await openApp();
      clickHex('2703');
      // Moscow is a rail hub: eight railroads run into the major city.
      expect(featuresPill()).toHaveTextContent(/^1\/9:(railroad){8}major_city$/);
      expect(cursorLineText()).toContain('2703');
      clickHex('2703');
      expect(featuresPill()).toHaveTextContent(/^2\/9:/);
      const pill = featuresPill() as HTMLElement;
      fireEvent.click(within(pill).getByRole('button', { name: 'major_city' }));
      expect(cursorLineText()).toBe('  - at: "2703"');
      expect(featuresPill()).toHaveTextContent(/^9\/9:/);
      expect(modePill()).toHaveTextContent(/Editing #\d+ \(major_city\)/);
    });

    it('ignores the @all base: a click on a bare hex clears the selection', async () => {
      await openApp();
      clickHex('2703');
      expect(statusBar()).toHaveTextContent(/Feature \d+/);
      clickHex('2909');
      expect(statusBar()).not.toHaveTextContent(/Feature \d+/);
      expect(featuresPill()).toBeNull();
      expect(modePill()).toHaveTextContent(/(Cmd|Ctrl)\+click any hex to start a new feature/);
    });

    it('clears the selection with Escape, or a click beside the map', async () => {
      await openApp();
      clickHex('2703');
      fireEvent.keyDown(document.body, { key: 'Escape' });
      expect(statusBar()).not.toHaveTextContent(/Feature \d+/);
      clickHex('2703');
      fireEvent.pointerDown(stage(), { clientX: 2, clientY: 2, button: 0 });
      fireEvent.pointerUp(stage(), { clientX: 2, clientY: 2 });
      expect(statusBar()).not.toHaveTextContent(/Feature \d+/);
    });

    it('names the hexside under the pointer', async () => {
      await openApp();
      const side = midpointOf(centerOf('2108'), centerOf('2109'));
      fireEvent.pointerMove(stage(), worldOnStage(side));
      expect(statusBar()).toHaveTextContent('Hexside 2109/N');
    });

    it('selects a river from a click on its hexside', async () => {
      await openApp();
      const side = midpointOf(centerOf('1805'), centerOf('1804'));
      const at = worldOnStage(side);
      fireEvent.pointerDown(stage(), { ...at, button: 0 });
      fireEvent.pointerUp(stage(), at);
      expect(cursorLineText()).toContain('1705/S 1805/NW 1805/N');
    });
  });

  describe('direct manipulation', () => {
    const editedAt = () => /\n {2}- at: "([^"]*)"\n {4}terrain: \n$/.exec(yamlText())?.[1];

    it('starts a feature with Cmd+click, then adds, extends and removes atoms', async () => {
      await openApp();
      clickHex('2909', { metaKey: true });
      expect(editedAt()).toBe('2909');
      expect(cursorLineText()).toBe('    terrain: ');
      await waitFor(() => expect(modePill()).toHaveTextContent(/Editing #\d+/));
      clickHex('3010', { metaKey: true });
      expect(editedAt()).toBe('2909, 3010');
      clickHex('3009', { shiftKey: true });
      expect(editedAt()).toBe('2909, 3010 - 3009');
      clickHex('2909', { altKey: true });
      expect(editedAt()).toBe('3010 - 3009');
      clickHex('2909', { altKey: true });
      expect(statusBar()).toHaveTextContent('not part of this feature');
    });

    it('starts an empty feature from the button', async () => {
      await openApp();
      fireEvent.click(screen.getByRole('button', { name: '+ New Feature' }));
      expect(editedAt()).toBe('');
    });

    it('asks for a feature before extending or removing', async () => {
      await openApp();
      const before = yamlText();
      clickHex('2909', { shiftKey: true });
      expect(yamlText()).toBe(before);
      expect(statusBar()).toHaveTextContent('Select a feature first');
    });
  });

  describe('Simplify Paths', () => {
    const Long = `${TINY_YAML}terrain:
  hex: { forest: {} }
features:
  - at: "0101 0102 0103"
    terrain: forest
  - at: "0301 - 0302 - 0303"
    terrain: forest
`;
    const Short = Long.replace('0101 0102 0103', '0101 - 0103').replace('- 0302 ', '');

    it('shortens every path as one undo step, and says how many', async () => {
      await openApp();
      type(Long);
      await waitFor(() => expect(svgTitle()).not.toBe('Battle for Moscow'));
      choose('Edit', 'Simplify Paths');
      expect(yamlText()).toBe(Short);
      expect(statusBar()).toHaveTextContent('Simplified 2 paths');
      choose('Edit', 'Simplify Paths');
      expect(statusBar()).toHaveTextContent('No paths to shorten');
      act(() => void undo(editorView()));
      expect(yamlText()).toBe(Long);
    });

    it('waits until the YAML is a map again', async () => {
      await openApp();
      type(`${Long}oops: [`);
      openMenu('Edit');
      await waitFor(() =>
        expect(screen.getByRole('button', { name: 'Simplify Paths' })).toBeDisabled()
      );
    });
  });

  it('toggles loud labels with L or the toolbar, and leaves them out of the export', async () => {
    const saved = vi.spyOn(download, 'downloadFile').mockImplementation(() => undefined);
    await openApp();
    const toggle = () => screen.getByRole('button', { name: 'Labels+' });
    expect(stage().querySelector('.loud-labels')).toBeNull();
    fireEvent.keyDown(document.body, { key: 'l' });
    expect(toggle()).toHaveAttribute('aria-pressed', 'true');
    expect(stage().querySelector('.loud-labels')).not.toBeNull();
    choose('File', 'SVG');
    expect(String(saved.mock.calls[0][0])).not.toContain('loud-labels');
    fireEvent.click(toggle());
    expect(stage().querySelector('.loud-labels')).toBeNull();
    // Typing an L in the YAML is just typing.
    fireEvent.keyDown(document.querySelector('.cm-content') as HTMLElement, { key: 'l' });
    expect(toggle()).toHaveAttribute('aria-pressed', 'false');
  });

  it('saves the YAML and exports the SVG', async () => {
    const saved = vi.spyOn(download, 'downloadFile').mockImplementation(() => undefined);
    await openApp();
    choose('File', /^Save(?! As)/);
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
    choose('File', 'SVG');
    expect(saved.mock.calls.map(([, name, type]) => [name, type])).toEqual([
      ['battle-for-moscow.hexmap.yaml', 'text/yaml'],
      ['battle-for-moscow-watercolor.svg', 'image/svg+xml'],
    ]);
    expect(saved.mock.calls[0][0]).toContain('id: battle-for-moscow');
  });

  it('opens a YAML file', async () => {
    await openApp();
    const { handle } = fakeFileHandle('tiny.hexmap.yaml', TINY_YAML);
    vi.stubGlobal('showOpenFilePicker', async () => [handle]);
    choose('File', /^Open…/);
    await waitFor(() => expect(yamlText()).toBe(TINY_YAML));
    expect(screen.getByText('tiny.hexmap.yaml')).toBeInTheDocument();
  });

  it('collapses the YAML pane', async () => {
    await openApp();
    fireEvent.click(screen.getByRole('button', { name: 'Hide YAML' }));
    expect(document.querySelector('.yaml-pane')).toHaveClass('is-collapsed');
    fireEvent.click(screen.getByRole('button', { name: 'Show YAML' }));
    expect(document.querySelector('.yaml-pane')).not.toHaveClass('is-collapsed');
  });

  it('resizes the YAML pane from the keyboard', async () => {
    await openApp();
    const separator = screen.getByRole('separator', { name: 'Resize YAML pane' });
    fireEvent.keyDown(separator, { key: 'ArrowRight' });
    expect(separator).toHaveAttribute('aria-valuenow', '45');
    expect(
      document.querySelector<HTMLElement>('.yaml-pane')?.style.getPropertyValue('--pane-width')
    ).toBe('45%');
    fireEvent.keyDown(separator, { key: 'Enter' });
    expect(separator).toHaveAttribute('aria-valuenow', '45');
  });

  it('opens a dropped YAML file or scan image', async () => {
    await openApp();
    const yamlFile = new File(
      ['hexmap: "1.0"\nlayout:\n  orientation: flat-down\n  all: "0101 - 0202 fill"\n'],
      'drop.yaml'
    );
    expect(dropFile(yamlFile).defaultPrevented).toBe(true);
    await waitFor(() => expect(editorView().state.doc.toString()).toContain('0101 - 0202'));
    dropFile(new File(['png'], 'scan.png', { type: 'image/png' }));
    await waitFor(() =>
      expect(stage().querySelector('.underlay-layer img')).toHaveAttribute(
        'alt',
        'Reference scan scan.png'
      )
    );
  });

  it('does not undo into the previous map', async () => {
    await openApp();
    type('hexmap: "1.0"\n# mine\n');
    choose('File', 'The Russian Campaign');
    await waitFor(() => expect(yamlText()).toBe(SAMPLE_MAPS[1].yaml));
    act(() => void undo(editorView()));
    expect(yamlText()).toBe(SAMPLE_MAPS[1].yaml);
  });

  it('does not paste a file dropped on the YAML into the map it replaces', async () => {
    const { store } = await openApp();
    type(`${SAMPLE_MAPS[0].yaml}# mine\n`);
    const pane = document.querySelector('.cm-content') as HTMLElement;
    const { handle } = fakeFileHandle('tiny.hexmap.yaml', TINY_YAML);
    // Opening is slow enough for the text editor's own drop handling to finish first.
    vi.spyOn(File.prototype, 'text').mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 100));
      return TINY_YAML;
    });
    dropFile(new File([TINY_YAML], 'tiny.hexmap.yaml'), handle, pane);
    await waitFor(() => expect(yamlText()).toBe(TINY_YAML));
    const left = (await store.list()).find(({ name }) => name.startsWith('battle'));
    expect(left?.draft).toBe(`${SAMPLE_MAPS[0].yaml}# mine\n`);
  });

  it('saves a dropped file back to itself', async () => {
    await openApp();
    const file = await openTinyFile();
    type(`${TINY_YAML}# mine\n`);
    choose('File', /^Save(?! As)/);
    await waitFor(() => expect(file.writes).toEqual([`${TINY_YAML}# mine\n`]));
  });

  it('saves with the keyboard from inside the YAML editor', async () => {
    await openApp();
    const file = await openTinyFile();
    type(`${TINY_YAML}# mine\n`);
    expect(pressCtrl('s')).toBe(false);
    await waitFor(() => expect(file.writes).toEqual([`${TINY_YAML}# mine\n`]));
  });

  it('marks unsaved changes beside the name and in the tab title', async () => {
    await openApp();
    await openTinyFile();
    expect(unsavedMark()).toBeNull();
    expect(document.title).toBe('tiny.hexmap.yaml · hexerei');
    type(`${TINY_YAML}# mine\n`);
    expect(unsavedMark()).not.toBeNull();
    expect(document.title).toBe('● tiny.hexmap.yaml · hexerei');
    pressCtrl('s');
    await waitFor(() => expect(unsavedMark()).toBeNull());
  });

  it('offers Revert only when there is something to go back to', async () => {
    await openApp();
    openMenu('File');
    const revert = () => screen.getByRole('button', { name: 'Revert to Saved' });
    expect(revert()).toBeDisabled();
    type('hexmap: "1.0"\n');
    expect(revert()).toBeEnabled();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    fireEvent.click(revert());
    await waitFor(() => expect(yamlText()).toBe(SAMPLE_MAPS[0].yaml));
  });

  it('starts a new map, and reopens or removes the edited one from Open Recent', async () => {
    await openApp();
    openMenu('File');
    expect(screen.getByText('No recent maps')).toBeInTheDocument();
    type(`${SAMPLE_MAPS[0].yaml}# mine\n`);
    choose('File', 'New');
    await waitFor(() => expect(svgTitle()).toBe('Untitled Map'));
    const recent = 'battle-for-moscow.hexmap.yaml · unsaved';
    choose('File', recent);
    await waitFor(() => expect(yamlText()).toContain('# mine'));
    choose('File', 'New');
    await waitFor(() => expect(svgTitle()).toBe('Untitled Map'));
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    choose('File', 'Remove battle-for-moscow.hexmap.yaml');
    expect(await screen.findByText('No recent maps')).toBeInTheDocument();
  });

  describe('toolbar', () => {
    const opacity = () => screen.queryByRole('slider', { name: 'Map opacity' });
    const mapOpacity = () => stage().querySelector<HTMLElement>('.map-svg')?.style.opacity;
    const audit = () => mapRoot()?.querySelector('[data-plugin="audit"]');
    const xray = () => screen.getByRole('button', { name: 'X-Ray' });

    async function openWithScan(store = createMemorySessionStore()) {
      const view = await openApp(store);
      type(CALIBRATED);
      dropFile(new File(['jpeg'], 'bfm-scan.jpg', { type: 'image/jpeg' }));
      await waitFor(() => expect(stage().querySelector('.underlay-layer')).not.toBeNull());
      return view;
    }

    it('fades the map over the scan, in X-Ray too', async () => {
      await openApp();
      expect(opacity()).toBeNull();
      await waitFor(() => expect(mapOpacity()).toBe(''));
      cleanup();
      await openWithScan();
      fireEvent.change(opacity() as HTMLElement, { target: { value: '30' } });
      expect(mapOpacity()).toBe('0.3');
      fireEvent.click(xray());
      expect(mapOpacity()).toBe('0.3');
      expect(opacity()).toHaveValue('30');
    });

    it('switches the same X-Ray as the style list', async () => {
      await openApp();
      fireEvent.click(xray());
      expect(xray()).toHaveAttribute('aria-pressed', 'true');
      expect(audit()).not.toBeNull();
      openMenu('View');
      expect(select('Style').value).toBe('xray');
      fireEvent.change(select('Style'), { target: { value: 'watercolor' } });
      expect(xray()).toHaveAttribute('aria-pressed', 'false');
      expect(audit()).toBeNull();
      expect(yamlText()).toBe(BFM);
    });

    it('takes the place of the controls in the menus', async () => {
      await openWithScan();
      openMenu('Underlay');
      expect(screen.getAllByRole('slider', { name: 'Map opacity' })).toHaveLength(1);
      expect(screen.queryByRole('radio')).toBeNull();
      openMenu('View');
      expect(screen.getAllByRole('button', { name: 'Labels+' })).toHaveLength(1);
    });

    it('still takes the L key after the slider was used', async () => {
      await openWithScan();
      fireEvent.keyDown(opacity() as HTMLElement, { key: 'l' });
      expect(stage().querySelector('.loud-labels')).not.toBeNull();
    });

    it('opens a session left in swipe mode in the normal view', async () => {
      const { store, unmount } = await openWithScan();
      await act(async () => void window.dispatchEvent(new Event('pagehide')));
      unmount();
      const [{ id }] = await store.list();
      const stored = await store.load(id);
      if (!stored) throw new Error('not stored');
      const view = { ...stored.view, compare: 'swipe' };
      await store.put({ ...stored, view });
      await openApp(store);
      await waitFor(() => expect(mapOpacity()).toBe('0.6'));
      expect(audit()).toBeNull();
      expect(screen.queryByRole('slider', { name: 'Swipe curtain' })).toBeNull();
    });
  });

  describe('style in the YAML', () => {
    it('writes nothing when a map is opened or looked at', async () => {
      await openApp();
      openMenu('View');
      fireEvent.change(select('Style'), { target: { value: 'xray' } });
      fireEvent.change(select('Detail'), { target: { value: 'tactical' } });
      expect(yamlText()).toBe(BFM);
      expect(unsavedMark()).toBeNull();
    });

    it('writes a chosen style, which undo takes back', async () => {
      await openApp();
      openMenu('View');
      fireEvent.change(select('Style'), { target: { value: 'classic' } });
      expect(yamlText()).toBe(`${BFM}extensions:\n  hexerei:\n    style:\n      pack: classic\n`);
      expect(select('Style').value).toBe('classic');
      act(() => void undo(editorView()));
      expect(yamlText()).toBe(BFM);
      expect(select('Style').value).toBe('watercolor');
    });

    it('follows the style typed in the YAML', async () => {
      await openApp();
      openMenu('View');
      type(`${BFM}extensions: { hexerei: { style: { pack: topographic, grid: dots } } }\n`);
      expect([select('Style').value, select('Grid').value]).toEqual(['topographic', 'dots']);
    });

    it('applies the CSS and margin in the YAML, in X-Ray too', async () => {
      await openApp();
      const widthOf = () => Number(mapRoot()?.querySelector('svg')?.getAttribute('width'));
      const before = widthOf();
      const css = '.label.hex-1804 { fill: red }';
      type(`${BFM}extensions: { hexerei: { style: { margin: [0, 0, 0, 100], css: "${css}" } } }\n`);
      const styleText = () => mapRoot()?.querySelector('style')?.textContent;
      expect(styleText()).toContain(css);
      expect(widthOf()).toBeCloseTo(before + Math.sqrt(3) * bfmGraph.hexSize, 1);
      openMenu('View');
      fireEvent.change(select('Style'), { target: { value: 'xray' } });
      expect(styleText()).toContain(css);
    });

    it('previews a slider while it moves, and writes it once let go', async () => {
      await openApp();
      openMenu('View');
      const before = mapMarkup();
      fireEvent.input(screen.getByLabelText('River meander'), { target: { value: '0.4' } });
      expect(mapMarkup()).not.toBe(before);
      expect(yamlText()).toBe(BFM);
      slide('River meander', '0.3', '0.45');
      expect(yamlText()).toContain('river_meander: 0.45');
      act(() => void undo(editorView()));
      expect(yamlText()).toBe(BFM);
      expect(mapMarkup()).toBe(before);
    });

    it('forgets a slider movement that is abandoned, and keeps what is typed after it', async () => {
      await openApp();
      openMenu('View');
      const before = mapMarkup();
      const slider = screen.getByLabelText('River meander');
      fireEvent.input(slider, { target: { value: '0.4' } });
      fireEvent.keyDown(slider, { key: 'Escape' });
      expect(screen.queryByLabelText('River meander')).toBeNull();
      expect(mapMarkup()).toBe(before);

      openMenu('View');
      fireEvent.input(screen.getByLabelText('River meander'), { target: { value: '0.4' } });
      type(
        `${BFM}extensions: { hexerei: { style: { river_meander: 0.1, seed: 99, grid: none } } }\n`
      );
      expect(select('Grid').value).toBe('none');
      fireEvent.change(select('Grid'), { target: { value: 'dots' } });
      expect(yamlText()).toContain('river_meander: 0.1, seed: 99, grid: dots');
    });

    it('says so when the extensions cannot be written', async () => {
      await openApp();
      openMenu('View');
      const text = `${BFM}extensions: [mine]\n`;
      type(text);
      fireEvent.change(select('Style'), { target: { value: 'classic' } });
      expect(yamlText()).toBe(text);
      expect(statusBar()).toHaveTextContent('Could not write to extensions.hexerei');
    });

    it('keeps the last good style, and locks its controls, while the YAML is broken', async () => {
      await openApp();
      openMenu('View');
      fireEvent.change(select('Style'), { target: { value: 'classic' } });
      type(`${yamlText()}oops: [`);
      expect(select('Style').value).toBe('classic');
      expect(select('Style')).toBeDisabled();
      expect(screen.getByLabelText('Seed')).toBeDisabled();
      expect(select('Detail')).toBeEnabled();
    });

    it('locks the knobs in X-Ray, which has its own', async () => {
      await openApp();
      openMenu('View');
      fireEvent.change(select('Style'), { target: { value: 'xray' } });
      expect(screen.getByLabelText('Region noise')).toBeDisabled();
      expect(select('Style')).toBeEnabled();
    });
  });

  describe('reference scan', () => {
    function loadScan(name = 'bfm-scan.jpg') {
      const file = new File(['jpeg'], name, { type: 'image/jpeg' });
      openMenu('Underlay');
      fireEvent.change(screen.getByLabelText('Load Image…'), { target: { files: [file] } });
    }

    const calibration = () => screen.queryByRole('group', { name: 'Calibration' });
    const mapSvg = () => stage().querySelector('.map-svg');
    const scan = () => stage().querySelector('.underlay-layer img') as HTMLImageElement;

    /** Clicks a hex where the fitted map has it, and accepts or retypes the label suggested. */
    function clickScan(label: string, suggestion: string) {
      const at = hexOnStage(label);
      fireEvent.pointerDown(stage(), { ...at, button: 0 });
      fireEvent.pointerUp(stage(), at);
      const prompt = screen.getByRole('form', { name: 'Hex label' });
      const input = within(prompt).getByRole('textbox');
      expect(input).toHaveValue(suggestion);
      fireEvent.change(input, { target: { value: label } });
      fireEvent.submit(prompt);
    }

    it('starts calibrating with only the scan in view, suggesting the corner hexes', async () => {
      await openApp();
      clickHex('2703');
      loadScan();
      expect(mapSvg()).not.toBeVisible();
      expect(modePills()).toBeNull();
      // 1802 is where the click is, but not what the scan, which is not lined up, shows there.
      clickScan('1802', '1701');
      expect(calibration()).toHaveTextContent('Step 2/2');
      // The menu the scan was picked from no longer covers it.
      expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
      clickScan('2909', '3010');
      expect(calibration()).toBeNull();
      expect(mapSvg()).toBeVisible();
      expect(yamlText()).toMatch(/"1802": \[.*\n\s*"2909": \[/);
    });

    it('looks at the top left of the scan, then the bottom right, then the whole map', async () => {
      await openApp();
      const view = () =>
        stage().querySelector<HTMLElement>('.underlay-layer .world')?.style.transform ?? '';
      const fitted = stage().querySelector<HTMLElement>('.map-layer .world')?.style.transform;
      loadScan();
      vi.spyOn(scan(), 'naturalWidth', 'get').mockReturnValue(1000);
      vi.spyOn(scan(), 'naturalHeight', 'get').mockReturnValue(700);
      fireEvent.load(scan());
      const first = view();
      const scale = Number(/scale\((.+)\)/.exec(first)?.[1]);
      const mapWidth = bfmGraph.bounds.maxX - bfmGraph.bounds.minX;
      expect(scale).toBeCloseTo(STAGE.width / (mapWidth / 3), 6);
      const click = (clientX: number, clientY: number) => {
        fireEvent.pointerDown(stage(), { clientX, clientY, button: 0 });
        fireEvent.pointerUp(stage(), { clientX, clientY });
        // Waiting for the label does not move the view.
        fireEvent.submit(screen.getByRole('form', { name: 'Hex label' }));
      };
      click(100, 100);
      const second = view();
      expect(second).not.toBe(first);
      expect(second).toContain(`scale(${scale})`);
      click(900, 700);
      expect(view()).toBe(fitted);
    });

    it('leaves a half-typed label alone when the pointer moves', async () => {
      await openApp();
      loadScan();
      const at = hexOnStage('1802');
      fireEvent.pointerDown(stage(), { ...at, button: 0 });
      fireEvent.pointerUp(stage(), at);
      const input = within(screen.getByRole('form', { name: 'Hex label' })).getByRole('textbox');
      const { value, selectionStart, selectionEnd } = input as HTMLInputElement;
      expect([selectionStart, selectionEnd]).toEqual([0, value.length]);
      fireEvent.change(input, { target: { value: '18' } });
      (input as HTMLInputElement).setSelectionRange(2, 2);
      fireEvent.pointerMove(stage(), hexOnStage('2205'));
      expect((input as HTMLInputElement).selectionStart).toBe(2);
    });

    it('stays where it was panned to when the YAML is edited meanwhile', async () => {
      await openApp();
      loadScan();
      vi.spyOn(scan(), 'naturalWidth', 'get').mockReturnValue(1000);
      vi.spyOn(scan(), 'naturalHeight', 'get').mockReturnValue(700);
      fireEvent.load(scan());
      const view = () =>
        stage().querySelector<HTMLElement>('.underlay-layer .world')?.style.transform;
      const before = view();
      fireEvent.wheel(stage(), { deltaY: -400, clientX: 300, clientY: 200 });
      const panned = view();
      expect(panned).not.toBe(before);
      type(yamlText().replace('title: "Battle for Moscow"', 'title: "Renamed"'));
      await waitFor(() => expect(svgTitle()).toBe('Renamed'));
      expect(calibration()).not.toBeNull();
      expect(view()).toBe(panned);
    });

    it('keeps the first mark where the scan was clicked', async () => {
      await openApp();
      loadScan();
      const marks = () =>
        [...stage().querySelectorAll('.calibration-marks circle')].map((mark) => [
          mark.getAttribute('cx'),
          mark.getAttribute('cy'),
        ]);
      const at = hexOnStage('1802');
      fireEvent.pointerDown(stage(), { ...at, button: 0 });
      fireEvent.pointerUp(stage(), at);
      const clicked = marks();
      expect(clicked).toHaveLength(1);
      fireEvent.submit(screen.getByRole('form', { name: 'Hex label' }));
      expect(marks()).toEqual(clicked);
    });

    it('does not calibrate a scan that the YAML has anchors for', async () => {
      await openApp();
      type(CALIBRATED);
      loadScan();
      expect(calibration()).toBeNull();
      expect(mapSvg()).toBeVisible();
      choose('Underlay', 'Calibrate (2-point)');
      expect(calibration()).not.toBeNull();
    });

    it.each([
      ['Escape', () => fireEvent.keyDown(document.body, { key: 'Escape' })],
      ['Cancel', () => fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))],
    ])('stops calibrating with %s, before or after the first click', async (_, stop) => {
      await openApp();
      loadScan();
      stop();
      expect(calibration()).toBeNull();
      expect(mapSvg()).toBeVisible();
      choose('Underlay', 'Calibrate (2-point)');
      clickScan('1802', '1701');
      stop();
      expect(calibration()).toBeNull();
      expect(yamlText()).not.toContain('anchors');
      expect(scan()).toBeInTheDocument();
    });

    it('goes back to the map when loading the scan is undone', async () => {
      await openApp();
      type(CALIBRATED);
      loadScan('other.jpg');
      expect(calibration()).not.toBeNull();
      act(() => void undo(editorView()));
      expect(calibration()).toBeNull();
      expect(mapSvg()).toBeVisible();
    });

    it('gives up on an image the browser cannot show', async () => {
      await openApp();
      loadScan('scan.heic');
      fireEvent.error(scan());
      expect(calibration()).toBeNull();
      expect(mapSvg()).toBeVisible();
      expect(statusBar()).toHaveTextContent('This browser cannot show scan.heic');
      choose('Underlay', 'Calibrate (2-point)');
      expect(calibration()).toBeNull();
      expect(mapSvg()).toBeVisible();
    });

    it('loads under the map, and clears', async () => {
      await openApp();
      loadScan();
      expect(stage().querySelector('.underlay-layer img')).toHaveAttribute('src', 'blob:scan');
      choose('Underlay', 'Clear');
      expect(stage().querySelector('.underlay-layer')).toBeNull();
      expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:scan');
      expect(yamlText()).toBe(BFM);
    });

    it('calibrates from two hexes', async () => {
      await openApp();
      loadScan();
      expect(calibration()).toHaveTextContent(
        'Step 1/2: Click any clearly labeled hex near one corner of the scan'
      );

      for (const label of ['1701', '3010']) {
        const at = hexOnStage(label);
        fireEvent.pointerDown(stage(), { ...at, button: 0 });
        fireEvent.pointerUp(stage(), at);
        const prompt = screen.getByRole('form', { name: 'Hex label' });
        const input = within(prompt).getByRole('textbox');
        expect(input).toHaveValue(label);
        fireEvent.submit(prompt);
      }
      expect(statusBar()).toHaveTextContent('Scan calibrated');
      expect(screen.queryByRole('form', { name: 'Hex label' })).toBeNull();
      const anchors = () =>
        [...yamlText().matchAll(/"(1701|3010)": \[([\d.-]+), ([\d.-]+)\]/g)].map(([, ...a]) => a);
      const before = anchors();
      expect(before.map(([label]) => label)).toEqual(['1701', '3010']);
      // The scan moves right, so each hex is further left on it.
      choose('Underlay', 'Nudge right');
      const after = anchors();
      expect(Number(after[0][1])).toBeLessThan(Number(before[0][1]));
      expect(after[0][2]).toBe(before[0][2]);
    });

    it('fits a newly loaded scan to the width of the map', async () => {
      await openApp();
      loadScan();
      const image = stage().querySelector('.underlay-layer img') as HTMLImageElement;
      vi.spyOn(image, 'naturalWidth', 'get').mockReturnValue(1000);
      vi.spyOn(image, 'naturalHeight', 'get').mockReturnValue(700);
      fireEvent.load(image);
      const width = bfmGraph.bounds.maxX - bfmGraph.bounds.minX;
      const [scale] = (image.style.transform.match(/matrix\(([^,]+)/) ?? []).slice(1).map(Number);
      expect(scale).toBeCloseTo(width / 1000, 9);
    });

    it('names the scan of a map that is not here, and lines it up once loaded', async () => {
      await openApp();
      type(CALIBRATED);
      expect(screen.getByText("This map's scan is bfm-scan.jpg")).toBeInTheDocument();
      fireEvent.change(screen.getByLabelText('Load it…'), {
        target: { files: [new File(['jpeg'], 'bfm-scan.jpg', { type: 'image/jpeg' })] },
      });
      expect(screen.queryByText("This map's scan is bfm-scan.jpg")).toBeNull();
      expect(yamlText()).toBe(CALIBRATED);
      const image = screen.getByAltText('Reference scan bfm-scan.jpg');
      const [cos, sin] = (image.style.transform.match(/matrix\((.+)\)/)?.[1] ?? '')
        .split(', ')
        .map(Number);
      const [a, b] = [centerOf('1701'), centerOf('3010')];
      const expected = Math.hypot(b.x - a.x, b.y - a.y) / Math.hypot(1000, 700);
      expect(Math.hypot(cos, sin)).toBeCloseTo(expected, 6);
      openMenu('Underlay');
      expect(screen.getByRole('button', { name: 'Nudge left' })).toBeInTheDocument();
    });

    it('drops the anchors of another scan, and undoing brings back its name', async () => {
      await openApp();
      type(CALIBRATED);
      loadScan('other.jpg');
      expect(yamlText()).toContain('image: other.jpg');
      expect(yamlText()).not.toContain('anchors');
      act(() => void undo(editorView()));
      expect(yamlText()).toBe(CALIBRATED);
      // The scan in hand is not the one these anchors belong to.
      expect(stage().querySelector('.underlay-layer')).toBeNull();
      expect(screen.getByText("This map's scan is bfm-scan.jpg")).toBeInTheDocument();
    });

    it('forgets a scan that is not here', async () => {
      await openApp();
      type(CALIBRATED);
      choose('Underlay', 'Clear');
      expect(yamlText()).toBe(BFM);
      expect(screen.queryByText("This map's scan is bfm-scan.jpg")).toBeNull();
    });

    it('does not calibrate into broken YAML', async () => {
      await openApp();
      loadScan();
      const confirmHex = (label: string) => {
        const at = hexOnStage(label);
        fireEvent.pointerDown(stage(), { ...at, button: 0 });
        fireEvent.pointerUp(stage(), at);
      };
      confirmHex('1701');
      fireEvent.submit(screen.getByRole('form', { name: 'Hex label' }));
      confirmHex('3010');
      const broken = `${yamlText()}oops: [`;
      type(broken);
      fireEvent.submit(screen.getByRole('form', { name: 'Hex label' }));
      expect(yamlText()).toBe(broken);
      expect(statusBar()).not.toHaveTextContent('Scan calibrated');
    });

    it('does not take a scan while the YAML is broken', async () => {
      await openApp();
      type(`${BFM}oops: [`);
      dropFile(new File(['jpeg'], 'bfm-scan.jpg', { type: 'image/jpeg' }));
      await waitFor(() =>
        expect(statusBar()).toHaveTextContent('Fix the YAML before changing the scan')
      );
      expect(stage().querySelector('.underlay-layer')).toBeNull();
    });

    it('rejects a label that is not on the map', async () => {
      await openApp();
      loadScan();
      const at = hexOnStage('2909');
      fireEvent.pointerDown(stage(), { ...at, button: 0 });
      fireEvent.pointerUp(stage(), at);
      const prompt = screen.getByRole('form', { name: 'Hex label' });
      fireEvent.change(within(prompt).getByRole('textbox'), { target: { value: '9999' } });
      fireEvent.submit(prompt);
      expect(prompt).toHaveTextContent('No hex 9999 on this map');
      fireEvent.click(within(prompt).getByRole('button', { name: 'Cancel' }));
      expect(screen.queryByRole('form', { name: 'Hex label' })).toBeNull();
    });

    it('comes back after a reload with its calibration, the draft and the style', async () => {
      const { store, unmount } = await openApp();
      type(CALIBRATED);
      openMenu('View');
      fireEvent.change(select('Style'), { target: { value: 'classic' } });
      loadScan();
      const placed = screen.getByAltText('Reference scan bfm-scan.jpg').style.transform;
      const draft = yamlText();
      await act(async () => void window.dispatchEvent(new Event('pagehide')));
      unmount();

      await openApp(store);
      expect(yamlText()).toBe(draft);
      openMenu('View');
      expect(select('Style').value).toBe('classic');
      const image = await screen.findByAltText('Reference scan bfm-scan.jpg');
      expect(image.style.transform).toBe(placed);
    });
  });
});
