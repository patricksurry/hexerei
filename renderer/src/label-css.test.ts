import { describe, expect, it } from 'vitest';
import { classToken, DefaultPositions } from './label-css.js';

describe('classToken', () => {
  it.each([
    ['terrain', 'major_city', 'terrain-major_city'],
    ['hex', '1804', 'hex-1804'],
    ['hex', '03.04', 'hex-03-04'],
    ['hex', '(3,-4)', 'hex--3--4-'],
    ['id', 'Łódź', 'id-Łódź'],
    ['tag', 'a"><b', 'tag-a---b'],
  ] as const)('makes one class of %s and %s', (prefix, name, token) => {
    expect(classToken(prefix, name)).toBe(token);
  });
});

describe('DefaultPositions', () => {
  it('gives equal offsets one rule, in whole hundredths of a hex', () => {
    const positions = new DefaultPositions();
    expect(positions.classFor({ x: 0, y: 37.6 })).toBe('at_0_38');
    expect(positions.classFor({ x: 0, y: 38.1 })).toBe('at_0_38');
    expect(positions.classFor({ x: -12.4, y: -0.1 })).toBe('at_-12_0');
    expect(positions.toString()).toBe(
      '.label.at_0_38{transform:translate(0px,38px)}.label.at_-12_0{transform:translate(-12px,0px)}'
    );
  });

  it('needs no rule to stay at the origin', () => {
    const positions = new DefaultPositions();
    expect(positions.classFor({ x: 0.2, y: -0.2 })).toBeUndefined();
    expect(positions.toString()).toBe('');
  });
});
