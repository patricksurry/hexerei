import { useState } from 'react';
import { Workspace } from './components/workspace';
import { useSession } from './hooks/use-session';
import { createIdbSessionStore, type SessionStore } from './lib/session-store';

const browserStore = createIdbSessionStore();

/** Editor v2: resumes the last map, and gives each map a workspace of its own. */
export function App({ store = browserStore }: { store?: SessionStore }) {
  const [message, setMessage] = useState<string>();
  const api = useSession(store, setMessage);
  const { session } = api;
  if (!session) return <p className="empty-stage">Opening…</p>;
  // The key keeps undo history, selection and the last good map from crossing into another map.
  return (
    <Workspace
      key={session.id}
      api={api}
      session={session}
      message={message}
      setMessage={setMessage}
    />
  );
}
