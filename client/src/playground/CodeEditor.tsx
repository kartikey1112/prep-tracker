import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef } from 'react';
import { basicSetup } from 'codemirror';
import { EditorState, type Extension } from '@codemirror/state';
import { EditorView, keymap, type ViewUpdate } from '@codemirror/view';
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

const highlight = HighlightStyle.define([
  { tag: [t.comment, t.lineComment, t.blockComment], color: '#6b7699', fontStyle: 'italic' },
  { tag: [t.string, t.special(t.string), t.regexp], color: '#9ee6b8' },
  { tag: [t.number, t.bool, t.null, t.atom, t.unit], color: '#ffb38a' },
  { tag: [t.keyword, t.controlKeyword, t.moduleKeyword, t.operatorKeyword, t.definitionKeyword, t.modifier], color: '#ff8fb8' },
  { tag: [t.tagName, t.angleBracket], color: '#8aa5ff' },
  { tag: [t.attributeName], color: '#7fdcff' },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: '#ffd479' },
  { tag: [t.typeName, t.className, t.namespace], color: '#c3a6ff' },
  { tag: [t.propertyName], color: '#7fdcff' },
  { tag: [t.definition(t.variableName)], color: '#e8ecff' },
  { tag: [t.self], color: '#ff8fb8' },
  { tag: [t.invalid], color: '#ff6b6b' },
]);

const theme = EditorView.theme(
  {
    '&': { height: '100%', color: '#e8ecff', backgroundColor: '#0a0d18', fontSize: '14px' },
    '&.cm-focused': { outline: 'none', boxShadow: 'inset 0 0 0 2px #8aa5ff55' },
    // 14px / 22px is the Monaco line box Cursor and LeetCode use. Ligatures match JetBrains Mono in Cursor.
    '.cm-scroller': { fontFamily: "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace", lineHeight: '22px', fontVariantLigatures: 'contextual' },
    '.cm-content': { padding: '8px 0 16px', caretColor: '#fff' },
    '.cm-line': { padding: '0 12px 0 0' },
    '.cm-cursor, .cm-dropCursor': { borderLeftColor: '#fff', borderLeftWidth: '2px' },
    '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, ::selection': { backgroundColor: '#3651b8aa' },
    '.cm-gutters': { backgroundColor: '#0a0d18', color: '#5c6578', borderRight: 'none' },
    '.cm-lineNumbers .cm-gutterElement': { padding: '0 14px 0 12px', minWidth: '2.4em' },
    '.cm-activeLine': { backgroundColor: '#ffffff0d' },
    '.cm-activeLineGutter': { backgroundColor: 'transparent', color: '#e8ecff' },
    '.cm-matchingBracket, &.cm-focused .cm-matchingBracket': { backgroundColor: '#8aa5ff33', outline: '1px solid #8aa5ff88' },
    '.cm-nonmatchingBracket': { color: '#ff6b6b' },
    '.cm-selectionMatch': { backgroundColor: '#8aa5ff22' },
    '.cm-searchMatch': { backgroundColor: '#ffd47944', outline: '1px solid #ffd47988' },
    '.cm-foldPlaceholder': { backgroundColor: '#262f55', border: 'none', color: '#9aa4c8' },
    '.cm-tooltip': { backgroundColor: '#121831', border: '1px solid #262f55', color: '#e8ecff' },
    '.cm-tooltip-autocomplete > ul > li[aria-selected]': { backgroundColor: '#3651b8', color: '#fff' },
    '.cm-completionDetail': { color: '#9aa4c8' },
    '.cm-panels': { backgroundColor: '#121831', color: '#e8ecff' },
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
          indentUnit.of('  '),
          EditorState.tabSize.of(2),
          language(lang),
          syntaxHighlighting(highlight),
          theme,
          EditorView.contentAttributes.of({ 'aria-label': label, 'aria-describedby': 'ed-keys' }),
          EditorView.updateListener.of((u) => {
            if (!u.docChanged) return;
            cb.current.onChange(u.state.doc.toString());
            const pasted = pastedText(u);
            // Cursor formats on paste. A short paste (a name, a word) is left alone.
            if (pasted.includes('\n') || pasted.length > 48)
              queueMicrotask(() => { void formatRef.current(true); });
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
  // Layout, not passive: a format-on-paste updates the doc before React paints,
  // and a delayed effect would write the pre-format text back over it.
  useLayoutEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current !== value) view.dispatch({ changes: { from: 0, to: current.length, insert: value } });
  }, [value]);

  return <div className="ed" ref={hostRef} />;
});

function pastedText(update: ViewUpdate): string {
  let text = '';
  for (const tr of update.transactions) {
    if (!tr.isUserEvent('input.paste')) continue;
    tr.changes.iterChanges((_fromA, _toA, _fromB, _toB, inserted) => { text += inserted.toString(); });
  }
  return text;
}
