import type { DetailLevel, GridMode } from '@hexmap/renderer';
import type { ViewSettings } from '../lib/session';
import { defaultKnobs, EDITOR_STYLES, isEditorStyleId, type StyleKnobs } from '../lib/styles';
import { Field, Slider } from './controls';
import { Menu } from './menu';

const DETAIL_LEVELS: readonly DetailLevel[] = ['auto', 'overview', 'operational', 'tactical'];
const GRID_MODES: readonly GridMode[] = ['full', 'ticks', 'dots', 'none'];
const SEED_RANGE = 10_000;

export interface ViewMenuProps {
  view: ViewSettings;
  /** The knobs in effect, which X-Ray comparison overrides. */
  knobs: StyleKnobs;
  onViewChange: (changes: Partial<ViewSettings>) => void;
  /** Bold coordinate pills over the map while editing (never exported). */
  loudLabels: boolean;
  onLoudLabelsChange: (on: boolean) => void;
}

/** How the map is drawn; none of it changes the YAML. */
export function ViewMenu({ view, knobs, onViewChange, ...props }: ViewMenuProps) {
  const set = (changes: Partial<StyleKnobs>) => onViewChange({ knobs: { ...knobs, ...changes } });
  return (
    <Menu label="View">
      <Field label="Style">
        {(id) => (
          <select
            id={id}
            value={view.styleId}
            onChange={(event) => {
              if (isEditorStyleId(event.target.value))
                onViewChange({
                  styleId: event.target.value,
                  knobs: defaultKnobs(event.target.value),
                });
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
            value={view.detail}
            onChange={(event) =>
              onViewChange({ detail: DETAIL_LEVELS[event.target.selectedIndex] })
            }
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
            onChange={(event) => set({ gridMode: GRID_MODES[event.target.selectedIndex] })}
          >
            {GRID_MODES.map((mode) => (
              <option key={mode}>{mode}</option>
            ))}
          </select>
        )}
      </Field>
      <Slider
        label="Region noise"
        value={knobs.regionNoise}
        max={0.5}
        onChange={(regionNoise) => set({ regionNoise })}
      />
      <Slider
        label="Path relaxation"
        value={knobs.pathRelaxation}
        max={1}
        onChange={(pathRelaxation) => set({ pathRelaxation })}
      />
      <Slider
        label="River meander"
        value={knobs.riverMeander}
        max={0.5}
        onChange={(riverMeander) => set({ riverMeander })}
      />
      <Field label="Seed">
        {(id) => (
          <>
            <input
              id={id}
              type="number"
              value={knobs.seed}
              onChange={(event) => {
                if (Number.isFinite(event.target.valueAsNumber)) {
                  set({ seed: event.target.valueAsNumber });
                }
              }}
            />
            <button
              type="button"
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
