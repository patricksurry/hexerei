import type { KeyboardEvent, PointerEvent } from 'react';
import { horizontalStep } from '../lib/keys';

const MIN_PERCENT = 20;
const MAX_PERCENT = 75;
const KEY_STEP_PERCENT = 5;

function clamp(percent: number): number {
  return Math.min(MAX_PERCENT, Math.max(MIN_PERCENT, percent));
}

/** Resizes the YAML pane by dragging or with the arrow keys, and hides or shows it. */
export function PaneDivider(props: {
  /** Width of the YAML pane, in percent of the window. */
  width: number;
  onWidthChange: (width: number) => void;
  hidden: boolean;
  onHiddenChange: (hidden: boolean) => void;
}) {
  const onPointerMove = (event: PointerEvent) => {
    if (event.buttons & 1) props.onWidthChange(clamp((event.clientX / window.innerWidth) * 100));
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const step = horizontalStep(event.key);
    if (step === 0) return;
    event.preventDefault();
    props.onWidthChange(clamp(props.width + step * KEY_STEP_PERCENT));
  };
  return (
    <div className="divider">
      {!props.hidden && (
        <hr
          className="divider-handle"
          tabIndex={0}
          aria-label="Resize YAML pane"
          aria-orientation="vertical"
          aria-valuemin={MIN_PERCENT}
          aria-valuemax={MAX_PERCENT}
          aria-valuenow={Math.round(props.width)}
          // The handle is narrow; without this a quick drag leaves it behind.
          onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
          onPointerMove={onPointerMove}
          onKeyDown={onKeyDown}
        />
      )}
      <button
        type="button"
        className="divider-toggle"
        aria-label={props.hidden ? 'Show YAML' : 'Hide YAML'}
        onClick={() => props.onHiddenChange(!props.hidden)}
      >
        {props.hidden ? '›' : '‹'}
      </button>
    </div>
  );
}
