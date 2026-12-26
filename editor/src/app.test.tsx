import { EditorView } from '@codemirror/view';
import { MapModel } from '@hexmap/canvas';
import { buildRenderGraph } from '@hexmap/renderer';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './app';
import { fitView, parseViewBox } from './lib/map-geometry';
import { SAMPLE_MAPS } from './lib/sample-maps';
import * as download from './utils/download';

const STAGE = { width: 1000, height: 800 };

function editorView(): EditorView {
  const dom = document.querySelector<HTMLElement>('.cm-editor');
  const view = dom && EditorView.findFromDOM(dom);
  if (!view) throw new Error('no editor');
  return view;
}

const stage = () => screen.getByTestId('map-stage');
const statusBar = () => screen.getByRole('status', { name: 'Map status' });
const svgTitle = () => stage().querySelector('.map-svg svg > title')?.textContent;
const select = (name: string) => screen.getByRole('combobox', { name }) as HTMLSelectElement;

const bfmGraph = buildRenderGraph(MapModel.load(SAMPLE_MAPS[0].yaml));

function centerOf(label: string) {
  const hex = bfmGraph.hexes.find((h) => h.label === label);
  if (!hex) throw new Error(`no hex ${label}`);
  return hex.center;
}

/** Where a world point appears on the freshly fitted stage. */
function worldOnStage(p: { x: number; y: number }) {
  const sheet = parseViewBox(stage().querySelector('.map-svg')?.innerHTML ?? '');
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

describe('App', () => {
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(STAGE.width);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(STAGE.height);
    URL.createObjectURL = vi.fn(() => 'blob:scan');
    URL.revokeObjectURL = vi.fn();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('opens Battle for Moscow beside its YAML', () => {
    render(<App />);
    expect(svgTitle()).toBe('Battle for Moscow');
    expect(editorView().state.doc.toString()).toContain('id: battle-for-moscow');
    expect(statusBar()).toHaveTextContent(/\d+ ms/);
  });

  it('switches between the sample maps', () => {
    render(<App />);
    fireEvent.change(select('Map'), { target: { value: 'russian-campaign' } });
    expect(svgTitle()).toBe('The Russian Campaign');
    expect(editorView().state.doc.toString()).toContain('russian-campaign');
  });

  it('offers every style, detail level and grid mode', () => {
    render(<App />);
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

  it('renders the audit layer in the X-Ray style', () => {
    render(<App />);
    fireEvent.change(select('Style'), { target: { value: 'xray' } });
    expect(stage().querySelector('[data-plugin="audit"]')).not.toBeNull();
    expect(select('Grid').value).toBe('full');
  });

  it('re-renders when a knob changes', () => {
    render(<App />);
    const before = stage().querySelector('.map-svg')?.innerHTML;
    fireEvent.change(screen.getByLabelText('Seed'), { target: { value: '4242' } });
    expect(stage().querySelector('.map-svg')?.innerHTML).not.toBe(before);
    fireEvent.change(screen.getByLabelText('Region noise'), { target: { value: '0' } });
    fireEvent.change(select('Grid'), { target: { value: 'none' } });
    fireEvent.change(select('Detail'), { target: { value: 'tactical' } });
    expect(select('Detail').value).toBe('tactical');
  });

  it('reports YAML problems and keeps showing the last good map', async () => {
    render(<App />);
    type('hexmap: "1.0"\nlayout:\n  label: XXYY\n');
    await waitFor(() => expect(statusBar()).toHaveTextContent('2 errors'));
    expect(svgTitle()).toBe('Battle for Moscow');
  });

  it('highlights the feature under the YAML cursor', async () => {
    render(<App />);
    const view = editorView();
    const line = view.state.doc.toString().split('\n').indexOf('    label: "Moscow"') + 1;
    expect(line).toBeGreaterThan(0);
    act(() => view.dispatch({ selection: { anchor: view.state.doc.line(line).from } }));
    await waitFor(() => expect(stage().querySelector('.feature-highlight path')).not.toBeNull());
  });

  it('jumps the YAML cursor to the feature of a clicked hex', () => {
    render(<App />);
    clickHex('2703');
    expect(cursorLineText()).toMatch(/^\s*- at: /);
    expect(statusBar()).toHaveTextContent(/Feature \d+/);
  });

  it('shows the hex under the pointer', () => {
    render(<App />);
    fireEvent.pointerMove(stage(), hexOnStage('2909'));
    expect(statusBar()).toHaveTextContent('2909');
  });

  describe('selection', () => {
    it('cycles through the features of a hex, and jumps to one chosen from the pill', () => {
      render(<App />);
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

    it('ignores the @all base: a click on a bare hex clears the selection', () => {
      render(<App />);
      clickHex('2703');
      expect(statusBar()).toHaveTextContent(/Feature \d+/);
      clickHex('2909');
      expect(statusBar()).not.toHaveTextContent(/Feature \d+/);
      expect(featuresPill()).toBeNull();
      expect(modePill()).toHaveTextContent(/(Cmd|Ctrl)\+click any hex to start a new feature/);
    });

    it('clears the selection with Escape, or a click beside the map', () => {
      render(<App />);
      clickHex('2703');
      fireEvent.keyDown(document.body, { key: 'Escape' });
      expect(statusBar()).not.toHaveTextContent(/Feature \d+/);
      clickHex('2703');
      fireEvent.pointerDown(stage(), { clientX: 2, clientY: 2, button: 0 });
      fireEvent.pointerUp(stage(), { clientX: 2, clientY: 2 });
      expect(statusBar()).not.toHaveTextContent(/Feature \d+/);
    });

    it('names the hexside under the pointer', () => {
      render(<App />);
      const side = midpointOf(centerOf('2108'), centerOf('2109'));
      fireEvent.pointerMove(stage(), worldOnStage(side));
      expect(statusBar()).toHaveTextContent('Hexside 2109/N');
    });

    it('selects a river from a click on its hexside', () => {
      render(<App />);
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
      render(<App />);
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

    it('starts an empty feature from the button', () => {
      render(<App />);
      fireEvent.click(screen.getByRole('button', { name: '+ New Feature' }));
      expect(editedAt()).toBe('');
    });

    it('asks for a feature before extending or removing', () => {
      render(<App />);
      const before = yamlText();
      clickHex('2909', { shiftKey: true });
      expect(yamlText()).toBe(before);
      expect(statusBar()).toHaveTextContent('Select a feature first');
    });
  });

  it('toggles loud labels with L or the toolbar, and leaves them out of the export', () => {
    const saved = vi.spyOn(download, 'downloadFile').mockImplementation(() => undefined);
    render(<App />);
    const toggle = screen.getByRole('button', { name: 'Labels+' });
    expect(stage().querySelector('.loud-labels')).toBeNull();
    fireEvent.keyDown(document.body, { key: 'l' });
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    expect(stage().querySelector('.loud-labels')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Export SVG' }));
    expect(String(saved.mock.calls[0][0])).not.toContain('loud-labels');
    fireEvent.click(toggle);
    expect(stage().querySelector('.loud-labels')).toBeNull();
    // Typing an L in the YAML is just typing.
    fireEvent.keyDown(document.querySelector('.cm-content') as HTMLElement, { key: 'l' });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
  });

  it('saves the YAML and exports the SVG', () => {
    const saved = vi.spyOn(download, 'downloadFile').mockImplementation(() => undefined);
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Save YAML' }));
    fireEvent.click(screen.getByRole('button', { name: 'Export SVG' }));
    expect(saved.mock.calls.map(([, name, type]) => [name, type])).toEqual([
      ['battle-for-moscow.hexmap.yaml', 'text/yaml'],
      ['battle-for-moscow-watercolor.svg', 'image/svg+xml'],
    ]);
    expect(saved.mock.calls[0][0]).toContain('id: battle-for-moscow');
  });

  it('opens a YAML file', async () => {
    render(<App />);
    const file = new File(
      ['hexmap: "1.0"\nlayout:\n  orientation: flat-down\n  all: "0101 - 0303 fill"\n'],
      'tiny.hexmap.yaml'
    );
    fireEvent.change(screen.getByLabelText('Open YAML'), { target: { files: [file] } });
    await waitFor(() => expect(editorView().state.doc.toString()).toContain('0101 - 0303'));
    expect(select('Map').value).toBe('');
    expect(select('Map').selectedOptions[0].text).toBe('tiny');
  });

  it('collapses the YAML pane', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Hide YAML' }));
    expect(document.querySelector('.yaml-pane')).toHaveClass('is-collapsed');
    fireEvent.click(screen.getByRole('button', { name: 'Show YAML' }));
    expect(document.querySelector('.yaml-pane')).not.toHaveClass('is-collapsed');
  });

  it('resizes the YAML pane from the keyboard', () => {
    render(<App />);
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
    render(<App />);
    const drop = (file: File) => {
      const event = new Event('drop', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'dataTransfer', { value: { files: [file] } });
      act(() => {
        document.dispatchEvent(event);
      });
      return event;
    };
    const yamlFile = new File(
      ['hexmap: "1.0"\nlayout:\n  orientation: flat-down\n  all: "0101 - 0202 fill"\n'],
      'drop.yaml'
    );
    expect(drop(yamlFile).defaultPrevented).toBe(true);
    await waitFor(() => expect(editorView().state.doc.toString()).toContain('0101 - 0202'));
    drop(new File(['png'], 'scan.png', { type: 'image/png' }));
    expect(stage().querySelector('.underlay-layer img')).toHaveAttribute(
      'alt',
      'Reference scan scan.png'
    );
  });

  describe('reference scan', () => {
    function loadScan() {
      const file = new File(['jpeg'], 'bfm-scan.jpg', { type: 'image/jpeg' });
      fireEvent.change(screen.getByLabelText('Load image'), { target: { files: [file] } });
    }

    it('loads under the map with compare controls, and clears', () => {
      render(<App />);
      expect(screen.queryByRole('slider', { name: 'Map opacity' })).toBeNull();
      loadScan();
      expect(stage().querySelector('.underlay-layer img')).toHaveAttribute('src', 'blob:scan');
      fireEvent.change(screen.getByRole('slider', { name: 'Map opacity' }), {
        target: { value: '30' },
      });
      expect(stage().querySelector<HTMLElement>('.map-layer')?.style.opacity).toBe('0.3');
      fireEvent.click(screen.getByRole('radio', { name: 'Swipe' }));
      expect(screen.getByRole('slider', { name: 'Swipe curtain' })).toBeInTheDocument();
      fireEvent.click(screen.getByRole('radio', { name: 'X-Ray' }));
      expect(stage().querySelector('[data-plugin="audit"]')).not.toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Clear underlay' }));
      expect(stage().querySelector('.underlay-layer')).toBeNull();
      expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:scan');
    });

    it('calibrates from two hexes', () => {
      render(<App />);
      loadScan();
      fireEvent.click(screen.getByRole('button', { name: 'Calibrate (2-point)' }));
      expect(statusBar()).toHaveTextContent(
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
      // Nudges and the sidecar become available once locked.
      fireEvent.click(screen.getByRole('button', { name: 'Nudge right' }));
      fireEvent.click(screen.getByRole('button', { name: 'Rotate clockwise' }));
      const saved = vi.spyOn(download, 'downloadFile').mockImplementation(() => undefined);
      fireEvent.click(screen.getByRole('button', { name: 'Save calibration' }));
      expect(saved.mock.calls[0][1]).toBe('bfm-scan.calibration.json');
      expect(JSON.parse(String(saved.mock.calls[0][0])).imageName).toBe('bfm-scan.jpg');
    });

    it('fits a newly loaded scan to the width of the map', () => {
      render(<App />);
      loadScan();
      const image = stage().querySelector('.underlay-layer img') as HTMLImageElement;
      vi.spyOn(image, 'naturalWidth', 'get').mockReturnValue(1000);
      vi.spyOn(image, 'naturalHeight', 'get').mockReturnValue(700);
      fireEvent.load(image);
      const width = bfmGraph.bounds.maxX - bfmGraph.bounds.minX;
      const [scale] = (image.style.transform.match(/matrix\(([^,]+)/) ?? []).slice(1).map(Number);
      expect(scale).toBeCloseTo(width / 1000, 9);
    });

    it('loads a calibration file, and reports a broken one', async () => {
      render(<App />);
      loadScan();
      fireEvent.click(screen.getByText('Fine-tune'));
      const sidecar = JSON.stringify({
        imageName: 'bfm-scan.jpg',
        scale: 0.5,
        offsetX: 10,
        offsetY: 20,
        rotationDeg: 0,
      });
      const upload = (text: string) =>
        fireEvent.change(screen.getByLabelText('Load calibration'), {
          target: { files: [new File([text], 'bfm-scan.calibration.json')] },
        });
      upload(sidecar);
      await waitFor(() =>
        expect(statusBar()).toHaveTextContent('Calibration for bfm-scan.jpg loaded')
      );
      const image = stage().querySelector('.underlay-layer img') as HTMLImageElement;
      expect(image.style.transform).toContain('matrix(0.5, 0, 0, 0.5, 10, 20)');
      expect(screen.getByRole('button', { name: 'Nudge left' })).toBeInTheDocument();
      upload('{');
      await waitFor(() =>
        expect(statusBar()).toHaveTextContent('Calibration file is not valid JSON')
      );
    });

    it('rejects a label that is not on the map', () => {
      render(<App />);
      loadScan();
      fireEvent.click(screen.getByRole('button', { name: 'Calibrate (2-point)' }));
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
  });
});
