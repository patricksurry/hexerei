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
});
