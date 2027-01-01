import { buildRenderGraph, renderSvg } from '@hexmap/renderer';
import {
  type CSSProperties,
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useDebouncedValue } from '../hooks/use-debounced-value';
import { useFileShortcuts } from '../hooks/use-file-shortcuts';
import { useHexmapDocument } from '../hooks/use-hexmap-document';
import { useMapEditing } from '../hooks/use-map-editing';
import type { SessionApi, SessionChange } from '../hooks/use-session';
import { useUnderlay } from '../hooks/use-underlay';
import type { CalibrationFlow } from '../lib/calibration-flow';
import type { HexmapDiagnostic } from '../lib/diagnostics';
import { svgToPng } from '../lib/export-image';
import { isTypingTarget } from '../lib/keys';
import { droppedFile, type OpenedFile, toOpenedFile } from '../lib/map-files';
import { featureHighlight, parseViewBox } from '../lib/map-geometry';
import { baseNameOf, type MapSession, type ScanState, type ViewSettings } from '../lib/session';
import { defaultKnobs, styleFor, XRAY_STYLE_ID } from '../lib/styles';
import { downloadFile } from '../utils/download';
import { FileMenu } from './file-menu';
import { MapStage } from './map-stage';
import { PaneDivider } from './pane-divider';
import { StagePills } from './stage-pills';
import { TitleBar } from './title-bar';
import { UnderlayMenu } from './underlay-menu';
import { ViewMenu } from './view-menu';
import { YamlEditor } from './yaml-editor';

/** Zooming pauses this long before the level of detail follows it. */
const DETAIL_DELAY_MS = 200;

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

function diagnosticSummary(diagnostics: readonly HexmapDiagnostic[]): string {
  const errors = diagnostics.filter((d) => d.severity === 'error').length;
  const warnings = diagnostics.length - errors;
  if (diagnostics.length === 0) return 'No problems';
  return [errors && plural(errors, 'error'), warnings && plural(warnings, 'warning')]
    .filter(Boolean)
    .join(', ');
}

function calibrationHint(flow: CalibrationFlow): string | undefined {
  if (flow.step !== 'click') return undefined;
  const step = flow.first
    ? 'Step 2/2: Click a second labeled hex near the opposite corner'
    : 'Step 1/2: Click any clearly labeled hex near one corner of the scan';
  return `${flow.error ? `${flow.error}. ` : ''}${step}`;
}

function statusItems(parts: {
  hover?: string;
  selected?: number;
  ms: number;
  diagnostics: readonly HexmapDiagnostic[];
  flow: CalibrationFlow;
  message?: string;
}): string[] {
  return [
    parts.hover,
    parts.selected !== undefined && `Feature ${parts.selected}`,
    `${parts.ms} ms`,
    diagnosticSummary(parts.diagnostics),
    calibrationHint(parts.flow) ?? parts.message,
  ].filter((item): item is string => typeof item === 'string' && item.length > 0);
}

function LabelPrompt(props: {
  flow: Extract<CalibrationFlow, { step: 'label' }>;
  onConfirm: (label: string) => void;
  onCancel: () => void;
}) {
  const { flow } = props;
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    props.onConfirm(String(new FormData(event.currentTarget).get('label') ?? ''));
  };
  return (
    <form className="label-prompt" aria-label="Hex label" onSubmit={onSubmit}>
      <label>
        {flow.first ? 'Step 2/2 · its label' : 'Step 1/2 · its label'}
        <input
          key={`${flow.image.x},${flow.image.y}`}
          name="label"
          defaultValue={flow.suggestedLabel}
          // The prompt opens on the user's click, so its label is ready to retype.
          ref={(input) => input?.select()}
        />
      </label>
      <button type="submit">Confirm</button>
      <button type="button" onClick={props.onCancel}>
        Cancel
      </button>
      {flow.error && <p className="prompt-error">{flow.error}</p>}
    </form>
  );
}

