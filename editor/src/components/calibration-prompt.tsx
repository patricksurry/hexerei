import type { FormEvent, ReactNode } from 'react';
import type { CalibrationFlow } from '../lib/calibration-flow';

/** One function for every render, so that it runs only when the input appears. */
function selectText(input: HTMLInputElement | null) {
  input?.select();
}

function LabelForm(props: {
  flow: Extract<CalibrationFlow, { step: 'label' }>;
  onConfirm: (label: string) => void;
  children: ReactNode;
}) {
  const { flow } = props;
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    props.onConfirm(String(new FormData(event.currentTarget).get('label') ?? ''));
  };
  return (
    <form aria-label="Hex label" onSubmit={onSubmit}>
      <label>
        {flow.first ? 'Step 2/2 · its label' : 'Step 1/2 · its label'}
        <input
          key={`${flow.image.x},${flow.image.y}`}
          name="label"
          defaultValue={flow.suggestedLabel}
          // The prompt opens on the user's click, so its label is ready to retype.
          ref={selectText}
        />
      </label>
      <button type="submit">Confirm</button>
      {props.children}
    </form>
  );
}

/** Leads through the two-point calibration: what to click, then which hex that was. */
export function CalibrationPrompt(props: {
  flow: Exclude<CalibrationFlow, { step: 'off' }>;
  onConfirm: (label: string) => void;
  onCancel: () => void;
}) {
  const { flow } = props;
  const rest = (
    <>
      <button type="button" onClick={props.onCancel}>
        Cancel
      </button>
      {flow.error && <p className="prompt-error">{flow.error}</p>}
    </>
  );
  return (
    <fieldset className="calibration-prompt" aria-label="Calibration">
      {flow.step === 'label' ? (
        <LabelForm flow={flow} onConfirm={props.onConfirm}>
          {rest}
        </LabelForm>
      ) : (
        <>
          <span>
            {flow.first
              ? 'Step 2/2: Click a second labeled hex near the opposite corner'
              : 'Step 1/2: Click any clearly labeled hex near one corner of the scan'}
          </span>
          {rest}
        </>
      )}
    </fieldset>
  );
}
