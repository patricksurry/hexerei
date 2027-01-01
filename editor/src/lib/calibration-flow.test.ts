import { describe, expect, it } from 'vitest';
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
      first: { label: '0305', image: { x: 10, y: 20 }, world: { x: 100, y: 200 } },
    });
  });

  it('keeps asking when the label is not a hex of the map', () => {
    const flow = clickScan(startCalibration(), { x: 10, y: 20 }, '0305');
    const result = confirmLabel(flow, ' 9999 ', centerOf);
    expect(result.anchors).toBeUndefined();
    expect(result.flow).toMatchObject({ step: 'label', error: 'No hex 9999 on this map' });
  });

  it('gives both anchors once Hex B is labelled', () => {
    const flow = clickScan(anchorA(), { x: 210, y: 120 }, '');
    const result = confirmLabel(flow, ' 2942 ', centerOf);
    expect(result.flow).toEqual({ step: 'off' });
    expect(result.anchors).toMatchObject([
      { label: '0305', image: { x: 10, y: 20 } },
      { label: '2942', image: { x: 210, y: 120 } },
    ]);
  });

  it('refuses Hex B on the same hex as Hex A', () => {
    const flow = clickScan(anchorA(), { x: 210, y: 120 }, '');
    const result = confirmLabel(flow, '0305', centerOf);
    expect(result.anchors).toBeUndefined();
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