/** Opens images dropped anywhere on the window as the underlay, and other files as YAML. */
function useFileDrop(onImage: (file: File) => void, onText: (file: OpenedFile) => void) {
  const handlers = useRef({ onImage, onText });
  handlers.current = { onImage, onText };
  useEffect(() => {
    const onDragOver = (event: DragEvent) => event.preventDefault();
    const onDrop = (event: DragEvent) => {
      const dropped = event.dataTransfer && droppedFile(event.dataTransfer);
      if (!dropped) return;
      event.preventDefault();
      // Otherwise the YAML editor would also paste the file into the map being replaced.
      event.stopPropagation();
      dropped.then(async ({ file, handle }) => {
        if (file.type.startsWith('image/')) handlers.current.onImage(file);
        else handlers.current.onText(await toOpenedFile(file, handle));
      });
    };
    document.addEventListener('dragover', onDragOver);
    // Captured, so that it comes before the YAML editor's own handler.
    document.addEventListener('drop', onDrop, true);
    return () => {
      document.removeEventListener('dragover', onDragOver);
      document.removeEventListener('drop', onDrop, true);
    };
  }, []);
}

/** Escape ends the selection; L, outside text fields, toggles the loud labels. */
function useStageKeys(onEscape: () => void, onToggleLabels: () => void) {
  const handlers = useRef({ onEscape, onToggleLabels });
  handlers.current = { onEscape, onToggleLabels };
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // Editors and menus use Escape themselves, and say so.
      if (event.defaultPrevented) return;
      if (event.key === 'Escape') handlers.current.onEscape();
      const plain = !(event.metaKey || event.ctrlKey || event.altKey);
      if (event.key.toLowerCase() === 'l' && plain && !isTypingTarget(event.target)) {
        handlers.current.onToggleLabels();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);
}

export interface WorkspaceProps {
  api: SessionApi;
  session: MapSession;
  /** The latest news for the status bar. */
  message?: string;
  setMessage: (message: string | undefined) => void;
}

