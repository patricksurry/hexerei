import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

/** The label of the open menu, if any, shared by the menus of a bar. */
const OpenMenu = createContext<{
  open: string | undefined;
  setOpen: (label: string | undefined) => void;
}>({ open: undefined, setOpen: () => undefined });

/** Closes the menu that the component is in, if it is in one. */
export function useCloseMenu(): () => void {
  const { setOpen } = useContext(OpenMenu);
  return () => setOpen(undefined);
}

/** Holds menus, of which one is open at a time; a press elsewhere or Escape closes it. */
export function MenuBar({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState<string>();
  const bar = useRef<HTMLElement>(null);

  useEffect(() => {
    if (open === undefined) return undefined;
    const onPointerDown = (event: PointerEvent) => {
      const inside = event.target instanceof Node && bar.current?.contains(event.target);
      if (!inside) setOpen(undefined);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // This Escape is for the menu, not for the selection on the map.
      event.preventDefault();
      bar.current?.querySelector<HTMLElement>('[aria-expanded="true"]')?.focus();
      setOpen(undefined);
    };
    // Captured, so that they come before the map's and the text editor's own handlers.
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open]);

  const context = useMemo(() => ({ open, setOpen }), [open]);
  return (
    <nav className="menu-bar" aria-label="Menus" ref={bar}>
      <OpenMenu.Provider value={context}>{children}</OpenMenu.Provider>
    </nav>
  );
}

/** A button that shows a panel of items and controls beneath it. */
export function Menu({ label, children }: { label: string; children: ReactNode }) {
  const { open, setOpen } = useContext(OpenMenu);
  const isOpen = open === label;
  return (
    <div className="menu">
      <button
        type="button"
        className="menu-button"
        aria-expanded={isOpen}
        onClick={() => setOpen(isOpen ? undefined : label)}
      >
        {label}
      </button>
      {isOpen && <div className="menu-panel">{children}</div>}
    </div>
  );
}

/** A command that closes its menu. */
export function MenuItem(props: {
  label: string;
  shortcut?: string;
  disabled?: boolean;
  onSelect: () => void;
}) {
  const close = useCloseMenu();
  return (
    <button
      type="button"
      className="menu-item"
      disabled={props.disabled}
      onClick={() => {
        close();
        props.onSelect();
      }}
    >
      <span>{props.label}</span>
      {props.shortcut && <kbd>{props.shortcut}</kbd>}
    </button>
  );
}

/** Items that unfold in place. */
export function Submenu({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details className="submenu">
      <summary className="menu-item">{label}</summary>
      {children}
    </details>
  );
}
