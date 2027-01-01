import type { SessionApi } from '../hooks/use-session';
import { isMac } from '../lib/keys';
import { SAMPLE_MAPS } from '../lib/sample-maps';
import { isDirty, type MapSession } from '../lib/session';
import { Menu, MenuItem, Submenu } from './menu';

export interface FileMenuProps {
  api: SessionApi;
  session: MapSession;
  onExportSvg: () => void;
  onExportPng: () => void;
}

function RecentMaps({ api }: Pick<FileMenuProps, 'api'>) {
  if (api.recents.length === 0) return <p className="menu-note">No recent maps</p>;
  return api.recents.map((info) => (
    <div key={info.id} className="recent">
      <MenuItem
        label={isDirty(info) ? `${info.name} · unsaved` : info.name}
        onSelect={() => api.openRecent(info.id)}
      />
      <button
        type="button"
        aria-label={`Remove ${info.name}`}
        title="Remove from this list"
        onClick={() => api.removeRecent(info.id)}
      >
        ×
      </button>
    </div>
  ));
}

export function FileMenu({ api, session, onExportSvg, onExportPng }: FileMenuProps) {
  const mod = isMac() ? '⌘' : 'Ctrl+';
  const shift = isMac() ? '⇧' : 'Shift+';
  return (
    <Menu label="File">
      <MenuItem label="New" onSelect={api.newMap} />
      <MenuItem label="Open…" shortcut={`${mod}O`} onSelect={api.open} />
      <Submenu label="Open Recent">
        <RecentMaps api={api} />
      </Submenu>
      <hr />
      <MenuItem label="Save" shortcut={`${mod}S`} onSelect={api.save} />
      <MenuItem label="Save As…" shortcut={`${shift}${mod}S`} onSelect={api.saveAs} />
      <MenuItem
        label="Revert to Saved"
        disabled={!(session.handle || isDirty(session))}
        onSelect={api.revert}
      />
      <hr />
      <Submenu label="Export">
        <MenuItem label="SVG" onSelect={onExportSvg} />
        <MenuItem label="PNG" onSelect={onExportPng} />
      </Submenu>
      <Submenu label="Examples">
        {SAMPLE_MAPS.map(({ id, name }) => (
          <MenuItem key={id} label={name} onSelect={() => api.openExample(id)} />
        ))}
      </Submenu>
    </Menu>
  );
}
