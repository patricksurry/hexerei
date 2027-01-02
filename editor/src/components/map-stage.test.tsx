import { MapModel } from '@hexmap/canvas';
import { buildRenderGraph, renderSvg } from '@hexmap/renderer';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  featureHighlight,
  fitView,
  focusView,
  parseViewBox,
  type ScanFocus,
  type StageView,
} from '../lib/map-geometry';
import { MapStage, type MapStageProps } from './map-stage';

const MAP = `hexmap: "1.0"
metadata: { title: "Stage Test" }
layout:
  orientation: flat-down
  all: "0101 - 0501 - 0505 - 0105 fill"
terrain:
  hex:
    clear: {}
features:
  - at: "@all"
    terrain: clear
`;
const model = MapModel.load(MAP);
const graph = buildRenderGraph(model);
const svg = renderSvg(graph, 'classic');
const sheet = parseViewBox(svg) ?? { minX: 0, minY: 0, maxX: 1, maxY: 1 };
const STAGE = { width: 800, height: 600 };
const hex0303 = graph.hexes.find((h) => h.label === '0303');

const mapRoot = (stage: Element) => stage.querySelector('.map-svg')?.shadowRoot;

/** Where a world point appears on the freshly fitted stage. */
function onStage(p: { x: number; y: number }) {
  const view = fitView(sheet, STAGE);
  return {
    clientX: (p.x - sheet.minX) * view.scale + view.x,
    clientY: (p.y - sheet.minY) * view.scale + view.y,
  };
}

function setup(props: Partial<MapStageProps> = {}) {
  const handlers = {
    onHover: vi.fn(),
    onMapClick: vi.fn(),
    onScanClick: vi.fn(),
    onScaleChange: vi.fn(),
  };
  const all: MapStageProps = {
    svg,
    graph,
    highlight: { hexes: [], edges: [], vertices: [] },
    loudLabels: false,
    opacity: 0.6,
    calibrating: false,
    calibrationMarks: [],
    ...handlers,
    ...props,
  };
  const result = render(<MapStage {...all} />);
  const stage = screen.getByTestId('map-stage');
  const world = () => stage.querySelector<HTMLElement>('.map-layer .world')?.style.transform;
  return { ...result, ...handlers, stage, world, props: all };
}

function click(
  stage: HTMLElement,
  at: { clientX: number; clientY: number },
  keys: { metaKey?: boolean; shiftKey?: boolean; altKey?: boolean } = {}
) {
  fireEvent.pointerDown(stage, { ...at, button: 0 });
  fireEvent.pointerUp(stage, { ...at, ...keys });
}

/** Expects a world point to be the center of hex 0303. */
function expectCenter(point: { x: number; y: number }) {
  expect(point.x).toBeCloseTo(hex0303?.center.x ?? Number.NaN, 6);
  expect(point.y).toBeCloseTo(hex0303?.center.y ?? Number.NaN, 6);
}

