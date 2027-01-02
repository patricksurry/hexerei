import { describe, expect, it } from 'vitest';
import { findForbiddenCss } from './stylesheet.js';

describe('findForbiddenCss', () => {
  it.each([
    ['@import "x.css";', '@import'],
    ['.label{} @IMPORT url(x)', '@IMPORT'],
    ['@font-face { font-family: X }', '@font-face'],
    ['.label { fill: url(#a) }', 'url('],
    ['.label { background: URL("//x") }', 'URL('],
    ['.a { background: image-set("x.png" 1x) }', 'image-set('],
    ['.a { background: -webkit-image-set("x.png" 1x) }', 'image-set('],
    ['.a { background: image("x.png") }', 'image('],
    ['.a { background: src("x.png") }', 'src('],
    ['.a { background: u\\72l(x) }', '\\'],
  ])('finds what could load something in %s', (css, text) => {
    expect(findForbiddenCss(css)).toEqual({ text, index: css.indexOf(text) });
  });

  it.each([
    '.label.terrain-city { transform: translate(16px, 22px) rotate(-90deg); font: 700 20px X }',
    '@media print { .label { fill: #000 } }',
    '.id-curl, .tag-import { fill: rgb(1, 2, 3) }',
    '',
  ])('allows %s', (css) => {
    expect(findForbiddenCss(css)).toBeUndefined();
  });
});
