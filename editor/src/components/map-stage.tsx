import type { Point, RenderGraph, WorldRect } from '@hexmap/renderer';
import {
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { type SimilarityTransform, toCssMatrix } from '../lib/calibration';
import { horizontalStep } from '../lib/keys';
import {
  type FeatureHighlight,
  fitView,
  hexAtPoint,
  panView,
  parseViewBox,
  type Size,
  type StageView,
  stageToWorld,
  zoomView,
} from '../lib/map-geometry';

/** How the rendered map is compared with a reference scan beneath it. */
export type CompareMode = 'opacity' | 'swipe' | 'xray';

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
  underlay?: Underlay;
  compare: CompareMode;
  /** Opacity of the map over the scan in 'opacity' mode, 0..1. */
  opacity: number;
  /** While calibrating, clicks pick points on the scan instead of hexes. */
  calibrating: boolean;
  /** World positions of the calibration anchors chosen so far. */
  calibrationMarks: Point[];
  onHover: (label: string | undefined) => void;
  onHexClick: (hexId: string) => void;
  onScanClick: (world: Point, hexLabel: string | undefined) => void;
  onScaleChange: (scale: number) => void;
  /** The natural size of the scan, once it has loaded. */
  onUnderlayLoad?: (size: Size) => void;
}

const CLICK_TOLERANCE_PX = 4;
const WHEEL_ZOOM_RATE = 0.0015;
const SWIPE_STEP = 0.05;
const EMPTY_SHEET: WorldRect = { minX: 0, minY: 0, maxX: 1, maxY: 1 };

function ringPath(ring: Point[]): string {
  return `M${ring.map(({ x, y }) => `${x} ${y}`).join('L')}Z`;
}

function highlightPath({ hexes, edges }: FeatureHighlight): string {
  return [...hexes.map(ringPath), ...edges.map(([a, b]) => `M${a.x} ${a.y}L${b.x} ${b.y}`)].join(
    ''
  );
}

/** Pans and zooms the stage with the pointer and wheel, and keeps the view in state. */
function useStageView(stage: RefObject<HTMLDivElement | null>, sheet: WorldRect) {
  const [view, setView] = useState<StageView>({ scale: 1, x: 0, y: 0 });
  const fit = useCallback(() => {
    const element = stage.current;
    if (!element) return;
    setView(fitView(sheet, { width: element.clientWidth, height: element.clientHeight }));
  }, [stage, sheet]);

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

  return { view, setView, fit };
}

/** The live map, with an optional reference scan beneath it and the selection above it. */
export function MapStage(props: MapStageProps) {
  const { svg, graph, highlight, underlay, compare, opacity, calibrating } = props;
  const stage = useRef<HTMLDivElement>(null);
  const svgHost = useRef<HTMLDivElement>(null);
  const press = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const [swipe, setSwipe] = useState(0.5);
  const [sheetKey, setSheetKey] = useState('');
  const [sheet, setSheet] = useState<WorldRect>(EMPTY_SHEET);
  const { view, setView, fit } = useStageView(stage, sheet);
  const { onScaleChange } = props;

  // A new sheet size means a new map: take the new size and fit it.
  const nextSheet = parseViewBox(svg) ?? EMPTY_SHEET;
  const nextKey = JSON.stringify(nextSheet);
  if (nextKey !== sheetKey) {
    setSheetKey(nextKey);
    setSheet(nextSheet);
  }
  useEffect(fit, [fit]);
  useEffect(() => onScaleChange(view.scale), [view.scale, onScaleChange]);

  useEffect(() => {
    // renderSvg escapes all text and attributes that come from the map.
    if (svgHost.current) svgHost.current.innerHTML = svg;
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
    props.onHover(hexAtPoint(graph, worldAt(event))?.label);
  };

  const onPointerUp = (event: PointerEvent) => {
    const pressed = press.current;
    press.current = null;
    if (!pressed || pressed.moved) return;
    const world = worldAt(event);
    const hex = hexAtPoint(graph, world);
    if (calibrating) props.onScanClick(world, hex?.label);
    else if (hex) props.onHexClick(hex.id);
  };

  const onSwipeKey = (event: KeyboardEvent) => {
    const step = horizontalStep(event.key) * SWIPE_STEP;
    if (step === 0) return;
    event.preventDefault();
    setSwipe((current) => Math.min(1, Math.max(0, Math.round((current + step) * 100) / 100)));
  };

  const onSwipeDrag = (event: PointerEvent) => {
    event.stopPropagation();
    if (!(event.buttons & 1 && stage.current)) return;
    const rect = stage.current.getBoundingClientRect();
    setSwipe(Math.min(1, Math.max(0, (event.clientX - rect.left) / stage.current.clientWidth)));
  };

  const width = sheet.maxX - sheet.minX;
  const height = sheet.maxY - sheet.minY;
  const worldStyle = {
    transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
    width,
    height,
  };
  const isSwipe = underlay !== undefined && compare === 'swipe';
  const mapLayerStyle = underlay
    ? {
        opacity: compare === 'opacity' ? opacity : 1,
        clipPath: isSwipe ? `inset(0px 0px 0px ${Math.round(swipe * 100)}%)` : undefined,
      }
    : undefined;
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
              style={{
                transform: `translate(${-sheet.minX}px, ${-sheet.minY}px) ${toCssMatrix(underlay.transform)}`,
              }}
            />
          </div>
        </div>
      )}
      <div className="layer map-layer" style={mapLayerStyle}>
        <div className="world" style={worldStyle}>
          <div className="map-svg" ref={svgHost} />
          <svg
            className="overlay"
            viewBox={`${sheet.minX} ${sheet.minY} ${width} ${height}`}
            width={width}
            height={height}
            aria-hidden="true"
          >
            <g className="feature-highlight">
              {(highlight.hexes.length > 0 || highlight.edges.length > 0) && (
                <path d={highlightPath(highlight)} />
              )}
            </g>
            <g className="calibration-marks">
              {props.calibrationMarks.map(({ x, y }) => (
                <circle key={`${x},${y}`} cx={x} cy={y} r={markRadius} />
              ))}
            </g>
          </svg>
        </div>
      </div>
      {isSwipe && (
        <div
          className="swipe-handle"
          role="slider"
          tabIndex={0}
          aria-label="Swipe curtain"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(swipe * 100)}
          style={{ left: `${swipe * 100}%` }}
          onKeyDown={onSwipeKey}
          onPointerDown={(event) => event.stopPropagation()}
          onPointerMove={onSwipeDrag}
        />
      )}
      <div className="stage-controls">
        <button
          type="button"
          aria-label="Zoom in"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={() => setView((v) => zoomView(v, centerOf(stage.current), 1.25))}
        >
          +
        </button>
        <button
          type="button"
          aria-label="Zoom out"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={() => setView((v) => zoomView(v, centerOf(stage.current), 0.8))}
        >
          −
        </button>
        <button
          type="button"
          aria-label="Fit map"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={fit}
        >
          Fit
        </button>
      </div>
    </div>
  );
}

function centerOf(element: HTMLElement | null): Point {
  return { x: (element?.clientWidth ?? 0) / 2, y: (element?.clientHeight ?? 0) / 2 };
}
