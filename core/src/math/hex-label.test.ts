import { describe, expect, it } from 'vitest';
import { readLabel, writeLabel } from './hex-label.js';

describe('hex labels', () => {
  it.each([
    ['XXYY', '0304'],
    ['YYXX', '0403'],
    ['RRCC', '0403'],
    ['CCRR', '0304'],
    ['RR.CC', '04.03'],
    ['XXXYY', '00304'],
    ['XXYYY', '03004'],
    ['AYY', 'C04'],
    ['YYA', '04C'],
    ['(X,Y)', '(3,4)'],
    ['hex X--Y', 'hex 3--4'],
  ])('writes and reads %s as %s', (format, text) => {
    expect(writeLabel({ col: 3, row: 4 }, format)).toBe(text);
    expect(readLabel(text, format)).toEqual({ col: 3, row: 4, suffix: '' });
    expect(readLabel(`${text}/NE`, format)).toEqual({ col: 3, row: 4, suffix: '/NE' });
    expect(readLabel(`!${text}`, format)).toBeUndefined();
    expect(readLabel(`${text}!`, format)).toBeUndefined();
  });

  it('reads wider numbers only where something marks their end', () => {
    expect(readLabel('103.204', 'XX.YY')).toMatchObject({ col: 103, row: 204 });
    expect(readLabel('C104', 'AYY')).toMatchObject({ col: 3, row: 104 });
    for (const format of ['XXYY', 'YYXX']) {
      for (const text of ['10304', '030', '304']) expect(readLabel(text, format)).toBeUndefined();
    }
    expect(readLabel('3.4', 'XX.YY')).toBeUndefined();
  });

  it('counts columns past Z, and reads letters of either case', () => {
    for (const [col, letters] of [
      [1, 'A'],
      [26, 'Z'],
      [27, 'AA'],
      [52, 'AZ'],
      [703, 'AAA'],
    ] as const) {
      expect(writeLabel({ col, row: 1 }, 'AY')).toBe(`${letters}1`);
      expect(readLabel(`${letters.toLowerCase()}1`, 'AY')).toMatchObject({ col, row: 1 });
    }
  });

  it('writes a column before A as something that is not read', () => {
    expect(readLabel(writeLabel({ col: 0, row: 1 }, 'AY'), 'AY')).toBeUndefined();
  });

  it.each([
    'auto',
    '',
    'XX',
    'YY',
    'XXYYXX',
    'YYXXYY',
    'AXXYY',
  ])('takes %j, which does not say where both numbers go, as XXYY', (format) => {
    expect(writeLabel({ col: 3, row: 4 }, format)).toBe('0304');
    expect(readLabel('0304', format)).toMatchObject({ col: 3, row: 4 });
  });
});
