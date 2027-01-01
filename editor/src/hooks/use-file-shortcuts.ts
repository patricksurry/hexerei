import { useEffect, useRef } from 'react';
import { type FileCommand, fileCommandOf, isMac } from '../lib/keys';

/** Runs Open, Save and Save As from the keyboard, wherever the focus is. */
export function useFileShortcuts(run: (command: FileCommand) => void): void {
  const handler = useRef(run);
  handler.current = run;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const command = fileCommandOf(event, isMac());
      if (!command) return;
      // The browser would open or save the page itself.
      event.preventDefault();
      if (!event.repeat) handler.current(command);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);
}
