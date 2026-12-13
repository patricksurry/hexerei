import { MapModel } from '@hexmap/canvas';
import {
  buildRenderGraph,
  type DetailLevel,
  type GridMode,
  type RenderGraph,
  renderSvg,
  STYLE_PACKS,
} from '@hexmap/renderer';
import battleForMoscow from '../../maps/definitions/battle-for-moscow.hexmap.yaml?raw';
import russianCampaign from '../../maps/definitions/russian-campaign.hexmap.yaml?raw';
import { defaultSettings, exportScale, isStyleId, styleFor } from './playground.js';
import './playground.css';

const MAPS: Record<string, { name: string; yaml: string }> = {
  'battle-for-moscow': { name: 'Battle for Moscow', yaml: battleForMoscow },
  'russian-campaign': { name: 'The Russian Campaign', yaml: russianCampaign },
};

const DETAIL_LEVELS: DetailLevel[] = ['auto', 'overview', 'operational', 'tactical'];
const GRID_MODES: GridMode[] = ['full', 'ticks', 'dots', 'none'];

function byId<T extends HTMLElement>(id: string, type: new () => T): T {
  const found = document.getElementById(id);
  if (!(found instanceof type)) throw new Error(`Missing #${id}`);
  return found;
}

const stage = byId('stage', HTMLElement);
const status = byId('status', HTMLElement);
const mapSelect = byId('map', HTMLSelectElement);
const styleSelect = byId('style', HTMLSelectElement);
const detailSelect = byId('detail', HTMLSelectElement);
const gridSelect = byId('grid-mode', HTMLSelectElement);
const sliders = {
  regionNoise: byId('region-noise', HTMLInputElement),
  pathRelaxation: byId('path-relaxation', HTMLInputElement),
  riverMeander: byId('river-meander', HTMLInputElement),
  gridOpacity: byId('grid-opacity', HTMLInputElement),
};
const seedInput = byId('seed', HTMLInputElement);

let settings = defaultSettings('watercolor');
let graph = loadGraph(Object.keys(MAPS)[0]);
let svg = '';

function loadGraph(mapId: string): RenderGraph {
  return buildRenderGraph(MapModel.load(MAPS[mapId].yaml));
}

// --- Rendering --------------------------------------------------------------

/** Approximate size of a hex on screen, which decides the level of detail in 'auto'. */
function renderedHexPx({ hexSize, bounds }: RenderGraph): number {
  const scale = Math.min(
    stage.clientWidth / (bounds.maxX - bounds.minX),
    stage.clientHeight / (bounds.maxY - bounds.minY)
  );
  return hexSize * scale;
}

function render(): void {
  const start = performance.now();
  svg = renderSvg(graph, styleFor(settings), {
    detail: settings.detail,
    renderedHexPx: renderedHexPx(graph),
  });
  const milliseconds = Math.round(performance.now() - start);
  // renderSvg escapes all text and attributes that come from the map.
  stage.innerHTML = svg;
  status.textContent = `${milliseconds} ms · ${Math.round(svg.length / 1024)} KB`;
}

let isRenderPending = false;

/** Renders at most once per frame, however fast a slider moves. */
function scheduleRender(): void {
  if (isRenderPending) return;
  isRenderPending = true;
  requestAnimationFrame(() => {
    isRenderPending = false;
    render();
  });
}

// --- Controls ---------------------------------------------------------------

function fillSelect(select: HTMLSelectElement, options: [value: string, text: string][]): void {
  select.replaceChildren(...options.map(([value, text]) => new Option(text, value)));
}

function showSliderValue(slider: HTMLInputElement): void {
  const output = document.querySelector(`output[for=${slider.id}]`);
  if (output) output.textContent = slider.valueAsNumber.toFixed(2);
}

/** Makes the controls reflect the settings, e.g. after choosing another style. */
function showSettings(): void {
  styleSelect.value = settings.styleId;
  detailSelect.value = settings.detail;
  gridSelect.value = settings.gridMode;
  seedInput.valueAsNumber = settings.seed;
  for (const name of Object.keys(sliders) as (keyof typeof sliders)[]) {
    sliders[name].valueAsNumber = settings[name];
    showSliderValue(sliders[name]);
  }
}

function setSeed(seed: number): void {
  if (!Number.isFinite(seed)) return;
  settings.seed = seed;
  scheduleRender();
}

function connectControls(): void {
  mapSelect.addEventListener('change', () => {
    graph = loadGraph(mapSelect.value);
    scheduleRender();
  });
  styleSelect.addEventListener('change', () => {
    if (!isStyleId(styleSelect.value)) return;
    settings = { ...defaultSettings(styleSelect.value), detail: settings.detail };
    showSettings();
    scheduleRender();
  });
  detailSelect.addEventListener('change', () => {
    settings.detail = DETAIL_LEVELS[detailSelect.selectedIndex];
    scheduleRender();
  });
  gridSelect.addEventListener('change', () => {
    settings.gridMode = GRID_MODES[gridSelect.selectedIndex];
    scheduleRender();
  });
  for (const name of Object.keys(sliders) as (keyof typeof sliders)[]) {
    const slider = sliders[name];
    slider.addEventListener('input', () => {
      settings[name] = slider.valueAsNumber;
      showSliderValue(slider);
      scheduleRender();
    });
  }
  seedInput.addEventListener('input', () => setSeed(seedInput.valueAsNumber));
  byId('randomize', HTMLButtonElement).addEventListener('click', () => {
    seedInput.valueAsNumber = Math.floor(Math.random() * 10000);
    setSeed(seedInput.valueAsNumber);
  });
  byId('download-svg', HTMLButtonElement).addEventListener('click', downloadSvg);
  byId('download-png', HTMLButtonElement).addEventListener('click', () => {
    downloadPng().catch((error: unknown) => {
      status.textContent = `PNG export failed: ${String(error)}`;
    });
  });
  new ResizeObserver(() => {
    if (settings.detail === 'auto') scheduleRender();
  }).observe(stage);
}

// --- Export -----------------------------------------------------------------

function download(blob: Blob, extension: string): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `${mapSelect.value}-${settings.styleId}.${extension}`;
  link.click();
  // Give the browser time to start the download before the data goes away.
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

function svgBlob(): Blob {
  return new Blob([svg], { type: 'image/svg+xml' });
}

function downloadSvg(): void {
  download(svgBlob(), 'svg');
}

async function downloadPng(): Promise<void> {
  const url = URL.createObjectURL(svgBlob());
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = exportScale(image.naturalWidth, image.naturalHeight);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(image.naturalWidth * scale);
    canvas.height = Math.round(image.naturalHeight * scale);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('no 2D canvas available');
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('the image is too large');
    download(blob, 'png');
  } finally {
    URL.revokeObjectURL(url);
  }
}

// ----------------------------------------------------------------------------

fillSelect(
  mapSelect,
  Object.entries(MAPS).map(([id, { name }]) => [id, name])
);
fillSelect(
  styleSelect,
  Object.values(STYLE_PACKS).map(({ id, name }) => [id, name])
);
fillSelect(
  detailSelect,
  DETAIL_LEVELS.map((level) => [level, level])
);
fillSelect(
  gridSelect,
  GRID_MODES.map((mode) => [mode, mode])
);
showSettings();
connectControls();
render();
