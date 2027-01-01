function Toggle(props: {
  label: string;
  title: string;
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={props.on}
      className={props.on ? 'is-active' : undefined}
      title={props.title}
      onClick={() => props.onChange(!props.on)}
    >
      {props.label}
    </button>
  );
}

/** The controls used all the time while tracing, kept in reach on the map. */
export function StageToolbar(props: {
  /** Opacity of the map over its scan, 0..1, if it has a scan. */
  opacity?: number;
  onOpacityChange: (opacity: number) => void;
  xray: boolean;
  onXrayChange: (on: boolean) => void;
  loudLabels: boolean;
  onLoudLabelsChange: (on: boolean) => void;
}) {
  return (
    <>
      {props.opacity !== undefined && (
        <label className="opacity">
          Scan
          <input
            type="range"
            aria-label="Map opacity"
            min={0}
            max={100}
            value={Math.round(props.opacity * 100)}
            onChange={(event) => props.onOpacityChange(event.target.valueAsNumber / 100)}
          />
          Map
        </label>
      )}
      <Toggle
        label="X-Ray"
        title="Bold outlines, with problems flagged"
        on={props.xray}
        onChange={props.onXrayChange}
      />
      <Toggle
        label="Labels+"
        title="Loud hex labels while editing (L)"
        on={props.loudLabels}
        onChange={props.onLoudLabelsChange}
      />
    </>
  );
}
