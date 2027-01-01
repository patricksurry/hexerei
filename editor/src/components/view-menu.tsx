import type { DetailLevel } from '@hexmap/renderer';
import {
  EDITOR_STYLES,
  type EditorStyleId,
  GRID_MODES,
  isEditorStyleId,
  type StyleKnobs,
  XRAY_STYLE_ID,
} from '../lib/styles';
import { Field, Slider } from './controls';
import { Menu } from './menu';

const DETAIL_LEVELS: readonly DetailLevel[] = ['auto', 'overview', 'operational', 'tactical'];
const SEED_RANGE = 10_000;

export interface ViewMenuProps {
  /** The style shown, which is X-Ray or the map's own. */
  styleId: EditorStyleId;
  onStyleChange: (id: EditorStyleId) => void;
  knobs: StyleKnobs;
  /** Shows a change without keeping it, while a slider moves; undefined abandons it. */
  onKnobsPreview: (changes: Partial<StyleKnobs> | undefined) => void;
  onKnobsChange: (changes: Partial<StyleKnobs>) => void;
  /** False while the YAML, which holds the style, is broken. */
  editable: boolean;
  detail: DetailLevel;
  onDetailChange: (detail: DetailLevel) => void;
  /** Bold coordinate pills over the map while editing (never exported). */
  loudLabels: boolean;
  onLoudLabelsChange: (on: boolean) => void;
}

const SLIDERS = [
  ['Region noise', 'regionNoise', 0.5],
  ['Path relaxation', 'pathRelaxation', 1],
  ['River meander', 'riverMeander', 0.5],
] as const;

/** How the map is drawn. Its style and knobs are kept in the YAML; the rest is for viewing. */
export function ViewMenu({ styleId, knobs, editable, ...props }: ViewMenuProps) {
  const set = props.onKnobsChange;
  // X-Ray is a way of checking the map, with settings of its own.
  const locked = !editable || styleId === XRAY_STYLE_ID;
  return (
    <Menu label="View">
      <Field label="Style">
        {(id) => (
          <select
            id={id}
            value={styleId}
            disabled={!editable}
            onChange={(event) => {
              if (isEditorStyleId(event.target.value)) props.onStyleChange(event.target.value);
            }}
          >
            {EDITOR_STYLES.map((style) => (
              <option key={style.id} value={style.id}>
                {style.name}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label="Detail">
        {(id) => (
          <select
            id={id}
            value={props.detail}
            onChange={(event) => props.onDetailChange(DETAIL_LEVELS[event.target.selectedIndex])}
          >
            {DETAIL_LEVELS.map((level) => (
              <option key={level}>{level}</option>
            ))}
          </select>
        )}
      </Field>
      <Field label="Grid">
        {(id) => (
          <select
            id={id}
            value={knobs.gridMode}
            disabled={locked}
            onChange={(event) => set({ gridMode: GRID_MODES[event.target.selectedIndex] })}
          >
            {GRID_MODES.map((mode) => (
              <option key={mode}>{mode}</option>
            ))}
          </select>
        )}
      </Field>
      {SLIDERS.map(([label, knob, max]) => (
        <Slider
          key={knob}
          label={label}
          value={knobs[knob]}
          max={max}
          disabled={locked}
          onPreview={(value) => props.onKnobsPreview({ [knob]: value })}
          onAbandon={() => props.onKnobsPreview(undefined)}
          onCommit={(value) => set({ [knob]: value })}
        />
      ))}
      <Field label="Seed">
        {(id) => (
          <>
            <input
              id={id}
              type="number"
              value={knobs.seed}
              disabled={locked}
              onChange={(event) => {
                if (Number.isFinite(event.target.valueAsNumber)) {
                  set({ seed: event.target.valueAsNumber });
                }
              }}
            />
            <button
              type="button"
              disabled={locked}
              onClick={() => set({ seed: Math.floor(Math.random() * SEED_RANGE) })}
            >
              Randomize
            </button>
          </>
        )}
      </Field>
      <button
        type="button"
        aria-pressed={props.loudLabels}
        className={props.loudLabels ? 'is-active' : undefined}
        title="Loud hex labels while editing (L)"
        onClick={() => props.onLoudLabelsChange(!props.loudLabels)}
      >
        Labels+
      </button>
    </Menu>
  );
}
