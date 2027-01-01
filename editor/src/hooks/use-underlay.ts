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
import type { Size } from '../lib/map-geometry';
import type { ScanState } from '../lib/session';
import { useObjectUrl } from './use-object-url';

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

/** The reference scan under the map, lined up by the two anchors in the YAML. */
export function useUnderlay(input: UnderlayInput) {
  const { graph, hint, setHint, setScan, editable, report } = input;
  const expected = hint?.image === undefined ? undefined : fileNameOf(hint.image);
  // Anchors belong to one scan, so another one is as good as none.
  const isExpected = expected === undefined || expected === input.scan?.name;
  const scan = isExpected ? input.scan : undefined;
  const url = useObjectUrl(scan?.image);
  const [imageWidth, setImageWidth] = useState(0);
  const [flow, setFlow] = useState<CalibrationFlow>(cancelCalibration());
  const bounds = graph?.bounds ?? NO_BOUNDS;

  const centerOf = useCallback(
    (label: string) => graph?.hexes.find((hex) => hex.label === label)?.center,
    [graph]
  );
  const locked = useMemo(() => transformFrom(hint?.anchors ?? [], centerOf), [hint, centerOf]);
  // Until it is calibrated, the scan sits at the top left of the map, as wide as the map.
  const transform: SimilarityTransform = locked ?? {
    scale: imageWidth > 0 ? (bounds.maxX - bounds.minX) / imageWidth : 1,
    rotationRad: 0,
    offsetX: bounds.minX,
    offsetY: bounds.minY,
  };

  const load = (file: File) => {
    if (!editable) {
      report('Fix the YAML before changing the scan');
      return;
    }
    const isSame = expected === file.name;
    if (!(isSame || setHint({ image: file.name, anchors: [] }))) return;
    setScan({ image: file, name: file.name });
    setImageWidth(0);
    setFlow(cancelCalibration());
    report(
      isSame && locked
        ? `Loaded ${file.name}`
        : `Loaded ${file.name}; calibrate it to lock the grid`
    );
  };

  const clear = () => {
    if (!setHint(undefined)) return;
    setScan(undefined);
    setFlow(cancelCalibration());
  };

  const toggleCalibration = () =>
    setFlow((current) => (current.step === 'off' ? startCalibration() : cancelCalibration()));

  const scanClick = (world: Point, hexLabel: string | undefined) =>
    setFlow((current) => clickScan(current, worldToImage(transform, world), hexLabel ?? ''));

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

  const marks: Point[] = [];
  if (scan && flow.step !== 'off') {
    if (flow.first) marks.push(flow.first.world);
    if (flow.step === 'label') marks.push(imageToWorld(transform, flow.image));
  }

  return {
    /** The scan as the stage draws it, once its image has a URL. */
    underlay: scan && url ? { name: scan.name, url, transform } : undefined,
    hasScan: scan !== undefined,
    calibrated: locked !== undefined,
    /** The file name of the map's scan, when this browser does not have it. */
    missing: scan ? undefined : expected,
    flow,
    marks,
    load,
    onImageLoad: useCallback(({ width }: Size) => setImageWidth(width), []),
    clear,
    toggleCalibration,
    scanClick,
    confirm,
    cancel: () => setFlow(cancelCalibration()),
    nudge,
  };
}
