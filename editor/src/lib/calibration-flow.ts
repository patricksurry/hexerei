/**
 * The interactive two-point calibration: click Hex A on the scan, confirm its label, click Hex B,
 * confirm its label, and the two anchors lock the scan.
 */
import type { Point } from '@hexmap/renderer';
import { type Correspondence, solveCalibration } from './calibration';

/** A spot on the scan, and the hex it shows. */
export type LabelledAnchor = Correspondence & { label: string };

export type CalibrationFlow =
  | { step: 'off' }
  /** Waiting for a click on the scan; Hex A is recorded once `first` is set. */
  | { step: 'click'; first?: LabelledAnchor; error?: string }
  /** Waiting for the label of the hex clicked at `image`. */
  | {
      step: 'label';
      image: Point;
      suggestedLabel: string;
      first?: LabelledAnchor;
      error?: string;
    };

export function startCalibration(): CalibrationFlow {
  return { step: 'click' };
}

export function cancelCalibration(): CalibrationFlow {
  return { step: 'off' };
}

export function clickScan(
  flow: CalibrationFlow,
  image: Point,
  suggestedLabel: string
): CalibrationFlow {
  if (flow.step !== 'click') return flow;
  return { step: 'label', image, suggestedLabel, ...(flow.first && { first: flow.first }) };
}

export function confirmLabel(
  flow: CalibrationFlow,
  label: string,
  centerOf: (label: string) => Point | undefined
): { flow: CalibrationFlow; anchors?: LabelledAnchor[] } {
  if (flow.step !== 'label') return { flow };
  const trimmed = label.trim();
  const world = centerOf(trimmed);
  if (!world) return { flow: { ...flow, error: `No hex ${trimmed} on this map` } };
  const anchor = { label: trimmed, image: flow.image, world };
  if (!flow.first) return { flow: { step: 'click', first: anchor } };
  try {
    // Throws unless the two are distinct.
    solveCalibration(flow.first, anchor);
    return { flow: cancelCalibration(), anchors: [flow.first, anchor] };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { flow: { step: 'click', first: flow.first, error: message } };
  }
}
