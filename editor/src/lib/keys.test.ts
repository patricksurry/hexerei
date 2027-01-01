import { describe, expect, it } from 'vitest';
import { editModeOf, fileCommandOf, horizontalStep, isTypingTarget } from './keys';

describe('horizontalStep', () => {
  it('is -1 for left, 1 for right and 0 for any other key', () => {
    expect(horizontalStep('ArrowLeft')).toBe(-1);
    expect(horizontalStep('ArrowRight')).toBe(1);
    expect(horizontalStep('ArrowUp')).toBe(0);
    expect(horizontalStep('a')).toBe(0);
  });
});

describe('editModeOf', () => {
  const keys = { altKey: false, shiftKey: false, metaKey: false, ctrlKey: false };

  it('maps Cmd or Ctrl to toggle, Shift to extend and Alt to remove', () => {
    expect(editModeOf({ ...keys, metaKey: true })).toBe('toggle');
    expect(editModeOf({ ...keys, ctrlKey: true })).toBe('toggle');
    expect(editModeOf({ ...keys, shiftKey: true })).toBe('extend');
    expect(editModeOf({ ...keys, altKey: true })).toBe('remove');
  });

  it('lets Alt win, then Shift, and is undefined for a plain click', () => {
    expect(editModeOf({ ...keys, altKey: true, metaKey: true })).toBe('remove');
    expect(editModeOf({ ...keys, shiftKey: true, metaKey: true })).toBe('extend');
    expect(editModeOf(keys)).toBeUndefined();
  });
});

describe('isTypingTarget', () => {
  it('is true for text fields, selects and editable content', () => {
    for (const tag of ['input', 'textarea', 'select']) {
      expect(isTypingTarget(document.createElement(tag))).toBe(true);
    }
    const editable = document.createElement('div');
    // As CodeMirror marks its content.
    editable.setAttribute('contenteditable', 'true');
    const inside = document.createElement('span');
    editable.append(inside);
    document.body.append(editable);
    expect(isTypingTarget(inside)).toBe(true);
    editable.remove();
  });

  it('is false for anything else', () => {
    expect(isTypingTarget(document.createElement('button'))).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });

  it('is false for a slider, which letters do nothing to', () => {
    const slider = document.createElement('input');
    slider.type = 'range';
    expect(isTypingTarget(slider)).toBe(false);
  });
});

describe('fileCommandOf', () => {
  const plain = { key: '', altKey: false, shiftKey: false, metaKey: false, ctrlKey: false };

  it.each([
    [{ key: 's', metaKey: true }, true, 'save'],
    [{ key: 'S', metaKey: true, shiftKey: true }, true, 'save-as'],
    [{ key: 'o', metaKey: true }, true, 'open'],
    [{ key: 's', ctrlKey: true }, false, 'save'],
    // The Mac's Ctrl+O belongs to the text editor.
    [{ key: 'o', ctrlKey: true }, true, undefined],
    [{ key: 'O', metaKey: true, shiftKey: true }, true, undefined],
    [{ key: 's', metaKey: true, altKey: true }, true, undefined],
    [{ key: 's' }, true, undefined],
  ])('reads %o (Mac: %s) as %s', (keys, mac, expected) => {
    expect(fileCommandOf({ ...plain, ...keys }, mac)).toBe(expected);
  });
});
