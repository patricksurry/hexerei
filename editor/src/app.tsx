import { buildRenderGraph, type DetailLevel, renderSvg } from '@hexmap/renderer';
import { type CSSProperties, type FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { type CompareMode, MapStage } from './components/map-stage';
import { PaneDivider } from './components/pane-divider';
import { StagePills } from './components/stage-pills';
import { TopBar } from './components/top-bar';
import { YamlEditor } from './components/yaml-editor';
import { useDebouncedValue } from './hooks/use-debounced-value';
import { useHexmapDocument } from './hooks/use-hexmap-document';
import { useMapEditing } from './hooks/use-map-editing';
import { useUnderlay } from './hooks/use-underlay';
import type { CalibrationFlow } from './lib/calibration-flow';
import type { HexmapDiagnostic } from './lib/diagnostics';
import { svgToPng } from './lib/export-image';
import { isTypingTarget } from './lib/keys';
import { featureHighlight, parseViewBox } from './lib/map-geometry';
import { SAMPLE_MAPS } from './lib/sample-maps';
import { defaultKnobs, type EditorStyleId, styleFor, XRAY_STYLE_ID } from './lib/styles';
import { downloadFile } from './utils/download';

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
function useFileDrop(onImage: (file: File) => void, onText: (file: File) => void) {
  const handlers = useRef({ onImage, onText });
  handlers.current = { onImage, onText };
  useEffect(() => {
    const onDragOver = (event: DragEvent) => event.preventDefault();
    const onDrop = (event: DragEvent) => {
      const file = event.dataTransfer?.files[0];
      if (!file) return;
      event.preventDefault();
      if (file.type.startsWith('image/')) handlers.current.onImage(file);
      else handlers.current.onText(file);
    };
    document.addEventListener('dragover', onDragOver);
    document.addEventListener('drop', onDrop);
    return () => {
      document.removeEventListener('dragover', onDragOver);
      document.removeEventListener('drop', onDrop);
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

/** Editor v2: the HexMap YAML beside its live rendering, with an optional reference scan. */
export function App() {
  const doc = useHexmapDocument();
  const { analysis, model } = doc;
  const [styleId, setStyleId] = useState<EditorStyleId>('watercolor');
  const [knobs, setKnobs] = useState(() => defaultKnobs('watercolor'));
  const [detail, setDetail] = useState<DetailLevel>('auto');
  const [compare, setCompare] = useState<CompareMode>('opacity');
  const [opacity, setOpacity] = useState(0.6);
  const [stageScale, setStageScale] = useState(1);
  const [loudLabels, setLoudLabels] = useState(false);
  const [message, setMessage] = useState<string>();
  const [yamlHidden, setYamlHidden] = useState(false);
  const [paneWidth, setPaneWidth] = useState(40);
  const renderScale = useDebouncedValue(stageScale, DETAIL_DELAY_MS);

  const graph = useMemo(() => model && buildRenderGraph(model), [model]);
  const underlay = useUnderlay(graph, setMessage);
  useFileDrop(underlay.load, doc.openFile);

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
    yaml: doc.yaml,
    setYaml: doc.setYaml,
    model,
    graph,
    featureLineRanges: analysis.featureLineRanges,
    setMessage,
  });
  const { selected } = editing;
  useStageKeys(editing.clearSelection, () => setLoudLabels((on) => !on));
  const highlight = useMemo(
    () => graph && model && featureHighlight(graph, model.features[selected ?? -1]),
    [graph, model, selected]
  );

  const onStyleChange = (id: EditorStyleId) => {
    setStyleId(id);
    setKnobs(defaultKnobs(id));
  };

  const exportName = `${doc.open.name}-${renderStyleId}`;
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
      <TopBar
        maps={SAMPLE_MAPS}
        mapId={doc.open.id}
        fileName={doc.open.id === '' ? doc.open.name : undefined}
        onMapChange={doc.openSample}
        onOpenYaml={doc.openFile}
        onSaveYaml={() => downloadFile(doc.yaml, `${doc.open.name}.hexmap.yaml`, 'text/yaml')}
        onExportSvg={() => downloadFile(svg, `${exportName}.svg`, 'image/svg+xml')}
        onExportPng={onExportPng}
        styleId={styleId}
        onStyleChange={onStyleChange}
        detail={detail}
        onDetailChange={setDetail}
        knobs={renderKnobs}
        onKnobsChange={setKnobs}
        loudLabels={loudLabels}
        onLoudLabelsChange={setLoudLabels}
        hasUnderlay={underlay.underlay !== undefined}
        calibrated={underlay.underlay?.calibrated ?? false}
        calibrating={flow.step !== 'off'}
        onLoadImage={underlay.load}
        onCalibrate={underlay.toggleCalibration}
        onClearUnderlay={underlay.clear}
        compare={compare}
        onCompareChange={setCompare}
        opacity={opacity}
        onOpacityChange={setOpacity}
        onNudge={underlay.nudge}
        onSaveCalibration={underlay.saveCalibration}
        onLoadCalibration={underlay.loadCalibration}
      />
      <main className="panes">
        <section
          className={`yaml-pane${yamlHidden ? ' is-collapsed' : ''}`}
          style={{ '--pane-width': `${paneWidth}%` } as CSSProperties}
          aria-label="YAML"
        >
          <YamlEditor
            value={doc.yaml}
            onChange={doc.setYaml}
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
