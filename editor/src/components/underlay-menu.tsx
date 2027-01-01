import type { CalibrationNudge } from '../lib/calibration';
import { FileButton } from './controls';
import type { CompareMode } from './map-stage';
import { Menu, MenuItem } from './menu';

const COMPARE_MODES: readonly [CompareMode, string][] = [
  ['opacity', 'Opacity'],
  ['swipe', 'Swipe'],
  ['xray', 'X-Ray'],
];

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

export interface UnderlayMenuProps {
  hasUnderlay: boolean;
  /** Whether there is a scan, or the map names one. */
  canClear: boolean;
  calibrated: boolean;
  onLoadImage: (file: File) => void;
  onCalibrate: () => void;
  onClear: () => void;
  compare: CompareMode;
  onCompareChange: (mode: CompareMode) => void;
  opacity: number;
  onOpacityChange: (opacity: number) => void;
  onNudge: (nudge: CalibrationNudge) => void;
  /** False while the YAML, which says where the scan lies, is broken. */
  editable: boolean;
}

function ScanControls(props: UnderlayMenuProps) {
  return (
    <>
      <MenuItem
        label="Calibrate (2-point)"
        disabled={!props.editable}
        onSelect={props.onCalibrate}
      />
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
      {props.calibrated && (
        <div className="nudges">
          {NUDGES.map(([label, glyph, nudge]) => (
            <button
              key={label}
              type="button"
              aria-label={label}
              title={label}
              disabled={!props.editable}
              onClick={() => props.onNudge(nudge)}
            >
              {glyph}
            </button>
          ))}
        </div>
      )}
    </>
  );
}

/** The reference scan under the map. */
export function UnderlayMenu(props: UnderlayMenuProps) {
  return (
    <Menu label="Underlay">
      <FileButton
        label="Load Image…"
        accept="image/*"
        disabled={!props.editable}
        onFile={props.onLoadImage}
      />
      {props.hasUnderlay && <ScanControls {...props} />}
      {props.canClear && (
        <>
          <hr />
          <MenuItem label="Clear" disabled={!props.editable} onSelect={props.onClear} />
        </>
      )}
    </Menu>
  );
}