describe('MapStage', () => {
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(STAGE.width);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(STAGE.height);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows the rendered map', () => {
    const { stage } = setup();
    expect(mapRoot(stage)?.querySelector('title')?.textContent).toBe('Stage Test');
  });

  it('fits the map to the stage', () => {
    const { world } = setup();
    const { scale, x, y } = fitView(sheet, STAGE);
    expect(world()).toBe(`translate(${x}px, ${y}px) scale(${scale})`);
  });

  it('reports the world point under the pointer', () => {
    const { stage, onHover } = setup();
    fireEvent.pointerMove(stage, onStage(hex0303?.center ?? { x: 0, y: 0 }));
    expectCenter(onHover.mock.lastCall?.[0]);
    fireEvent.pointerLeave(stage);
    expect(onHover).toHaveBeenLastCalledWith(undefined);
  });

  it('reports clicks with the edit their modifier keys ask for', () => {
    const { stage, onMapClick } = setup();
    const at = onStage(hex0303?.center ?? { x: 0, y: 0 });
    click(stage, at);
    click(stage, at, { metaKey: true });
    click(stage, at, { shiftKey: true });
    click(stage, at, { altKey: true });
    expect(onMapClick.mock.calls.map(([, mode]) => mode)).toEqual([
      undefined,
      'toggle',
      'extend',
      'remove',
    ]);
    expectCenter(onMapClick.mock.calls[0][0]);
  });

  it('pans on drag without clicking', () => {
    const { stage, world, onMapClick } = setup();
    const before = world();
    fireEvent.pointerDown(stage, { clientX: 100, clientY: 100, button: 0 });
    fireEvent.pointerMove(stage, { clientX: 150, clientY: 120, buttons: 1 });
    fireEvent.pointerUp(stage, { clientX: 150, clientY: 120 });
    expect(world()).not.toBe(before);
    expect(onMapClick).not.toHaveBeenCalled();
  });

  it('zooms with the wheel and fits again on request', () => {
    const { stage, world, onScaleChange } = setup();
    const fitted = world();
    fireEvent.wheel(stage, { deltaY: -200, clientX: 400, clientY: 300 });
    expect(world()).not.toBe(fitted);
    expect(onScaleChange).toHaveBeenLastCalledWith(expect.any(Number));
    fireEvent.click(screen.getByRole('button', { name: 'Fit map' }));
    expect(world()).toBe(fitted);
  });

  it('stays where it is when a style changes only the sheet around the map', () => {
    const { stage, rerender, props, onHover } = setup();
    fireEvent.wheel(stage, { deltaY: -400, clientX: 300, clientY: 200 });
    const spot = { clientX: 300, clientY: 200 };
    fireEvent.pointerMove(stage, spot);
    const before = onHover.mock.lastCall?.[0];
    const { minX, minY, maxX, maxY } = sheet;
    const untitled = `${minX + 5} ${minY + 40} ${maxX - minX - 10} ${maxY - minY - 60}`;
    rerender(<MapStage {...props} svg={svg.replace(/viewBox="[^"]+"/, `viewBox="${untitled}"`)} />);
    fireEvent.pointerMove(stage, spot);
    const after = onHover.mock.lastCall?.[0];
    expect(after.x).toBeCloseTo(before.x, 6);
    expect(after.y).toBeCloseTo(before.y, 6);
  });

  it('fits a map of another size', () => {
    const { world, rerender, props } = setup();
    const other = buildRenderGraph(MapModel.load(MAP.replaceAll('05', '09')));
    const otherSvg = renderSvg(other, 'classic');
    rerender(<MapStage {...props} graph={other} svg={otherSvg} />);
    const { scale } = fitView(parseViewBox(otherSvg) ?? sheet, STAGE);
    expect(world()).toContain(`scale(${scale})`);
  });

  it('highlights the selected feature with a dark casing under a bright core', () => {
    const highlight = featureHighlight(graph, model.features[0]);
    const { stage } = setup({ highlight });
    const paths = [...stage.querySelectorAll('.feature-highlight path')];
    expect(paths.map((path) => path.getAttribute('class'))).toEqual(['halo-casing', 'halo-core']);
    expect(paths[0].getAttribute('d')).toMatch(/^M/);
    expect(paths[1].getAttribute('d')).toBe(paths[0].getAttribute('d'));
  });

  it('shows its toolbar beside the zoom buttons, where presses are not clicks on the map', () => {
    const { stage, onMapClick } = setup({ toolbar: <button type="button">Tool</button> });
    const tool = screen.getByRole('button', { name: 'Tool' });
    expect(tool.parentElement).toContainElement(screen.getByRole('button', { name: 'Fit map' }));
    fireEvent.pointerDown(tool, { button: 0 });
    fireEvent.pointerUp(tool);
    expect(onMapClick).not.toHaveBeenCalled();
    expect(stage).toContainElement(tool);
  });

  it('marks selected vertices', () => {
    const highlight = { hexes: [], edges: [], vertices: [{ x: 1, y: 2 }] };
    const { stage } = setup({ highlight });
    expect(stage.querySelectorAll('.feature-highlight circle')).toHaveLength(2);
    expect(stage.querySelector('.feature-highlight path')).toBeNull();
  });

  it('draws the map in a shadow root, so its CSS stays within it', () => {
    const { stage } = setup({
      svg: renderSvg(graph, 'classic', { css: '.toolbar { color: red }' }),
    });
    expect(mapRoot(stage)?.querySelector('style')?.textContent).toContain('.toolbar');
    expect(document.querySelector('style')).toBeNull();
    expect(document.querySelector('.map-svg')?.childElementCount).toBe(0);
  });

  it('shows loud hex labels over the map, outside the rendered SVG', () => {
    const { stage, rerender, props } = setup();
    expect(stage.querySelector('.loud-labels')).toBeNull();
    rerender(<MapStage {...props} loudLabels />);
    const labels = [...stage.querySelectorAll('.overlay .loud-labels text')];
    expect(labels).toHaveLength(graph.hexes.length);
    expect(labels.map((text) => text.textContent)).toContain('0303');
    expect(stage.querySelectorAll('.loud-labels rect')).toHaveLength(graph.hexes.length);
    expect(mapRoot(stage)?.querySelector('.loud-labels')).toBeNull();
  });

  describe('with a reference scan', () => {
    const underlay = {
      url: 'blob:scan',
      name: 'scan.jpg',
      transform: { scale: 2, rotationRad: 0, offsetX: 5, offsetY: 6 },
    };

    it('places the scan under the map with the calibrated transform', () => {
      const { stage } = setup({ underlay });
      const image = stage.querySelector<HTMLImageElement>('.underlay-layer img');
      expect(image?.getAttribute('src')).toBe('blob:scan');
      expect(image?.style.transform).toContain('matrix(2, 0, 0, 2, 5, 6)');
    });

    it('reports the size of the scan once it loads', () => {
      const onUnderlayLoad = vi.fn();
      const { stage } = setup({ underlay, onUnderlayLoad });
      const image = stage.querySelector('img') as HTMLImageElement;
      vi.spyOn(image, 'naturalWidth', 'get').mockReturnValue(3000);
      vi.spyOn(image, 'naturalHeight', 'get').mockReturnValue(2000);
      fireEvent.load(image);
      expect(onUnderlayLoad).toHaveBeenCalledWith({ width: 3000, height: 2000 });
    });

    it('blends the map over it, but not the selection and labels', () => {
      const { stage } = setup({ underlay, opacity: 0.4 });
      expect(stage.querySelector<HTMLElement>('.map-svg')?.style.opacity).toBe('0.4');
      expect(stage.querySelector('.overlay')?.closest('[style*="opacity"]')).toBeNull();
    });

    it('reports an image that cannot be shown', () => {
      const onUnderlayError = vi.fn();
      const { stage } = setup({ underlay, onUnderlayError });
      fireEvent.error(stage.querySelector('img') as HTMLImageElement);
      expect(onUnderlayError).toHaveBeenCalled();
    });

    describe('while calibrating', () => {
      const calibrating = { underlay, calibrating: true };

      it('sends clicks to the calibration', () => {
        const { stage, onScanClick, onMapClick } = setup(calibrating);
        const center = hex0303?.center ?? { x: 0, y: 0 };
        click(stage, onStage(center));
        expect(onMapClick).not.toHaveBeenCalled();
        const [world] = onScanClick.mock.calls[0];
        expect(world.x).toBeCloseTo(center.x, 6);
        expect(world.y).toBeCloseTo(center.y, 6);
      });

      it('shows the scan and the marks on it, and nothing of the map', () => {
        const { stage, rerender, props } = setup({
          ...calibrating,
          highlight: featureHighlight(graph, model.features[0]),
          loudLabels: true,
          opacity: 0.1,
          calibrationMarks: [{ x: 1, y: 2 }],
          toolbar: <button type="button">Tool</button>,
        });
        const svgHost = () => stage.querySelector('.map-svg');
        expect(svgHost()).not.toBeVisible();
        expect(stage.querySelector('.feature-highlight, .loud-labels')).toBeNull();
        expect(screen.queryByRole('button', { name: 'Tool' })).toBeNull();
        expect(stage.querySelector('.calibration-marks circle')).toBeVisible();
        rerender(<MapStage {...props} calibrating={false} />);
        expect(svgHost()).toBeVisible();
        expect(mapRoot(stage)?.querySelector('title')?.textContent).toBe('Stage Test');
      });

      it('looks at a corner of the scan until panned, then fits the map again', () => {
        const focus: ScanFocus = { corner: 'top-left', at: { x: 5, y: 6 }, width: 100 };
        const { stage, world, rerender, props } = setup({ ...calibrating, focus });
        const viewOf = (view: StageView) =>
          `translate(${view.x}px, ${view.y}px) scale(${view.scale})`;
        expect(world()).toBe(viewOf(focusView(sheet, STAGE, focus)));
        fireEvent.pointerDown(stage, { clientX: 100, clientY: 100, button: 0 });
        fireEvent.pointerMove(stage, { clientX: 150, clientY: 120, buttons: 1 });
        fireEvent.pointerUp(stage, { clientX: 150, clientY: 120 });
        const panned = world();
        rerender(<MapStage {...props} calibrationMarks={[{ x: 1, y: 2 }]} />);
        expect(world()).toBe(panned);
        const next: ScanFocus = { ...focus, corner: 'bottom-right' };
        rerender(<MapStage {...props} focus={next} />);
        expect(world()).toBe(viewOf(focusView(sheet, STAGE, next)));
        rerender(<MapStage {...props} focus={undefined} calibrating={false} />);
        expect(world()).toBe(viewOf(fitView(sheet, STAGE)));
      });
    });
  });
});
