import { startCompletion } from '@codemirror/autocomplete';
import { isolateHistory } from '@codemirror/commands';
import { yaml } from '@codemirror/lang-yaml';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { type Diagnostic, lintGutter, setDiagnostics } from '@codemirror/lint';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { basicSetup } from 'codemirror';
import { useEffect, useRef } from 'react';
import type { HexmapDiagnostic } from '../lib/diagnostics';
import { type CompletionOptions, hexmapCompletionSource } from '../lib/yaml-completion';

export interface YamlEditorProps {
  value: string;
  onChange: (value: string) => void;
  diagnostics: readonly HexmapDiagnostic[];
  /** The 1-based line of the cursor, whenever it moves. */
  onCursorLine: (line: number) => void;
  /**
   * A line to move the cursor to; pass a new object to jump again to the same line. With `atEnd`,
   * the cursor goes to the end of the line, and the editor takes focus and offers completions.
   */
  jumpTo?: { line: number; atEnd?: boolean };
  /** The geometry a feature's `at:` resolves to, so `terrain:` completes the right keys. */
  geometryOf?: CompletionOptions['geometryOf'];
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

/** The smallest replacement that turns `before` into `after`, so the cursor and undo survive. */
function minimalChange(before: string, after: string) {
  let start = 0;
  const shorter = Math.min(before.length, after.length);
  while (start < shorter && before[start] === after[start]) start++;
  let end = 0;
  while (
    end < shorter - start &&
    before[before.length - 1 - end] === after[after.length - 1 - end]
  ) {
    end++;
  }
  return { from: start, to: before.length - end, insert: after.slice(start, after.length - end) };
}

/** CodeMirror 6 editor for the `.hexmap.yaml` source, with live diagnostics and completion. */
export function YamlEditor({
  value,
  onChange,
  diagnostics,
  onCursorLine,
  jumpTo,
  geometryOf,
}: YamlEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const callbacks = useRef({ onChange, onCursorLine, geometryOf });
  callbacks.current = { onChange, onCursorLine, geometryOf };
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
          EditorState.languageData.of(() => [
            {
              autocomplete: hexmapCompletionSource({
                geometryOf: (at) => callbacks.current.geometryOf?.(at),
              }),
            },
          ]),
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
    editor.dispatch({
      changes: minimalChange(editor.state.doc.toString(), value),
      // An edit made on the map or in a menu is undone by itself, not with the typing before it.
      annotations: isolateHistory.of('full'),
    });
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
    const anchor = jumpTo.atEnd ? line.to : line.from;
    editor.dispatch({
      selection: { anchor },
      effects: EditorView.scrollIntoView(anchor, { y: 'center' }),
    });
    if (jumpTo.atEnd) {
      editor.focus();
      startCompletion(editor);
    }
  }, [jumpTo]);

  return <div className="yaml-editor" ref={host} />;
}
