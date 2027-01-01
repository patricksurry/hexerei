import { type ChangeEvent, type ReactNode, useEffect, useId, useRef } from 'react';
import { useCloseMenu } from './menu';

/** A button that picks a file, and then closes its menu. */
export function FileButton(props: {
  label: string;
  accept: string;
  disabled?: boolean;
  onFile: (file: File) => void;
}) {
  const closeMenu = useCloseMenu();
  const onChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      closeMenu();
      props.onFile(file);
    }
    event.target.value = '';
  };
  return (
    <label className="menu-item file-button">
      {props.label}
      <input
        type="file"
        className="visually-hidden"
        accept={props.accept}
        disabled={props.disabled}
        onChange={onChange}
      />
    </label>
  );
}

/** A labelled control; `children` receives the ID the label points at. */
export function Field(props: { label: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{props.label}</label>
      {props.children(id)}
    </div>
  );
}

/** A slider that shows each value as it moves, and settles on one when let go. */
export function Slider(props: {
  label: string;
  value: number;
  max: number;
  disabled?: boolean;
  onPreview: (value: number) => void;
  onCommit: (value: number) => void;
  /** The slider went away, perhaps while it was being moved. */
  onAbandon: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const handlers = useRef(props);
  handlers.current = props;
  useEffect(() => {
    const element = input.current;
    // React's onChange follows every movement; the browser's own event marks the release.
    const onRelease = () => element && handlers.current.onCommit(element.valueAsNumber);
    element?.addEventListener('change', onRelease);
    return () => {
      element?.removeEventListener('change', onRelease);
      handlers.current.onAbandon();
    };
  }, []);
  return (
    <Field label={props.label}>
      {(id) => (
        <>
          <input
            ref={input}
            id={id}
            type="range"
            min={0}
            max={props.max}
            step={0.01}
            value={props.value}
            disabled={props.disabled}
            onChange={(event) => props.onPreview(event.target.valueAsNumber)}
          />
          <output htmlFor={id}>{props.value.toFixed(2)}</output>
        </>
      )}
    </Field>
  );
}
