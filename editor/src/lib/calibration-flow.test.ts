import { describe, expect, it } from 'vitest';
import { imageToWorld } from './calibration';
import {
  type CalibrationFlow,
  cancelCalibration,
  clickScan,
  confirmLabel,
  startCalibration,
} from './calibration-flow';

const CENTERS: Record<string, { x: number; y: number }> = {
  '0305': { x: 100, y: 200 },
  '2942': { x: 2100, y: 1200 },
};
const centerOf = (label: string) => CENTERS[label];

function anchorA(): CalibrationFlow {
  const flow = clickScan(startCalibration(), { x: 10, y: 20 }, '0305');
  return confirmLabel(flow, '0305', centerOf).flow;
}

describe('calibration flow', () => {
  it('starts by waiting for a click on Hex A', () => {
    expect(startCalibration()).toEqual({ step: 'click' });
  });

  it('asks for the label of the clicked hex, suggesting the one under the pointer', () => {
    const flow = clickScan(startCalibration(), { x: 10, y: 20 }, '0305');
    expect(flow).toEqual({ step: 'label', image: { x: 10, y: 20 }, suggestedLabel: '0305' });
  });

  it('ignores clicks while waiting for a label', () => {
    const flow = clickScan(startCalibration(), { x: 10, y: 20 }, '0305');
    expect(clickScan(flow, { x: 99, y: 99 }, '9999')).toBe(flow);
  });

  it('records Hex A and waits for Hex B', () => {
    expect(anchorA()).toEqual({
      step: 'click',
      first: { image: { x: 10, y: 20 }, world: { x: 100, y: 200 } },
    });
  });

  it('keeps asking when the label is not a hex of the map', () => {
    const flow = clickScan(startCalibration(), { x: 10, y: 20 }, '0305');
    const result = confirmLabel(flow, ' 9999 ', centerOf);
    expect(result.transform).toBeUndefined();
    expect(result.flow).toMatchObject({ step: 'label', error: 'No hex 9999 on this map' });
  });

  it('locks the transform once Hex B is labelled', () => {
    const flow = clickScan(anchorA(), { x: 210, y: 120 }, '');
    const result = confirmLabel(flow, '2942', centerOf);
    expect(result.flow).toEqual({ step: 'off' });
    const t = result.transform;
    if (!t) throw new Error('no transform');
    const a = imageToWorld(t, { x: 10, y: 20 });
    const b = imageToWorld(t, { x: 210, y: 120 });
    expect(a.x).toBeCloseTo(100, 9);
    expect(a.y).toBeCloseTo(200, 9);
    expect(b.x).toBeCloseTo(2100, 9);
    expect(b.y).toBeCloseTo(1200, 9);
  });

  it('refuses Hex B on the same hex as Hex A', () => {
    const flow = clickScan(anchorA(), { x: 210, y: 120 }, '');
    const result = confirmLabel(flow, '0305', centerOf);
    expect(result.transform).toBeUndefined();
    expect(result.flow).toMatchObject({ step: 'click', error: expect.stringMatching(/distinct/) });
  });

  it('does nothing when confirming outside the label step', () => {
    const flow = startCalibration();
    expect(confirmLabel(flow, '0305', centerOf)).toEqual({ flow });
  });

  it('can be cancelled at any step', () => {
    expect(cancelCalibration()).toEqual({ step: 'off' });
  });
});
