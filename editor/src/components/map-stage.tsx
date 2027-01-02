import type { Point, RenderGraph, WorldRect } from '@hexmap/renderer';
import {
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { type SimilarityTransform, toCssMatrix } from '../lib/calibration';
import { editModeOf } from '../lib/keys';
import {
  type FeatureHighlight,
  fitView,
  focusView,
  panView,
  parseViewBox,
  type ScanFocus,
  type Size,
  type StageView,
  stageToWorld,
  zoomView,
} from '../lib/map-geometry';
import type { AtomEditMode } from '../lib/yaml-mutations';

export interface Underlay {
  url: string;
  name: string;
  /** From scan pixels to world units. */
  transform: SimilarityTransform;
}

export interface MapStageProps {
  svg: string;
  graph: RenderGraph;
  highlight: FeatureHighlight;
  /** Draws every hex's coordinates in bold pills over the map, for editing only. */
  loudLabels: boolean;
  underlay?: Underlay;
  /** Opacity of the map over the scan, 0..1. */
  opacity: number;
  /** While calibrating, only the scan is shown, and clicks pick points on it. */
  calibrating: boolean;
  /** The corner of the scan to look at, instead of the whole map. */
  focus?: ScanFocus;
  /** World positions of the calibration anchors chosen so far. */
  calibrationMarks: Point[];
  /** The world point under the pointer, or undefined when it leaves the stage. */
  onHover: (world: Point | undefined) => void;
  /** A click on the map, with the edit its modifier keys ask for, if any. */
  onMapClick: (world: Point, mode: AtomEditMode | undefined) => void;
  onScanClick: (world: Point) => void;
  onScaleChange: (scale: number) => void;
  /** The natural size of the scan, once it has loaded. */
  onUnderlayLoad?: (size: Size) => void;
  /** The scan is not an image that the browser can show. */
  onUnderlayError?: () => void;
  /** Controls to show beside the zoom buttons. */
  toolbar?: ReactNode;
}

const CLICK_TOLERANCE_PX = 4;
const WHEEL_ZOOM_RATE = 0.0015;
const EMPTY_SHEET: WorldRect = { minX: 0, minY: 0, maxX: 1, maxY: 1 };

function ringPath(ring: Point[]): string {
  return `M${ring.map(({ x, y }) => `${x} ${y}`).join('L')}Z`;
}

/** Loud label pills, as fractions of hexSize: text size and how far above the center. */
const LOUD_FONT = 0.3;
const LOUD_RISE = 0.5;
/** Average advance of a digit, in ems, of the bold monospace labels. */
const LOUD_ADVANCE = 0.62;

function highlightPath({ hexes, edges }: FeatureHighlight): string {
  return [...hexes.map(ringPath), ...edges.map(([a, b]) => `M${a.x} ${a.y}L${b.x} ${b.y}`)].join(
    ''
  );
}

/** The selection, drawn twice: a dark casing beneath a bright core, to stand out on any map. */
function SelectionHalo({ highlight, radius }: { highlight: FeatureHighlight; radius: number }) {
  const d = highlightPath(highlight);
  return (
    <g className="feature-highlight">
      {d && (
        <>
          <path className="halo-casing" d={d} />
          <path className="halo-core" d={d} />
        </>
      )}
      {highlight.vertices.map(({ x, y }) => (
        <g key={`${x},${y}`}>
          <circle className="halo-casing" cx={x} cy={y} r={radius} />
          <circle className="halo-core" cx={x} cy={y} r={radius} />
        </g>
      ))}
    </g>
  );
}

/** Every hex's coordinates on a high-contrast pill, drawn above the map while editing. */
function LoudLabels({ graph }: { graph: RenderGraph }) {
  const fontSize = graph.hexSize * LOUD_FONT;
  const height = fontSize * 1.3;
  return (
    <g className="loud-labels" fontSize={fontSize}>
      {graph.hexes.map(({ id, label, center }) => {
        const width = fontSize * (LOUD_ADVANCE * label.length + 0.6);
        const y = center.y - graph.hexSize * LOUD_RISE;
        return (
          <g key={id}>
            <rect
              x={center.x - width / 2}
              y={y - height / 2}
              width={width}
              height={height}
              rx={height / 2}
            />
            <text x={center.x} y={y} dominantBaseline="central" textAnchor="middle">
              {label}
            </text>
          </g>
        );
      })}
    </g>
  );
}

/** Pans and zooms the stage with the pointer and wheel, and keeps the view in state. */
function useStageView(stage: RefObject<HTMLDivElement | null>, sheet: WorldRect) {
  const [view, setView] = useState<StageView>({ scale: 1, x: 0, y: 0 });
  const latestSheet = useRef(sheet);
  latestSheet.current = sheet;
  /** Shows the whole map, or a corner of its scan. */
  const show = useCallback(
    (focus?: ScanFocus) => {
      const element = stage.current;
      if (!element) return;
      const size = { width: element.clientWidth, height: element.clientHeight };
      const on = latestSheet.current;
      setView(focus ? focusView(on, size, focus) : fitView(on, size));
    },
    [stage]
  );

  useEffect(() => {
    const element = stage.current;
    if (!element) return;
    // React's wheel listener is passive, and could not keep the page from scrolling.
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      const anchor = { x: event.clientX - rect.left, y: event.clientY - rect.top };
      setView((current) => zoomView(current, anchor, Math.exp(-event.deltaY * WHEEL_ZOOM_RATE)));
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, [stage]);

  return { view, setView, show };
}

/** The live map, with an optional reference scan beneath it and the selection above it. */
export function MapStage(props: MapStageProps) {
  const { svg, graph, highlight, underlay, opacity, calibrating, focus } = props;
  const stage = useRef<HTMLDivElement>(null);
  const svgHost = useRef<HTMLDivElement>(null);
  const press = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const [sheetKey, setSheetKey] = useState('');
  const [sheet, setSheet] = useState<WorldRect>(EMPTY_SHEET);
  const { view, setView, show } = useStageView(stage, sheet);
  const { onScaleChange } = props;

  const nextSheet = parseViewBox(svg) ?? EMPTY_SHEET;
  const nextKey = JSON.stringify(nextSheet);
  if (nextKey !== sheetKey) {
    setSheetKey(nextKey);
    setSheet(nextSheet);
    // A style can change the sheet around the map; the map itself stays put.
    const [dx, dy] = [nextSheet.minX - sheet.minX, nextSheet.minY - sheet.minY];
    setView((current) => panView(current, dx * current.scale, dy * current.scale));
  }
  // A map of another size, or another corner of the scan, is shown afresh.
  const viewKey = JSON.stringify([graph.bounds, focus]);
  const shown = useRef('');
  useEffect(() => {
    if (shown.current === viewKey) return;
    shown.current = viewKey;
    show(focus);
  }, [viewKey, focus, show]);
  useEffect(() => onScaleChange(view.scale), [view.scale, onScaleChange]);

  useEffect(() => {
    const host = svgHost.current;
    if (!host) return;
    // In a shadow root, the map's stylesheet and the editor's do not reach each other.
    const root = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
    // renderSvg escapes all text and attributes that come from the map.
    root.innerHTML = svg;
  }, [svg]);

  const worldAt = (event: PointerEvent): Point => {
    const rect = (stage.current as HTMLDivElement).getBoundingClientRect();
    return stageToWorld(view, sheet, { x: event.clientX - rect.left, y: event.clientY - rect.top });
  };

  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0) return;
    press.current = { x: event.clientX, y: event.clientY, moved: false };
  };

  const onPointerMove = (event: PointerEvent) => {
    const pressed = press.current;
    if (pressed && event.buttons & 1) {
      const dx = event.clientX - pressed.x;
      const dy = event.clientY - pressed.y;
      if (pressed.moved || Math.hypot(dx, dy) > CLICK_TOLERANCE_PX) {
        pressed.moved = true;
        setView((current) => panView(current, dx, dy));
        press.current = { x: event.clientX, y: event.clientY, moved: true };
      }
      return;
    }
    props.onHover(worldAt(event));
  };

  const onPointerUp = (event: PointerEvent) => {
    const pressed = press.current;
    press.current = null;
    if (!pressed || pressed.moved) return;
    const world = worldAt(event);
    if (calibrating) props.onScanClick(world);
    else props.onMapClick(world, editModeOf(event));
  };

  const width = sheet.maxX - sheet.minX;
  const height = sheet.maxY - sheet.minY;
  const worldStyle = {
    transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
    width,
    height,
  };
  const mapStyle: CSSProperties = {
    opacity: underlay && opacity,
    visibility: calibrating ? 'hidden' : undefined,
  };
  const markRadius = graph.hexSize * 0.25;

  return (
    <div
      className={`map-stage${calibrating ? ' is-calibrating' : ''}`}
      data-testid="map-stage"
      ref={stage}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerLeave={() => props.onHover(undefined)}
    >
      {underlay && (
        <div className="layer underlay-layer">
          <div className="world" style={worldStyle}>
            <img
              src={underlay.url}
              alt={`Reference scan ${underlay.name}`}
              draggable={false}
              onLoad={(event) => {
                const { naturalWidth, naturalHeight } = event.currentTarget;
                props.onUnderlayLoad?.({ width: naturalWidth, height: naturalHeight });
              }}
              onError={() => props.onUnderlayError?.()}
              style={{
                transform: `translate(${-sheet.minX}px, ${-sheet.minY}px) ${toCssMatrix(underlay.transform)}`,
              }}
            />
          </div>
        </div>
      )}
      <div className="layer map-layer">
        <div className="world" style={worldStyle}>
          <div className="map-svg" ref={svgHost} style={mapStyle} />
          <svg
            className="overlay"
            viewBox={`${sheet.minX} ${sheet.minY} ${width} ${height}`}
            width={width}
            height={height}
            aria-hidden="true"
          >
            {props.loudLabels && !calibrating && <LoudLabels graph={graph} />}
            {!calibrating && <SelectionHalo highlight={highlight} radius={graph.hexSize * 0.16} />}
            <g className="calibration-marks">
              {props.calibrationMarks.map(({ x, y }) => (
                <circle key={`${x},${y}`} cx={x} cy={y} r={markRadius} />
              ))}
            </g>
          </svg>
        </div>
      </div>
      {/* Presses here are not clicks on the map. */}
      <div className="stage-controls" onPointerDown={(event) => event.stopPropagation()}>
        {!calibrating && props.toolbar}
        <button
          type="button"
          aria-label="Zoom in"
          onClick={() => setView((v) => zoomView(v, centerOf(stage.current), 1.25))}
        >
          +
        </button>
        <button
          type="button"
          aria-label="Zoom out"
          onClick={() => setView((v) => zoomView(v, centerOf(stage.current), 0.8))}
        >
          −
        </button>
        <button type="button" aria-label="Fit map" onClick={() => show()}>
          Fit
        </button>
      </div>
    </div>
  );
}

function centerOf(element: HTMLElement | null): Point {
  return { x: (element?.clientWidth ?? 0) / 2, y: (element?.clientHeight ?? 0) / 2 };
}
