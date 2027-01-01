import { MapModel } from '@hexmap/canvas';
import { buildRenderGraph, renderSvg } from '@hexmap/renderer';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { featureHighlight, fitView, parseViewBox } from '../lib/map-geometry';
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
    compare: 'opacity',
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
    expect(stage.querySelector('.map-svg title')?.textContent).toBe('Stage Test');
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

  it('highlights the selected feature with a dark casing under a bright core', () => {
    const highlight = featureHighlight(graph, model.features[0]);
    const { stage } = setup({ highlight });
    const paths = [...stage.querySelectorAll('.feature-highlight path')];
    expect(paths.map((path) => path.getAttribute('class'))).toEqual(['halo-casing', 'halo-core']);
    expect(paths[0].getAttribute('d')).toMatch(/^M/);
    expect(paths[1].getAttribute('d')).toBe(paths[0].getAttribute('d'));
  });

  it('marks selected vertices', () => {
    const highlight = { hexes: [], edges: [], vertices: [{ x: 1, y: 2 }] };
    const { stage } = setup({ highlight });
    expect(stage.querySelectorAll('.feature-highlight circle')).toHaveLength(2);
    expect(stage.querySelector('.feature-highlight path')).toBeNull();
  });

  it('shows loud hex labels over the map, outside the rendered SVG', () => {
    const { stage, rerender, props } = setup();
    expect(stage.querySelector('.loud-labels')).toBeNull();
    rerender(<MapStage {...props} loudLabels />);
    const labels = [...stage.querySelectorAll('.overlay .loud-labels text')];
    expect(labels).toHaveLength(graph.hexes.length);
    expect(labels.map((text) => text.textContent)).toContain('0303');
    expect(stage.querySelectorAll('.loud-labels rect')).toHaveLength(graph.hexes.length);
    expect(stage.querySelector('.map-svg .loud-labels')).toBeNull();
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

    it('blends the map over it in opacity mode', () => {
      const { stage } = setup({ underlay, compare: 'opacity', opacity: 0.4 });
      expect(stage.querySelector<HTMLElement>('.map-layer')?.style.opacity).toBe('0.4');
    });

    it('cuts the map away left of a draggable curtain in swipe mode', () => {
      const { stage } = setup({ underlay, compare: 'swipe' });
      const layer = stage.querySelector<HTMLElement>('.map-layer');
      expect(layer?.style.clipPath).toBe('inset(0px 0px 0px 50%)');
      const handle = screen.getByRole('slider', { name: 'Swipe curtain' });
      fireEvent.keyDown(handle, { key: 'ArrowRight' });
      expect(layer?.style.clipPath).toBe('inset(0px 0px 0px 55%)');
    });

    it('keeps hold of the curtain when a drag outruns its narrow handle', () => {
      setup({ underlay, compare: 'swipe' });
      const handle = screen.getByRole('slider', { name: 'Swipe curtain' });
      const capture = vi.fn();
      handle.setPointerCapture = capture;
      fireEvent.pointerDown(handle, { button: 0, pointerId: 7 });
      expect(capture).toHaveBeenCalledWith(7);
    });

    it('shows the map at full strength in X-ray mode', () => {
      const { stage } = setup({ underlay, compare: 'xray', opacity: 0.2 });
      expect(stage.querySelector<HTMLElement>('.map-layer')?.style.opacity).toBe('1');
    });

    it('sends clicks to the calibration while calibrating', () => {
      const { stage, onScanClick, onMapClick } = setup({ underlay, calibrating: true });
      const center = hex0303?.center ?? { x: 0, y: 0 };
      click(stage, onStage(center));
      expect(onMapClick).not.toHaveBeenCalled();
      const [world, label] = onScanClick.mock.calls[0];
      expect(world.x).toBeCloseTo(center.x, 6);
      expect(world.y).toBeCloseTo(center.y, 6);
      expect(label).toBe('0303');
    });
  });
});
