import { describe, expect, it } from 'vitest';
import { horizontalStep } from './keys';

describe('horizontalStep', () => {
  it('is -1 for left, 1 for right and 0 for any other key', () => {
    expect(horizontalStep('ArrowLeft')).toBe(-1);
    expect(horizontalStep('ArrowRight')).toBe(1);
    expect(horizontalStep('ArrowUp')).toBe(0);
    expect(horizontalStep('a')).toBe(0);
  });
});
