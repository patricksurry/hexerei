import { type ReactNode, useEffect } from 'react';
import { isDirty, type MapSession } from '../lib/session';
import { MenuBar } from './menu';

/** The menus and the name of the map, which the browser tab repeats. */
export function TitleBar({ session, children }: { session: MapSession; children: ReactNode }) {
  const { name } = session;
  const dirty = isDirty(session);
  useEffect(() => {
    document.title = `${dirty ? '● ' : ''}${name} · hexerei`;
  }, [dirty, name]);
  return (
    <header className="top-bar">
      <span className="wordmark">hexerei</span>
      <MenuBar>{children}</MenuBar>
      <span className="file-name">
        <span>{name}</span>
        {dirty && (
          <span className="unsaved" role="img" aria-label="Unsaved changes" title="Unsaved changes">
            ●
          </span>
        )}
      </span>
    </header>
  );
}
