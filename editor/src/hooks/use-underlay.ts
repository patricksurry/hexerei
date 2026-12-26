import type { Point, RenderGraph, WorldRect } from '@hexmap/renderer';
import { useCallback, useState } from 'react';
import type { Underlay } from '../components/map-stage';
import {
  applyNudge,
  type CalibrationNudge,
  imageToWorld,
  parseCalibration,
  serializeCalibration,
  worldToImage,
} from '../lib/calibration';
import {
  type CalibrationFlow,
  cancelCalibration,
  clickScan,
  confirmLabel,
  startCalibration,
} from '../lib/calibration-flow';
import type { Size } from '../lib/map-geometry';
import { downloadFile } from '../utils/download';

interface UnderlayState extends Underlay {
  /** False until two hexes lock the transform, or a calibration file is loaded. */
  calibrated: boolean;
}

const NO_BOUNDS: WorldRect = { minX: 0, minY: 0, maxX: 0, maxY: 0 };

function baseName(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, '');
}

/** A reference scan under the map and its two-point calibration; never part of the YAML. */
export function useUnderlay(graph: RenderGraph | null, report: (message: string) => void) {
  const [underlay, setUnderlay] = useState<UnderlayState | undefined>();
  const [flow, setFlow] = useState<CalibrationFlow>(cancelCalibration());
  const bounds = graph?.bounds ?? NO_BOUNDS;

  const load = (file: File) => {
    if (underlay) URL.revokeObjectURL(underlay.url);
    setUnderlay({
      url: URL.createObjectURL(file),
      name: file.name,
      // Until it loads, the scan sits at the top left of the map at its own size.
      transform: { scale: 1, rotationRad: 0, offsetX: bounds.minX, offsetY: bounds.minY },
      calibrated: false,
    });
    setFlow(cancelCalibration());
    report(`Loaded ${file.name}; calibrate it to lock the grid`);
  };

  const onImageLoad = useCallback(
    ({ width }: Size) => {
      setUnderlay((current) =>
        current && !current.calibrated && width > 0
          ? {
              ...current,
              transform: { ...current.transform, scale: (bounds.maxX - bounds.minX) / width },
            }
          : current
      );
    },
    [bounds]
  );

  const clear = () => {
    if (underlay) URL.revokeObjectURL(underlay.url);
    setUnderlay(undefined);
    setFlow(cancelCalibration());
  };

  const toggleCalibration = () =>
    setFlow((current) => (current.step === 'off' ? startCalibration() : cancelCalibration()));

  const scanClick = (world: Point, hexLabel: string | undefined) => {
    if (!underlay) return;
    setFlow((current) =>
      clickScan(current, worldToImage(underlay.transform, world), hexLabel ?? '')
    );
  };

  const confirm = (label: string) => {
    const centerOf = (text: string) => graph?.hexes.find((hex) => hex.label === text)?.center;
    const result = confirmLabel(flow, label, centerOf);
    setFlow(result.flow);
    const { transform } = result;
    if (transform) {
      setUnderlay((current) => current && { ...current, transform, calibrated: true });
      report('Scan calibrated');
    }
  };

  const nudge = (change: CalibrationNudge) => {
    const pivot = { x: (bounds.minX + bounds.maxX) / 2, y: (bounds.minY + bounds.maxY) / 2 };
    setUnderlay(
      (current) =>
        current && { ...current, transform: applyNudge(current.transform, change, pivot) }
    );
  };

  const saveCalibration = () => {
    if (!underlay) return;
    const json = serializeCalibration(underlay.transform, underlay.name);
    downloadFile(json, `${baseName(underlay.name)}.calibration.json`, 'application/json');
  };

  const loadCalibration = async (file: File) => {
    try {
      const { transform, imageName } = parseCalibration(await file.text());
      setUnderlay((current) => current && { ...current, transform, calibrated: true });
      report(`Calibration for ${imageName} loaded`);
    } catch (error) {
      report(error instanceof Error ? error.message : String(error));
    }
  };

  const marks: Point[] = [];
  if (underlay && flow.step !== 'off') {
    if (flow.first) marks.push(flow.first.world);
    if (flow.step === 'label') marks.push(imageToWorld(underlay.transform, flow.image));
  }

  return {
    underlay,
    flow,
    marks,
    load,
    onImageLoad,
    clear,
    toggleCalibration,
    scanClick,
    confirm,
    cancel: () => setFlow(cancelCalibration()),
    nudge,
    saveCalibration,
    loadCalibration,
  };
}
