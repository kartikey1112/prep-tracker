import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef } from 'react';
import { basicSetup } from 'codemirror';
import { EditorState, type Extension } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { indentWithTab } from '@codemirror/commands';
import { HighlightStyle, indentUnit, syntaxHighlighting } from '@codemirror/language';
import { javascript } from '@codemirror/lang-javascript';
import { css } from '@codemirror/lang-css';
import { tags as t } from '@lezer/highlight';
import { formatCode, type EditorLang } from './format';
import { editorBehavior, splitJsxLine } from './editorExtras';

interface Props {
  value: string;
  onChange: (v: string) => void;
  onRun: () => void;
  /** Called with an error message when formatting fails (usually a syntax error), or null when it succeeds. */
  onFormatError?: (message: string | null) => void;
  lang: EditorLang;
  label: string;
}

export interface CodeEditorHandle {
  format: () => Promise<void>;
  focus: () => void;
}

// Monaco "Dark+" — the theme LeetCode's editor uses.
const highlight = HighlightStyle.define([
  { tag: [t.comment, t.lineComment, t.blockComment], color: '#6a9955', fontStyle: 'italic' },
  { tag: [t.string, t.special(t.string)], color: '#ce9178' },
  { tag: t.regexp, color: '#d16969' },
  { tag: [t.number, t.bool, t.null, t.atom, t.unit], color: '#b5cea8' },
  { tag: [t.keyword, t.controlKeyword, t.moduleKeyword, t.operatorKeyword, t.definitionKeyword, t.modifier], color: '#569cd6' },
  { tag: [t.operator, t.punctuation, t.separator, t.bracket, t.derefOperator, t.angleBracket], color: '#d4d4d4' },
  { tag: t.tagName, color: '#569cd6' },
  { tag: [t.attributeName, t.propertyName, t.variableName, t.definition(t.variableName)], color: '#9cdcfe' },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: '#dcdcaa' },
  { tag: [t.typeName, t.className, t.namespace], color: '#4ec9b0' },
  { tag: t.self, color: '#569cd6' },
  { tag: t.invalid, color: '#f44747' },
]);

const theme = EditorView.theme(
  {
    '&': { height: '100%', color: '#d4d4d4', backgroundColor: '#1e1e1e', fontSize: '14px' },
    '&.cm-focused': { outline: 'none' },
    // Monaco's default face: no ligatures, 14px type, a tight line box.
    '.cm-scroller': { fontFamily: "Menlo, Monaco, Consolas, 'Courier New', monospace", lineHeight: '20px', fontVariantLigatures: 'none' },
    '.cm-content': { padding: '4px 0 12px', caretColor: '#aeafad' },
    '.cm-line': { padding: '0 8px 0 0' },
    '.cm-cursor, .cm-dropCursor': { borderLeftColor: '#aeafad', borderLeftWidth: '2px' },
    '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, ::selection': { backgroundColor: '#264f78' },
    '.cm-gutters': { backgroundColor: '#1e1e1e', color: '#858585', borderRight: 'none' },
    '.cm-lineNumbers .cm-gutterElement': { padding: '0 16px 0 12px', minWidth: '3em' },
    '.cm-activeLine': { backgroundColor: '#2a2d2e' },
    '.cm-activeLineGutter': { backgroundColor: '#2a2d2e', color: '#c6c6c6' },
    '.cm-matchingBracket, &.cm-focused .cm-matchingBracket': { backgroundColor: '#0064001a', outline: '1px solid #888' },
    '.cm-nonmatchingBracket': { color: '#f44747' },
    '.cm-selectionMatch': { backgroundColor: '#3a3d41' },
    '.cm-searchMatch': { backgroundColor: '#613214', outline: '1px solid #d18616' },
    '.cm-foldPlaceholder': { backgroundColor: '#3c3c3c', border: 'none', color: '#d4d4d4' },
    '.cm-tooltip': { backgroundColor: '#252526', border: '1px solid #454545', color: '#d4d4d4' },
    '.cm-tooltip-autocomplete > ul > li[aria-selected]': { backgroundColor: '#04395e', color: '#fff' },
    '.cm-completionDetail': { color: '#858585' },
    '.cm-panels': { backgroundColor: '#252526', color: '#d4d4d4' },
    '.cm-panels input, .cm-panels button': { color: 'inherit' },
  },
  { dark: true },
);

function language(lang: EditorLang): Extension {
  if (lang === 'css') return css();
  return javascript({ jsx: true, typescript: lang === 'tsx' });
}

export const CodeEditor = forwardRef<CodeEditorHandle, Props>(function CodeEditor(
  { value, onChange, onRun, onFormatError, lang, label },
  ref,
) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  // latest callbacks, so the editor (built once per language) never calls stale ones
  const cb = useRef({ onChange, onRun, onFormatError });
  cb.current = { onChange, onRun, onFormatError };

  const format = async (quiet = false) => {
    const view = viewRef.current;
    if (!view) return;
    const before = view.state.doc.toString();
    const cursor = view.state.selection.main.head;
    try {
      const { formatted, cursorOffset } = await formatCode(before, lang, cursor);
      // the user may have typed while Prettier loaded; don't clobber that
      if (!viewRef.current || viewRef.current.state.doc.toString() !== before || formatted === before) return;
      const head = Math.max(0, Math.min(cursorOffset, formatted.length));
      viewRef.current.dispatch({
        changes: { from: 0, to: before.length, insert: formatted },
        selection: { anchor: head },
        scrollIntoView: true,
        userEvent: 'format',
      });
      if (!quiet) cb.current.onFormatError?.(null);
    } catch (err) {
      if (quiet) return;
      const msg = err instanceof Error ? err.message.split('\n')[0] : String(err);
      cb.current.onFormatError?.(msg);
    }
  };
  const formatRef = useRef(format);
  formatRef.current = format;

  useImperativeHandle(ref, () => ({ format: () => formatRef.current(), focus: () => viewRef.current?.focus() }));

  useEffect(() => {
    const run = () => { cb.current.onRun(); return true; };
    const fmt = () => { void formatRef.current(); return true; };
    const jsx = lang !== 'css';
    const view = new EditorView({
      parent: hostRef.current!,
      state: EditorState.create({
        doc: value,
        extensions: [
          keymap.of([
            { key: 'Mod-Enter', run, preventDefault: true },
            { key: 'Mod-s', run: fmt, preventDefault: true },
            { key: 'Shift-Alt-f', run: fmt, preventDefault: true },
            { key: 'Mod-Shift-f', run: fmt, preventDefault: true },
            { key: 'Enter', run: splitJsxLine },
          ]),
          editorBehavior(jsx),
          basicSetup,
          keymap.of([indentWithTab]),
          indentUnit.of('    '),
          EditorState.tabSize.of(4),
          language(lang),
          syntaxHighlighting(highlight),
          theme,
          EditorView.contentAttributes.of({ 'aria-label': label, 'aria-describedby': 'ed-keys' }),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) cb.current.onChange(u.state.doc.toString());
          }),
        ],
      }),
    });
    viewRef.current = view;
    return () => { view.destroy(); viewRef.current = null; };
    // the editor is rebuilt only when its language changes; value is synced below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang, label]);

  // Outside changes (reset, switching snippets) replace the document.
  // Layout, not passive, so a format that lands before paint is not overwritten.
  useLayoutEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current !== value) view.dispatch({ changes: { from: 0, to: current.length, insert: value } });
  }, [value]);

  return <div className="ed" ref={hostRef} />;
});
