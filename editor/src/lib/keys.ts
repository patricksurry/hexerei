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
  // Letters do nothing to a slider, which keeps the focus after it is used.
  if (target instanceof HTMLInputElement && target.type === 'range') return false;
  return (
    ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) ||
    target.closest('[contenteditable="true"]') !== null
  );
}

export type FileCommand = 'open' | 'save' | 'save-as';

export function isMac(): boolean {
  return /mac/i.test(navigator.platform);
}

/** The file command these keys ask for, with Cmd on a Mac and Ctrl elsewhere. */
export function fileCommandOf(
  event: ModifierKeys & { key: string },
  mac: boolean
): FileCommand | undefined {
  const mod = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
  if (!mod || event.altKey) return undefined;
  const key = event.key.toLowerCase();
  if (key === 's') return event.shiftKey ? 'save-as' : 'save';
  return key === 'o' && !event.shiftKey ? 'open' : undefined;
}
