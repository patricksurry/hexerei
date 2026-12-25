import { describe, expect, it } from 'vitest';
import { element, polygonPath, smoothPath, textElement } from './svg.js';

describe('element', () => {
  it('writes attributes in order, leaving out undefined ones', () => {
    expect(element('rect', { x: 1, fill: undefined, 'stroke-width': 2 })).toBe(
      '<rect x="1" stroke-width="2"/>'
    );
  });

  it('rounds numbers to two decimals', () => {
    expect(element('circle', { r: 1 / 3, cx: -0.001, cy: 100 })).toBe(
      '<circle r="0.33" cx="0" cy="100"/>'
    );
  });

  it('wraps markup, but drops groups without any', () => {
    expect(element('g', { id: 'a' }, '<rect/>')).toBe('<g id="a"><rect/></g>');
    expect(element('g', { id: 'a' }, '')).toBe('');
  });

  it('escapes attribute values', () => {
    expect(element('path', { fill: '"><script>&' })).toBe(
      '<path fill="&quot;&gt;&lt;script&gt;&amp;"/>'
    );
  });
});

describe('textElement', () => {
  it('escapes its text and drops characters that XML cannot contain', () => {
    expect(textElement({ x: 1 }, 'Rock & <Roll>\u0000\u0007')).toBe(
      '<text x="1">Rock &amp; &lt;Roll&gt;</text>'
    );
  });
});

describe('polygonPath', () => {
  it('draws a closed ring', () => {
    const ring = [
      { x: 0, y: 0 },
      { x: 1.234, y: 0 },
      { x: 0, y: 5 },
    ];
    expect(polygonPath(ring)).toBe('M0 0L1.23 0L0 5Z');
  });
});

describe('smoothPath', () => {
  it('rounds the corners of a polyline, through its ends and the middles of its sides', () => {
    const points = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
    ];
    expect(smoothPath(points)).toBe('M0 0L5 0Q10 0 10 5L10 10');
  });

  it('draws two points as a straight line', () => {
    expect(
      smoothPath([
        { x: 0, y: 0 },
        { x: 4, y: 2 },
      ])
    ).toBe('M0 0L4 2');
  });
});
