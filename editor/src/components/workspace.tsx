import { type BuiltInStyleId, buildRenderGraph, renderSvg } from '@hexmap/renderer';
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
import { useMapExtension } from '../hooks/use-map-extension';
import type { SessionApi, SessionChange } from '../hooks/use-session';
import { useUnderlay } from '../hooks/use-underlay';
import type { CalibrationFlow } from '../lib/calibration-flow';
import type { HexmapDiagnostic } from '../lib/diagnostics';
import { svgToPng } from '../lib/export-image';
import { isTypingTarget } from '../lib/keys';
import { writeStyle, writeUnderlay } from '../lib/map-extension';
import { droppedFile, type OpenedFile, toOpenedFile } from '../lib/map-files';
import { featureHighlight, parseViewBox } from '../lib/map-geometry';
import { baseNameOf, type MapSession, type ViewSettings } from '../lib/session';
import {
  defaultKnobs,
  type EditorStyleId,
  type StyleKnobs,
  styleFor,
  XRAY_STYLE_ID,
} from '../lib/styles';
import { simplifyPaths } from '../lib/yaml-mutations';
import { downloadFile } from '../utils/download';
import { FileButton } from './controls';
import { EditMenu } from './edit-menu';
import { FileMenu } from './file-menu';
import { MapStage } from './map-stage';
import { PaneDivider } from './pane-divider';
import { StagePills } from './stage-pills';
import { StageToolbar } from './stage-toolbar';
import { TitleBar } from './title-bar';
import { UnderlayMenu } from './underlay-menu';
import { ViewMenu } from './view-menu';
import { YamlEditor } from './yaml-editor';

/** Zooming pauses this long before the level of detail follows it. */
const DETAIL_DELAY_MS = 200;
/** The style of a map that names none. */
const DEFAULT_PACK: BuiltInStyleId = 'watercolor';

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
  const { xray, detail, opacity } = session.view;
  const extension = useMapExtension(session.draft);
  const { editable } = extension;
  const packId = extension.style.pack ?? DEFAULT_PACK;
  const knobs = useMemo(
    () => ({ ...defaultKnobs(packId), ...extension.style.knobs }),
    [packId, extension.style]
  );
  // A slider on the move. Its preview is of this draft only, so that typing ends it.
  const [preview, setPreview] = useState<{ draft: string; knobs: Partial<StyleKnobs> }>();
  const { analysis, model } = useHexmapDocument(session.draft);
  const setView = (changes: Partial<ViewSettings>) =>
    update(({ view }) => ({ view: { ...view, ...changes } }));
  /** Makes an edit to the extension block, if it can be made; says so if not. */
  const write = (edit: (draft: string) => string | undefined): boolean => {
    let written: string | undefined;
    update(({ draft }) => {
      written = edit(draft);
      return written === undefined ? {} : { draft: written };
    });
    if (written === undefined) {
      setMessage('Could not write to extensions.hexerei; check the extensions in the YAML');
    }
    return written !== undefined;
  };
  const setStyle = (pack: BuiltInStyleId, next: StyleKnobs) => {
    setPreview(undefined);
    write((draft) => writeStyle(draft, pack, next));
  };
  const onStyleChange = (next: EditorStyleId) => {
    setView({ xray: next === XRAY_STYLE_ID });
    if (next !== XRAY_STYLE_ID && next !== packId) setStyle(next, defaultKnobs(next));
  };
  const [stageScale, setStageScale] = useState(1);
  const [loudLabels, setLoudLabels] = useState(false);
  const [yamlHidden, setYamlHidden] = useState(false);
  const [paneWidth, setPaneWidth] = useState(40);
  const renderScale = useDebouncedValue(stageScale, DETAIL_DELAY_MS);

  const graph = useMemo(() => model && buildRenderGraph(model), [model]);
  const underlay = useUnderlay({
    graph,
    scan: session.scan,
    setScan: (scan) => update({ scan }),
    hint: extension.underlay,
    setHint: (hint) => write((draft) => writeUnderlay(draft, hint)),
    editable,
    report: setMessage,
  });
  useFileDrop(underlay.load, api.openFile);

  // X-Ray leaves the map's own style as it was.
  const renderStyleId = xray ? XRAY_STYLE_ID : packId;
  const moving = preview?.draft === session.draft ? preview.knobs : undefined;
  const renderKnobs = useMemo(
    () => (xray ? defaultKnobs(XRAY_STYLE_ID) : { ...knobs, ...moving }),
    [xray, moving, knobs]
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

  const onSimplifyPaths = () => {
    if (!model) return;
    const { source, count } = simplifyPaths(session.draft, model);
    if (count > 0) update({ draft: source });
    setMessage(count > 0 ? `Simplified ${plural(count, 'path')}` : 'No paths to shorten');
  };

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
        <EditMenu
          editable={editable && analysis.model !== null}
          onSimplifyPaths={onSimplifyPaths}
        />
        <ViewMenu
          styleId={renderStyleId}
          onStyleChange={onStyleChange}
          knobs={renderKnobs}
          onKnobsPreview={(changes) =>
            setPreview(changes && { draft: session.draft, knobs: changes })
          }
          onKnobsChange={(changes) => setStyle(packId, { ...knobs, ...changes })}
          editable={editable}
          detail={detail}
          onDetailChange={(next) => setView({ detail: next })}
        />
        <UnderlayMenu
          hasUnderlay={underlay.hasScan}
          canClear={underlay.hasScan || underlay.missing !== undefined}
          calibrated={underlay.calibrated}
          onLoadImage={underlay.load}
          onCalibrate={underlay.toggleCalibration}
          onClear={underlay.clear}
          onNudge={underlay.nudge}
          editable={editable}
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
              opacity={opacity}
              calibrating={flow.step !== 'off'}
              calibrationMarks={underlay.marks}
              onHover={editing.setHoverPoint}
              onMapClick={editing.onMapClick}
              onScanClick={underlay.scanClick}
              onScaleChange={setStageScale}
              onUnderlayLoad={underlay.onImageLoad}
              toolbar={
                <StageToolbar
                  opacity={underlay.underlay && opacity}
                  onOpacityChange={(next) => setView({ opacity: next })}
                  xray={xray}
                  onXrayChange={(next) => setView({ xray: next })}
                  loudLabels={loudLabels}
                  onLoudLabelsChange={setLoudLabels}
                />
              }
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
          {underlay.missing !== undefined && (
            <div className="missing-scan">
              <div className="stage-pill">
                <span>{`This map's scan is ${underlay.missing}`}</span>
                <FileButton
                  label="Load it…"
                  accept="image/*"
                  disabled={!editable}
                  onFile={underlay.load}
                />
              </div>
            </div>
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
