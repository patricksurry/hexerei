import {
  CompletionContext,
  type CompletionSource,
  completionStatus,
} from '@codemirror/autocomplete';
import { EditorView } from '@codemirror/view';
import { render, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { HexmapDiagnostic } from '../lib/diagnostics';
import { YamlEditor } from './yaml-editor';

const SOURCE = 'hexmap: "1.0"\nlayout:\n  orientation: flat-down\nfeatures:\n  - at: "0101"\n';

function setup(props: Partial<Parameters<typeof YamlEditor>[0]> = {}) {
  const onChange = vi.fn();
  const onCursorLine = vi.fn();
  const all = { value: SOURCE, onChange, onCursorLine, diagnostics: [], ...props };
  const result = render(<YamlEditor {...all} />);
  const dom = result.container.querySelector('.cm-editor');
  const view = dom && EditorView.findFromDOM(dom as HTMLElement);
  if (!view) throw new Error('no editor');
  return { ...result, view, onChange, onCursorLine, props: all };
}

describe('YamlEditor', () => {
  it('shows the YAML', () => {
    const { view } = setup();
    expect(view.state.doc.toString()).toBe(SOURCE);
  });

  it('reports edits', () => {
    const { view, onChange } = setup();
    view.dispatch({ changes: { from: 0, insert: '# map\n' } });
    expect(onChange).toHaveBeenLastCalledWith(`# map\n${SOURCE}`);
  });

  it('reports the line the cursor moves to', () => {
    const { view, onCursorLine } = setup();
    view.dispatch({ selection: { anchor: view.state.doc.line(5).from + 3 } });
    expect(onCursorLine).toHaveBeenLastCalledWith(5);
  });

  it('replaces its text when a new map is loaded', () => {
    const { view, rerender, props } = setup();
    rerender(<YamlEditor {...props} value={"hexmap: '2.0'\n"} />);
    expect(view.state.doc.toString()).toBe("hexmap: '2.0'\n");
  });

  it('underlines diagnostics', async () => {
    const diagnostic: HexmapDiagnostic = {
      from: 26,
      to: 35,
      line: 3,
      column: 3,
      severity: 'error',
      message: 'Broken',
    };
    const { container, rerender, props } = setup();
    rerender(<YamlEditor {...props} diagnostics={[diagnostic]} />);
    await waitFor(() => expect(container.querySelector('.cm-lintRange-error')).not.toBeNull());
  });

  it('ignores diagnostics beyond the end of the text', () => {
    const late: HexmapDiagnostic = {
      from: 500,
      to: 600,
      line: 40,
      column: 1,
      severity: 'warning',
      message: 'Stale',
    };
    expect(() => setup({ diagnostics: [late] })).not.toThrow();
  });

  it('jumps the cursor to a requested line', () => {
    const { view, rerender, props, onCursorLine } = setup();
    rerender(<YamlEditor {...props} jumpTo={{ line: 5 }} />);
    expect(view.state.doc.lineAt(view.state.selection.main.head).number).toBe(5);
    expect(onCursorLine).toHaveBeenLastCalledWith(5);
  });

  it('changes only what differs when the text is edited from outside', () => {
    const { view, rerender, props } = setup();
    view.dispatch({ selection: { anchor: 3 } });
    const value = SOURCE.replace('"0101"', '"0101, 0202"');
    rerender(<YamlEditor {...props} value={value} />);
    expect(view.state.doc.toString()).toBe(value);
    expect(view.state.selection.main.head).toBe(3);
  });

  it('jumps to the end of a line and offers completions there', async () => {
    const { view, rerender, props } = setup({ value: `${SOURCE}    terrain: \n` });
    rerender(<YamlEditor {...props} jumpTo={{ line: 6, atEnd: true }} />);
    expect(view.state.selection.main.head).toBe(view.state.doc.line(6).to);
    expect(view.hasFocus).toBe(true);
    await waitFor(() => expect(completionStatus(view.state)).not.toBeNull());
  });

  it('completes from the map and its geometry', () => {
    const geometryOf = vi.fn(() => 'hex' as const);
    const { view } = setup({ value: `${SOURCE}    terrain: `, geometryOf });
    const [source] = view.state.languageDataAt<CompletionSource>('autocomplete', 0);
    const end = view.state.doc.length;
    expect(source(new CompletionContext(view.state, end, true))).toMatchObject({ from: end });
    expect(geometryOf).toHaveBeenCalledWith('0101');
  });
});
