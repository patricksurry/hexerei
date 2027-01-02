/**
 * Hex labels written by a pattern such as `XXYY`, `RRCC`, `AYY` or `XX.YY` (RFC section 4): `X` is
 * a digit of the column, `Y` one of the row, `A` a column letter, and the rest is punctuation.
 */

const DEFAULT_FORMAT = 'XXYY';
const ALPHABET = 26;
const BEFORE_A = 'A'.charCodeAt(0) - 1;

export interface LabelCoordinates {
  col: number;
  row: number;
}

interface LabelPattern {
  regex: RegExp;
  write: (coordinates: LabelCoordinates) => string;
}

/** A column as letters: A to Z, then AA, AB and so on. */
function toLetters(col: number): string {
  let letters = '';
  for (let rest = col; rest > 0; rest = Math.floor((rest - 1) / ALPHABET)) {
    letters = String.fromCharCode(BEFORE_A + 1 + ((rest - 1) % ALPHABET)) + letters;
  }
  // Columns are counted from A, so an earlier one has no letter.
  return letters || '?';
}

function fromLetters(letters: string): number {
  return [...letters.toUpperCase()].reduce(
    (col, letter) => col * ALPHABET + letter.charCodeAt(0) - BEFORE_A,
    0
  );
}

function compile(format: string): LabelPattern | undefined {
  // Rows and columns are also written R and C, as in RRCC for YYXX.
  const pattern = /[XYA]/.test(format) ? format : format.replaceAll('R', 'Y').replaceAll('C', 'X');
  const parts = pattern.match(/X+|Y+|A+|[^XYA]+/g) ?? [];
  const isNumber = (part?: string) => part !== undefined && /^[XY]/.test(part);
  const columns = parts.filter((part) => /^[XA]/.test(part));
  const rows = parts.filter((part) => part.startsWith('Y'));
  if (columns.length !== 1 || rows.length !== 1) return undefined;

  const source = parts.map((part, i) => {
    if (part.startsWith('A')) return '(?<letters>[a-z]+)';
    if (!isNumber(part)) return part.replace(/[^\w\s]/g, '\\$&');
    // Between two numbers that touch, only their widths say where one ends.
    const isFixed = isNumber(parts[i - 1]) || isNumber(parts[i + 1]);
    const width = `{${part.length}${isFixed ? '' : ','}}`;
    return `(?<${part.startsWith('X') ? 'col' : 'row'}>\\d${width})`;
  });
  return {
    regex: new RegExp(`^${source.join('')}(?<suffix>[/.@].*)?$`, 'i'),
    write: ({ col, row }) =>
      parts
        .map((part) => {
          if (part.startsWith('A')) return toLetters(col);
          if (!isNumber(part)) return part;
          return String(part.startsWith('X') ? col : row).padStart(part.length, '0');
        })
        .join(''),
  };
}

const compiled = new Map<string, LabelPattern>();

/** The pattern of a label format, or the default one if the format is not a pattern. */
function patternOf(format: string): LabelPattern {
  const known = compiled.get(format);
  if (known) return known;
  const pattern = compile(format) ?? patternOf(DEFAULT_FORMAT);
  compiled.set(format, pattern);
  return pattern;
}

export function writeLabel(coordinates: LabelCoordinates, format: string): string {
  return patternOf(format).write(coordinates);
}

/** Reads a label and what follows it from `/`, `.` or `@` on, or gives undefined if it is none. */
export function readLabel(
  text: string,
  format: string
): (LabelCoordinates & { suffix: string }) | undefined {
  const groups = patternOf(format).regex.exec(text)?.groups;
  if (!groups) return undefined;
  const { letters, col, row, suffix = '' } = groups;
  return { col: letters ? fromLetters(letters) : Number(col), row: Number(row), suffix };
}
