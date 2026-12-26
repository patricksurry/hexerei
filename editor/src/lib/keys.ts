import type { AtomEditMode } from './yaml-mutations';

/** Which way an arrow key moves a horizontal slider or splitter: -1, 1, or 0 for other keys. */
export function horizontalStep(key: string): -1 | 0 | 1 {
  if (key === 'ArrowLeft') return -1;
  if (key === 'ArrowRight') return 1;
  return 0;
}

export interface ModifierKeys {
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
  ctrlKey: boolean;
}

/**
 * How a click on the map edits the active feature: Alt removes, Shift extends the path, Cmd or
 * Ctrl adds or toggles; a plain click only selects.
 */
export function editModeOf(keys: ModifierKeys): AtomEditMode | undefined {
  if (keys.altKey) return 'remove';
  if (keys.shiftKey) return 'extend';
  if (keys.metaKey || keys.ctrlKey) return 'toggle';
  return undefined;
}

/** Whether keys pressed in this element are typing, which shortcuts must leave alone. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) ||
    target.closest('[contenteditable="true"]') !== null
  );
}
