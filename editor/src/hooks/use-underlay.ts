import type { Point, RenderGraph, WorldRect } from '@hexmap/renderer';
import { useCallback, useState } from 'react';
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
import type { ScanState } from '../lib/session';
import { downloadFile } from '../utils/download';
import { useObjectUrl } from './use-object-url';

type SetScan = (next: (scan: ScanState | undefined) => ScanState | undefined) => void;

const NO_BOUNDS: WorldRect = { minX: 0, minY: 0, maxX: 0, maxY: 0 };

function baseName(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, '');
}

/** A reference scan under the map and its two-point calibration; never part of the YAML. */
export function useUnderlay(
  graph: RenderGraph | null,
  scan: ScanState | undefined,
  setScan: SetScan,
  report: (message: string) => void
) {
  const url = useObjectUrl(scan?.image);
  const [flow, setFlow] = useState<CalibrationFlow>(cancelCalibration());
  const bounds = graph?.bounds ?? NO_BOUNDS;

  const load = (file: File) => {
    setScan(() => ({
      image: file,
      name: file.name,
      // Until it loads, the scan sits at the top left of the map at its own size.
      transform: { scale: 1, rotationRad: 0, offsetX: bounds.minX, offsetY: bounds.minY },
      calibrated: false,
    }));
    setFlow(cancelCalibration());
    report(`Loaded ${file.name}; calibrate it to lock the grid`);
  };

  const onImageLoad = useCallback(
    ({ width }: Size) => {
      setScan((current) =>
        current && !current.calibrated && width > 0
          ? {
              ...current,
              transform: { ...current.transform, scale: (bounds.maxX - bounds.minX) / width },
            }
          : current
      );
    },
    [bounds, setScan]
  );

  const clear = () => {
    setScan(() => undefined);
    setFlow(cancelCalibration());
  };

  const toggleCalibration = () =>
    setFlow((current) => (current.step === 'off' ? startCalibration() : cancelCalibration()));

  const scanClick = (world: Point, hexLabel: string | undefined) => {
    if (!scan) return;
    setFlow((current) => clickScan(current, worldToImage(scan.transform, world), hexLabel ?? ''));
  };

  const confirm = (label: string) => {
    const centerOf = (text: string) => graph?.hexes.find((hex) => hex.label === text)?.center;
    const result = confirmLabel(flow, label, centerOf);
    setFlow(result.flow);
    const { transform } = result;
    if (transform) {
      setScan((current) => current && { ...current, transform, calibrated: true });
      report('Scan calibrated');
    }
  };

  const nudge = (change: CalibrationNudge) => {
    const pivot = { x: (bounds.minX + bounds.maxX) / 2, y: (bounds.minY + bounds.maxY) / 2 };
    setScan(
      (current) =>
        current && { ...current, transform: applyNudge(current.transform, change, pivot) }
    );
  };

  const saveCalibration = () => {
    if (!scan) return;
    const json = serializeCalibration(scan.transform, scan.name);
    downloadFile(json, `${baseName(scan.name)}.calibration.json`, 'application/json');
  };

  const loadCalibration = async (file: File) => {
    try {
      const { transform, imageName } = parseCalibration(await file.text());
      setScan((current) => current && { ...current, transform, calibrated: true });
      report(`Calibration for ${imageName} loaded`);
    } catch (error) {
      report(error instanceof Error ? error.message : String(error));
    }
  };

  const marks: Point[] = [];
  if (scan && flow.step !== 'off') {
    if (flow.first) marks.push(flow.first.world);
    if (flow.step === 'label') marks.push(imageToWorld(scan.transform, flow.image));
  }

  return {
    /** The scan as the stage draws it, once its image has a URL. */
    underlay: scan && url ? { ...scan, url } : undefined,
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
