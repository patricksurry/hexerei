import type { Point, RenderGraph, WorldRect } from '@hexmap/renderer';
import { useCallback, useMemo, useState } from 'react';
import {
  applyNudge,
  type CalibrationNudge,
  imageToWorld,
  type SimilarityTransform,
  transformFrom,
  worldToImage,
} from '../lib/calibration';
import {
  type CalibrationFlow,
  cancelCalibration,
  clickScan,
  confirmLabel,
  startCalibration,
} from '../lib/calibration-flow';
import type { UnderlayHint } from '../lib/map-extension';
import { hexNearest, type ScanFocus, type Size } from '../lib/map-geometry';
import type { ScanState } from '../lib/session';
import { useObjectUrl } from './use-object-url';

/** How much of the scan's width to show while looking for a hex near its corner. */
const FOCUS_SHARE = 1 / 3;
const NO_BOUNDS: WorldRect = { minX: 0, minY: 0, maxX: 0, maxY: 0 };

export interface UnderlayInput {
  graph: RenderGraph | null;
  /** The image kept in this browser, if any. */
  scan: ScanState | undefined;
  setScan: (scan: ScanState | undefined) => void;
  /** What the map's YAML says of its scan. */
  hint: UnderlayHint | undefined;
  /** Writes that to the YAML, or says why not and gives false. */
  setHint: (hint: UnderlayHint | undefined) => boolean;
  /** False while the YAML is broken. */
  editable: boolean;
  report: (message: string) => void;
}

function fileNameOf(path: string): string {
  return path.split(/[\\/]/).at(-1) ?? path;
}

function cornerOf({ minX, minY, maxX, maxY }: WorldRect, corner: ScanFocus['corner']): Point {
  return corner === 'top-left' ? { x: minX, y: minY } : { x: maxX, y: maxY };
}

/** Until it is calibrated, a scan sits at the top left of the map, as wide as the map. */
function unlockedTransform({ minX, minY, maxX }: WorldRect, size?: Size): SimilarityTransform {
  const scale = size ? (maxX - minX) / size.width : 1;
  return { scale, rotationRad: 0, offsetX: minX, offsetY: minY };
}

/** The spots chosen so far, in world units. */
function marksOf(flow: CalibrationFlow, transform: SimilarityTransform): Point[] {
  if (flow.step === 'off') return [];
  const spots = [flow.first?.image, flow.step === 'label' ? flow.image : undefined];
  return spots.flatMap((spot) => (spot ? [imageToWorld(transform, spot)] : []));
}

/** The reference scan under the map, lined up by the two anchors in the YAML. */
export function useUnderlay(input: UnderlayInput) {
  const { graph, hint, setHint, setScan, editable, report } = input;
  const expected = hint?.image === undefined ? undefined : fileNameOf(hint.image);
  // Anchors belong to one scan, so another one is as good as none.
  const isExpected = expected === undefined || expected === input.scan?.name;
  const scan = isExpected ? input.scan : undefined;
  const url = useObjectUrl(scan?.image);
  const [imageSize, setImageSize] = useState<Size>();
  /** The image that the browser turned out not to show. */
  const [unshowable, setUnshowable] = useState<Blob>();
  const [started, setFlow] = useState<CalibrationFlow>(cancelCalibration());
  // Undoing the loading of a scan takes it away in the middle of calibrating it.
  const flow = scan ? started : cancelCalibration();
  const bounds = graph?.bounds ?? NO_BOUNDS;

  const centerOf = useCallback(
    (label: string) => graph?.hexes.find((hex) => hex.label === label)?.center,
    [graph]
  );
  const locked = useMemo(() => transformFrom(hint?.anchors ?? [], centerOf), [hint, centerOf]);
  const transform = useMemo(
    () => locked ?? unlockedTransform(bounds, imageSize),
    [locked, imageSize, bounds]
  );
  const corner = flow.step !== 'off' && flow.first ? 'bottom-right' : 'top-left';
  const isCalibrating = flow.step !== 'off';
  const focus = useMemo((): ScanFocus | undefined => {
    if (!(isCalibrating && imageSize)) return undefined;
    const at = cornerOf(
      { minX: 0, minY: 0, maxX: imageSize.width, maxY: imageSize.height },
      corner
    );
    const width = imageSize.width * transform.scale * FOCUS_SHARE;
    return { corner, at: imageToWorld(transform, at), width };
  }, [isCalibrating, imageSize, transform, corner]);

  const load = (file: File) => {
    if (!editable) {
      report('Fix the YAML before changing the scan');
      return;
    }
    const isSame = expected === file.name;
    if (!(isSame || setHint({ image: file.name, anchors: [] }))) return;
    setScan({ image: file, name: file.name });
    setImageSize(undefined);
    const isLocked = isSame && locked !== undefined;
    setFlow(isLocked || !graph ? cancelCalibration() : startCalibration());
    report(isLocked ? `Loaded ${file.name}` : `Loaded ${file.name}; calibrate it to lock the grid`);
  };

  const clear = () => {
    if (!setHint(undefined)) return;
    setScan(undefined);
    setFlow(cancelCalibration());
  };

  const onImageError = () => {
    setFlow(cancelCalibration());
    if (!scan) return;
    setUnshowable(scan.image);
    report(`This browser cannot show ${scan.name}`);
  };

  const calibrate = () => {
    if (scan && scan.image === unshowable) onImageError();
    else setFlow(startCalibration());
  };

  /** Suggests the hex at the corner in view; until the scan is lined up, the click says nothing. */
  const scanClick = (world: Point) => {
    const suggestion = (graph && hexNearest(graph, cornerOf(bounds, corner))?.label) ?? '';
    setFlow((current) => clickScan(current, worldToImage(transform, world), suggestion));
  };

  const confirm = (label: string) => {
    const result = confirmLabel(flow, label, centerOf);
    setFlow(result.flow);
    if (!(result.anchors && scan)) return;
    const image = hint?.image ?? scan.name;
    if (setHint({ image, anchors: result.anchors })) report('Scan calibrated');
  };

  /** Moves the scan under the map, by moving the spots on it that the anchors mark. */
  const nudge = (change: CalibrationNudge) => {
    if (!(hint && locked)) return;
    const pivot = { x: (bounds.minX + bounds.maxX) / 2, y: (bounds.minY + bounds.maxY) / 2 };
    const nudged = applyNudge(locked, change, pivot);
    const anchors = hint.anchors.map(({ label, image }) => ({
      label,
      image: worldToImage(nudged, imageToWorld(locked, image)),
    }));
    setHint({ ...hint, anchors });
  };

  return {
    /** The scan as the stage draws it, once its image has a URL. */
    underlay: scan && url ? { name: scan.name, url, transform } : undefined,
    hasScan: scan !== undefined,
    calibrated: locked !== undefined,
    /** The file name of the map's scan, when this browser does not have it. */
    missing: scan ? undefined : expected,
    flow,
    focus,
    marks: marksOf(flow, transform),
    load,
    onImageLoad: setImageSize,
    clear,
    onImageError,
    calibrate,
    scanClick,
    confirm,
    cancel: () => setFlow(cancelCalibration()),
    nudge,
  };
}
