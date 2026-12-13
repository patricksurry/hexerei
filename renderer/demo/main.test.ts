// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';

const control = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const stage = () => control('stage').innerHTML;

/** Changes a control like a user would, and waits for the playground to redraw. */
async function change(id: string, value: string, event: 'input' | 'change') {
  const before = stage();
  control<HTMLInputElement>(id).value = value;
  control(id).dispatchEvent(new Event(event));
  await vi.waitFor(() => expect(stage()).not.toBe(before));
}

describe('playground', () => {
  beforeAll(async () => {
    const html = readFileSync(join(__dirname, 'index.html'), 'utf-8');
    document.body.innerHTML = new DOMParser().parseFromString(html, 'text/html').body.innerHTML;
    // jsdom has no layout, so give the stage a size and leave out resizing.
    Object.defineProperty(control('stage'), 'clientWidth', { value: 1200 });
    Object.defineProperty(control('stage'), 'clientHeight', { value: 900 });
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
      }
    );
    await import('./main.js');
  });

  it('opens with a map, and reports how long it took', () => {
    expect(stage()).toContain('BATTLE FOR MOSCOW');
    expect(control('status').textContent).toMatch(/^\d+ ms · \d+ KB$/);
  });

  it('offers both maps, three styles and every detail level and grid mode', () => {
    const texts = (id: string) =>
      [...control<HTMLSelectElement>(id).options].map((option) => option.text);
    expect(texts('map')).toEqual(['Battle for Moscow', 'The Russian Campaign']);
    expect(texts('style')).toEqual([
      'Watercolor & Ink',
      '19th-Century Topographic',
      'Classic Operational',
    ]);
    expect(texts('detail')).toEqual(['auto', 'overview', 'operational', 'tactical']);
    expect(texts('grid-mode')).toEqual(['full', 'ticks', 'dots', 'none']);
  });

  it.each([
    ['detail', 'overview', 'change'],
    ['detail', 'tactical', 'change'],
    ['region-noise', '0.3', 'input'],
    ['path-relaxation', '0', 'input'],
    ['river-meander', '0', 'input'],
    ['grid-mode', 'dots', 'change'],
    ['grid-opacity', '1', 'input'],
    ['seed', '1234', 'input'],
  ] as const)('redraws when %s becomes %s', async (id, value, event) => {
    await change(id, value, event);
    const output = document.querySelector(`output[for=${id}]`);
    if (output) expect(output.textContent).toBe(Number(value).toFixed(2));
  });

  it('randomizes the seed', async () => {
    const before = stage();
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    control('randomize').click();
    await vi.waitFor(() => expect(stage()).not.toBe(before));
    expect(control<HTMLInputElement>('seed').value).toBe('5000');
  });

  it('resets the knobs to those of a newly chosen style, keeping the detail level', async () => {
    await change('style', 'topographic', 'change');
    expect(control<HTMLInputElement>('region-noise').value).toBe('0.15');
    expect(control<HTMLSelectElement>('grid-mode').value).toBe('ticks');
    expect(control<HTMLSelectElement>('detail').value).toBe('tactical');
  });

  it('switches maps', async () => {
    await change('map', 'russian-campaign', 'change');
    expect(stage()).toContain('THE RUSSIAN CAMPAIGN');
  });

  it('downloads what is on the stage as an SVG file', () => {
    const blobs: Blob[] = [];
    URL.createObjectURL = (blob) => `blob:${blobs.push(blob as Blob)}`;
    URL.revokeObjectURL = () => undefined;
    const names: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement
    ) {
      names.push(this.download);
    });
    control('download-svg').click();
    expect(names).toEqual(['russian-campaign-topographic.svg']);
    expect(blobs[0].type).toBe('image/svg+xml');
    expect(blobs[0].size).toBeGreaterThan(100_000);
  });
});
