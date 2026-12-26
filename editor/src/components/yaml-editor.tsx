import { yaml } from '@codemirror/lang-yaml';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { type Diagnostic, lintGutter, setDiagnostics } from '@codemirror/lint';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { basicSetup } from 'codemirror';
import { useEffect, useRef } from 'react';
import type { HexmapDiagnostic } from '../lib/diagnostics';

export interface YamlEditorProps {
  value: string;
  onChange: (value: string) => void;
  diagnostics: readonly HexmapDiagnostic[];
  /** The 1-based line of the cursor, whenever it moves. */
  onCursorLine: (line: number) => void;
  /** A line to move the cursor to; pass a new object to jump again to the same line. */
  jumpTo?: { line: number };
}

const inkTheme = EditorView.theme(
  {
    '&': { height: '100%', color: '#d9e2ea', backgroundColor: 'var(--ink)' },
    '.cm-content': { fontFamily: 'var(--font-code)', caretColor: '#f5c518' },
    '.cm-scroller': { fontFamily: 'var(--font-code)', lineHeight: '1.55' },
    '.cm-gutters': { backgroundColor: 'var(--ink)', color: '#5f7286', border: 'none' },
    '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: 'rgba(245, 197, 24, 0.09)' },
    '&.cm-focused .cm-cursor': { borderLeftColor: '#f5c518' },
    '&.cm-focused .cm-selectionBackground, .cm-selectionBackground': {
      backgroundColor: 'rgba(120, 160, 200, 0.3)',
    },
  },
  { dark: true }
);

const inkHighlight = HighlightStyle.define([
  { tag: [tags.propertyName, tags.definition(tags.propertyName)], color: '#8ec5e8' },
  { tag: [tags.string, tags.special(tags.string)], color: '#e9d79a' },
  { tag: [tags.number, tags.bool, tags.null], color: '#f0a37a' },
  { tag: tags.comment, color: '#6d8296', fontStyle: 'italic' },
  { tag: [tags.punctuation, tags.separator, tags.squareBracket, tags.brace], color: '#8fa2b4' },
  { tag: [tags.keyword, tags.typeName, tags.labelName], color: '#c9a6f0' },
]);

/** Diagnostics clamped to the text, which may have changed since they were computed. */
function toCodeMirror(diagnostics: readonly HexmapDiagnostic[], length: number): Diagnostic[] {
  return diagnostics
    .filter((d) => d.from <= length)
    .map(({ from, to, severity, message }) => ({
      from,
      to: Math.min(Math.max(from, to), length),
      severity,
      message,
    }));
}

/** CodeMirror 6 editor for the `.hexmap.yaml` source, with live diagnostics. */
export function YamlEditor({
  value,
  onChange,
  diagnostics,
  onCursorLine,
  jumpTo,
}: YamlEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const callbacks = useRef({ onChange, onCursorLine });
  callbacks.current = { onChange, onCursorLine };
  // The editor is created once with the first text; later text arrives through an effect.
  const initialValue = useRef(value);

  useEffect(() => {
    const editor = new EditorView({
      parent: host.current as HTMLDivElement,
      state: EditorState.create({
        doc: initialValue.current,
        extensions: [
          basicSetup,
          yaml(),
          lintGutter(),
          inkTheme,
          syntaxHighlighting(inkHighlight),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) callbacks.current.onChange(update.state.doc.toString());
            if (update.selectionSet || update.docChanged) {
              const { head } = update.state.selection.main;
              callbacks.current.onCursorLine(update.state.doc.lineAt(head).number);
            }
          }),
        ],
      }),
    });
    view.current = editor;
    return () => editor.destroy();
  }, []);

  useEffect(() => {
    const editor = view.current;
    if (!editor || editor.state.doc.toString() === value) return;
    editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: value } });
  }, [value]);

  useEffect(() => {
    const editor = view.current;
    if (!editor) return;
    const marks = toCodeMirror(diagnostics, editor.state.doc.length);
    editor.dispatch(setDiagnostics(editor.state, marks));
  }, [diagnostics]);

  useEffect(() => {
    const editor = view.current;
    if (!(editor && jumpTo)) return;
    const line = editor.state.doc.line(Math.min(Math.max(1, jumpTo.line), editor.state.doc.lines));
    editor.dispatch({
      selection: { anchor: line.from },
      effects: EditorView.scrollIntoView(line.from, { y: 'center' }),
    });
  }, [jumpTo]);

  return <div className="yaml-editor" ref={host} />;
}
