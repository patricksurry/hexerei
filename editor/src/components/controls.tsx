import { type ChangeEvent, type ReactNode, useId } from 'react';

/** A button that picks a file. */
export function FileButton(props: { label: string; accept: string; onFile: (file: File) => void }) {
  const onChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) props.onFile(file);
    event.target.value = '';
  };
  return (
    <label className="menu-item file-button">
      {props.label}
      <input type="file" className="visually-hidden" accept={props.accept} onChange={onChange} />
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

export function Slider(props: {
  label: string;
  value: number;
  max: number;
  onChange: (value: number) => void;
}) {
  return (
    <Field label={props.label}>
      {(id) => (
        <>
          <input
            id={id}
            type="range"
            min={0}
            max={props.max}
            step={0.01}
            value={props.value}
            onChange={(event) => props.onChange(event.target.valueAsNumber)}
          />
          <output htmlFor={id}>{props.value.toFixed(2)}</output>
        </>
      )}
    </Field>
  );
}
