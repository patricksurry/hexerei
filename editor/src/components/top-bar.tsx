import type { DetailLevel, GridMode } from '@hexmap/renderer';
import { type ChangeEvent, type ReactNode, useId } from 'react';
import type { CalibrationNudge } from '../lib/calibration';
import { EDITOR_STYLES, type EditorStyleId, isEditorStyleId, type StyleKnobs } from '../lib/styles';
import type { CompareMode } from './map-stage';

const DETAIL_LEVELS: readonly DetailLevel[] = ['auto', 'overview', 'operational', 'tactical'];
const GRID_MODES: readonly GridMode[] = ['full', 'ticks', 'dots', 'none'];
const COMPARE_MODES: readonly [CompareMode, string][] = [
  ['opacity', 'Opacity'],
  ['swipe', 'Swipe'],
  ['xray', 'X-Ray'],
];
const SEED_RANGE = 10_000;

const NUDGES: readonly [label: string, glyph: string, nudge: CalibrationNudge][] = [
  ['Nudge left', '←', { dx: -1 }],
  ['Nudge right', '→', { dx: 1 }],
  ['Nudge up', '↑', { dy: -1 }],
  ['Nudge down', '↓', { dy: 1 }],
  ['Rotate counterclockwise', '⟲', { dRotationDeg: -0.1 }],
  ['Rotate clockwise', '⟳', { dRotationDeg: 0.1 }],
  ['Shrink scan', '−', { dScale: -0.001 }],
  ['Enlarge scan', '+', { dScale: 0.001 }],
];

export interface TopBarProps {
  maps: readonly { id: string; name: string }[];
  mapId: string;
  /** Name of a map opened from a file, which is not one of `maps`. */
  fileName?: string;
  onMapChange: (id: string) => void;
  onOpenYaml: (file: File) => void;
  onSaveYaml: () => void;
  onExportSvg: () => void;
  onExportPng: () => void;

  styleId: EditorStyleId;
  onStyleChange: (id: EditorStyleId) => void;
  detail: DetailLevel;
  onDetailChange: (detail: DetailLevel) => void;
  knobs: StyleKnobs;
  onKnobsChange: (knobs: StyleKnobs) => void;
  /** Bold coordinate pills over the map while editing (never exported). */
  loudLabels: boolean;
  onLoudLabelsChange: (on: boolean) => void;

  hasUnderlay: boolean;
  calibrated: boolean;
  calibrating: boolean;
  onLoadImage: (file: File) => void;
  onCalibrate: () => void;
  onClearUnderlay: () => void;
  compare: CompareMode;
  onCompareChange: (mode: CompareMode) => void;
  opacity: number;
  onOpacityChange: (opacity: number) => void;
  onNudge: (nudge: CalibrationNudge) => void;
  onSaveCalibration: () => void;
  onLoadCalibration: (file: File) => void;
}

function FileButton(props: { label: string; accept: string; onFile: (file: File) => void }) {
  const onChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) props.onFile(file);
    event.target.value = '';
  };
  return (
    <label className="button">
      {props.label}
      <input type="file" className="visually-hidden" accept={props.accept} onChange={onChange} />
    </label>
  );
}

/** A labelled control; `children` receives the ID the label points at. */
function Field(props: { label: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{props.label}</label>
      {props.children(id)}
    </div>
  );
}

function Slider(props: {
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

function KnobsPopover({ knobs, onKnobsChange }: Pick<TopBarProps, 'knobs' | 'onKnobsChange'>) {
  const set = (changes: Partial<StyleKnobs>) => onKnobsChange({ ...knobs, ...changes });
  return (
    <details className="knobs">
      <summary>Knobs</summary>
      <div className="knobs-panel">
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
      </div>
    </details>
  );
}

function UnderlayControls(props: TopBarProps) {
  if (!props.hasUnderlay) {
    return <FileButton label="Load image" accept="image/*" onFile={props.onLoadImage} />;
  }
  return (
    <>
      <button
        type="button"
        aria-pressed={props.calibrating}
        className={props.calibrating ? 'is-active' : undefined}
        onClick={props.onCalibrate}
      >
        Calibrate (2-point)
      </button>
      <fieldset className="segmented">
        <legend className="visually-hidden">Compare</legend>
        {COMPARE_MODES.map(([mode, label]) => (
          <label key={mode}>
            <input
              type="radio"
              name="compare"
              value={mode}
              checked={props.compare === mode}
              onChange={() => props.onCompareChange(mode)}
            />
            <span>{label}</span>
          </label>
        ))}
      </fieldset>
      {props.compare === 'opacity' && (
        <input
          type="range"
          aria-label="Map opacity"
          min={0}
          max={100}
          value={Math.round(props.opacity * 100)}
          onChange={(event) => props.onOpacityChange(event.target.valueAsNumber / 100)}
        />
      )}
      <details className="knobs">
        <summary>Fine-tune</summary>
        <div className="knobs-panel nudges">
          {props.calibrated &&
            NUDGES.map(([label, glyph, nudge]) => (
              <button
                key={label}
                type="button"
                aria-label={label}
                title={label}
                onClick={() => props.onNudge(nudge)}
              >
                {glyph}
              </button>
            ))}
          {props.calibrated && (
            <button type="button" onClick={props.onSaveCalibration}>
              Save calibration
            </button>
          )}
          <FileButton
            label="Load calibration"
            accept=".json,application/json"
            onFile={props.onLoadCalibration}
          />
        </div>
      </details>
      <button type="button" onClick={props.onClearUnderlay}>
        Clear underlay
      </button>
    </>
  );
}

/** File, view and underlay controls above the panes. */
export function TopBar(props: TopBarProps) {
  return (
    <header className="top-bar">
      <fieldset className="group">
        <legend className="visually-hidden">File</legend>
        <span className="wordmark">hexerei</span>
        <Field label="Map">
          {(id) => (
            <select
              id={id}
              value={props.mapId}
              onChange={(event) => props.onMapChange(event.target.value)}
            >
              {props.maps.map((map) => (
                <option key={map.id} value={map.id}>
                  {map.name}
                </option>
              ))}
              {props.fileName && <option value="">{props.fileName}</option>}
            </select>
          )}
        </Field>
        <FileButton label="Open YAML" accept=".yaml,.yml" onFile={props.onOpenYaml} />
        <button type="button" onClick={props.onSaveYaml}>
          Save YAML
        </button>
        <button type="button" onClick={props.onExportSvg}>
          Export SVG
        </button>
        <button type="button" onClick={props.onExportPng}>
          Export PNG
        </button>
      </fieldset>
      <fieldset className="group">
        <legend className="visually-hidden">View</legend>
        <Field label="Style">
          {(id) => (
            <select
              id={id}
              value={props.styleId}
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
              value={props.knobs.gridMode}
              onChange={(event) =>
                props.onKnobsChange({
                  ...props.knobs,
                  gridMode: GRID_MODES[event.target.selectedIndex],
                })
              }
            >
              {GRID_MODES.map((mode) => (
                <option key={mode}>{mode}</option>
              ))}
            </select>
          )}
        </Field>
        <KnobsPopover knobs={props.knobs} onKnobsChange={props.onKnobsChange} />
        <button
          type="button"
          aria-pressed={props.loudLabels}
          className={props.loudLabels ? 'is-active' : undefined}
          title="Loud hex labels while editing (L)"
          onClick={() => props.onLoudLabelsChange(!props.loudLabels)}
        >
          Labels+
        </button>
      </fieldset>
      <fieldset className="group">
        <legend className="visually-hidden">Underlay</legend>
        <UnderlayControls {...props} />
      </fieldset>
    </header>
  );
}