/** One map's YAML beside its live rendering, with an optional reference scan. */
export function Workspace({ api, session, message, setMessage }: WorkspaceProps) {
  const { update: updateSession } = api;
  const { id } = session;
  // Late changes, such as a calibration still being read, must not reach the next map.
  const update = useCallback(
    (change: SessionChange) => updateSession(change, id),
    [updateSession, id]
  );
  const { styleId, knobs, detail, compare, opacity } = session.view;
  const { analysis, model } = useHexmapDocument(session.draft);
  const setView = (changes: Partial<ViewSettings>) =>
    update(({ view }) => ({ view: { ...view, ...changes } }));
  const setScan = useCallback(
    (next: (scan: ScanState | undefined) => ScanState | undefined) =>
      update(({ scan }) => ({ scan: next(scan) })),
    [update]
  );
  const [stageScale, setStageScale] = useState(1);
  const [loudLabels, setLoudLabels] = useState(false);
  const [yamlHidden, setYamlHidden] = useState(false);
  const [paneWidth, setPaneWidth] = useState(40);
  const renderScale = useDebouncedValue(stageScale, DETAIL_DELAY_MS);

  const graph = useMemo(() => model && buildRenderGraph(model), [model]);
  const underlay = useUnderlay(graph, session.scan, setScan, setMessage);
  useFileDrop(underlay.load, api.openFile);

  // Comparing in X-ray mode borrows the audit style, leaving the chosen style as it was.
  const xrayForced = underlay.underlay !== undefined && compare === 'xray';
  const renderStyleId = xrayForced ? XRAY_STYLE_ID : styleId;
  const renderKnobs = useMemo(
    () => (xrayForced ? defaultKnobs(XRAY_STYLE_ID) : knobs),
    [xrayForced, knobs]
  );
  const style = useMemo(() => styleFor(renderStyleId, renderKnobs), [renderStyleId, renderKnobs]);
  const { svg, ms } = useMemo(() => {
    if (!graph) return { svg: '', ms: 0 };
    const start = performance.now();
    const markup = renderSvg(graph, style, { detail, renderedHexPx: graph.hexSize * renderScale });
    return { svg: markup, ms: Math.round(performance.now() - start) };
  }, [graph, style, detail, renderScale]);

  const editing = useMapEditing({
    yaml: session.draft,
    setYaml: (draft) => update({ draft }),
    model,
    graph,
    featureLineRanges: analysis.featureLineRanges,
    setMessage,
  });
  const { selected } = editing;
  useStageKeys(editing.clearSelection, () => setLoudLabels((on) => !on));
  useFileShortcuts((command) => {
    if (command === 'open') api.open();
    else if (command === 'save') api.save();
    else api.saveAs();
  });
  const highlight = useMemo(
    () => graph && model && featureHighlight(graph, model.features[selected ?? -1]),
    [graph, model, selected]
  );

  const exportName = `${baseNameOf(session.name)}-${renderStyleId}`;
  const onExportPng = () => {
    const sheet = parseViewBox(svg);
    if (!sheet) return;
    svgToPng(svg, { width: sheet.maxX - sheet.minX, height: sheet.maxY - sheet.minY })
      .then((blob) => downloadFile(blob, `${exportName}.png`, 'image/png'))
      .catch((error: unknown) => setMessage(`PNG export failed: ${String(error)}`));
  };

  const { flow } = underlay;
  const status = statusItems({
    hover: editing.hover,
    selected,
    ms,
    diagnostics: analysis.diagnostics,
    flow,
    message,
  });

  return (
    <div className="app">
      <TitleBar session={session}>
        <FileMenu
          api={api}
          session={session}
          onExportSvg={() => downloadFile(svg, `${exportName}.svg`, 'image/svg+xml')}
          onExportPng={onExportPng}
        />
        <ViewMenu
          view={session.view}
          knobs={renderKnobs}
          onViewChange={setView}
          loudLabels={loudLabels}
          onLoudLabelsChange={setLoudLabels}
        />
        <UnderlayMenu
          hasUnderlay={session.scan !== undefined}
          calibrated={session.scan?.calibrated ?? false}
          onLoadImage={underlay.load}
          onCalibrate={underlay.toggleCalibration}
          onClear={underlay.clear}
          compare={compare}
          onCompareChange={(next) => setView({ compare: next })}
          opacity={opacity}
          onOpacityChange={(next) => setView({ opacity: next })}
          onNudge={underlay.nudge}
          onSaveCalibration={underlay.saveCalibration}
          onLoadCalibration={underlay.loadCalibration}
        />
      </TitleBar>
      <main className="panes">
        <section
          className={`yaml-pane${yamlHidden ? ' is-collapsed' : ''}`}
          style={{ '--pane-width': `${paneWidth}%` } as CSSProperties}
          aria-label="YAML"
        >
          <YamlEditor
            value={session.draft}
            onChange={(draft) => update({ draft })}
            diagnostics={analysis.diagnostics}
            onCursorLine={editing.onCursorLine}
            jumpTo={editing.jumpTo}
            geometryOf={editing.geometryOf}
          />
        </section>
        <PaneDivider
          width={paneWidth}
          onWidthChange={setPaneWidth}
          hidden={yamlHidden}
          onHiddenChange={setYamlHidden}
        />
        <section className="stage-pane" aria-label="Map">
          {graph && highlight ? (
            <MapStage
              svg={svg}
              graph={graph}
              highlight={highlight}
              loudLabels={loudLabels}
              underlay={underlay.underlay}
              compare={compare}
              opacity={opacity}
              calibrating={flow.step !== 'off'}
              calibrationMarks={underlay.marks}
              onHover={editing.setHoverPoint}
              onMapClick={editing.onMapClick}
              onScanClick={underlay.scanClick}
              onScaleChange={setStageScale}
              onUnderlayLoad={underlay.onImageLoad}
            />
          ) : (
            <p className="empty-stage">Fix the errors in the YAML to see the map.</p>
          )}
          {graph && flow.step === 'off' && (
            <StagePills
              selected={selected}
              pick={editing.pick}
              nameOf={editing.nameOf}
              onChoose={editing.choose}
              onNewFeature={() => editing.startFeature('')}
            />
          )}
          {flow.step === 'label' && (
            <LabelPrompt flow={flow} onConfirm={underlay.confirm} onCancel={underlay.cancel} />
          )}
          <footer className="status-bar" role="status" aria-label="Map status">
            {status.map((item) => (
              <span key={item}>{item}</span>
            ))}
          </footer>
        </section>
      </main>
    </div>
  );
}
