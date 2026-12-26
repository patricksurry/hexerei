import type { MapPick } from '../lib/map-geometry';

/** The modifier for "add" clicks, as this platform names it. */
const ADD_KEY = /Mac|iPhone|iPad/.test(globalThis.navigator?.userAgent ?? '') ? 'Cmd' : 'Ctrl';

/**
 * The features under the last click, when there are several: which one is chosen, and each name
 * as a button that jumps to it.
 */
function SelectionPill(props: {
  pick: MapPick;
  nameOf: (index: number) => string;
  onChoose: (position: number) => void;
}) {
  const { features, position } = props.pick;
  return (
    <fieldset className="stage-pill selection-pill" aria-label="Features here">
      <span>
        {position + 1}/{features.length}:
      </span>
      {features.map((index, i) => (
        <button
          key={index}
          type="button"
          aria-pressed={i === position}
          onClick={() => props.onChoose(i)}
        >
          {props.nameOf(index)}
        </button>
      ))}
    </fieldset>
  );
}

/**
 * The pills floating over the map: the editing mode, and the features under the last click while
 * one of several there is selected.
 */
export function StagePills(props: {
  selected: number | undefined;
  pick: MapPick | undefined;
  nameOf: (index: number) => string;
  onChoose: (position: number) => void;
  onNewFeature: () => void;
}) {
  const { selected, pick, nameOf } = props;
  const showPick = pick && pick.features.length > 1 && pick.features[pick.position] === selected;
  return (
    <div className="stage-pills">
      <EditModePill
        editing={selected === undefined ? undefined : { index: selected, name: nameOf(selected) }}
        onNewFeature={props.onNewFeature}
      />
      {showPick && <SelectionPill pick={pick} nameOf={nameOf} onChoose={props.onChoose} />}
    </div>
  );
}

/** What clicks on the map do now, and a button that starts a new feature. */
function EditModePill(props: {
  /** The active feature and its name, if one is selected. */
  editing?: { index: number; name: string };
  onNewFeature: () => void;
}) {
  const { editing } = props;
  const hint = editing
    ? `Editing #${editing.index} (${editing.name}) · ${ADD_KEY}+click add · Shift+click path · ` +
      'Alt+click remove · Esc done'
    : `${ADD_KEY}+click any hex to start a new feature`;
  return (
    <fieldset className="stage-pill mode-pill" aria-label="Editing">
      <span>{hint}</span>
      <button type="button" onClick={props.onNewFeature}>
        + New Feature
      </button>
    </fieldset>
  );
}
