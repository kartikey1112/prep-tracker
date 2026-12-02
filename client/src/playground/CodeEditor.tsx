import { useMemo, useRef, type KeyboardEvent } from 'react';
import { tokenize } from './tokens';

const INDENT = '  ';
const PAIRS: Record<string, string> = { '{': '}', '(': ')', '[': ']' };

interface Props {
  value: string;
  onChange: (v: string) => void;
  onRun: () => void;
  lang: 'js' | 'css';
  label: string;
}

/** Insert text at the selection, keeping the browser's undo stack where it can. */
function insert(ta: HTMLTextAreaElement, text: string, selStart = ta.selectionStart, selEnd = ta.selectionEnd) {
  ta.setSelectionRange(selStart, selEnd);
  if (!document.execCommand?.('insertText', false, text)) {
    ta.setRangeText(text, selStart, selEnd, 'end');
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  }
}

export function CodeEditor({ value, onChange, onRun, lang, label }: Props) {
  const taRef = useRef<HTMLTextAreaElement>(null);
  const hlRef = useRef<HTMLPreElement>(null);
  const gutRef = useRef<HTMLDivElement>(null);
  const tabEscapes = useRef(false);

  const tokens = useMemo(() => tokenize(value, lang), [value, lang]);
  const lines = useMemo(() => value.split('\n').length, [value]);

  const syncScroll = () => {
    const ta = taRef.current;
    if (!ta) return;
    if (hlRef.current) { hlRef.current.scrollTop = ta.scrollTop; hlRef.current.scrollLeft = ta.scrollLeft; }
    if (gutRef.current) gutRef.current.scrollTop = ta.scrollTop;
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    const ta = e.currentTarget;
    const { selectionStart: s, selectionEnd: end, value: v } = ta;
    const mod = e.metaKey || e.ctrlKey;

    if (mod && (e.key === 'Enter' || e.key === 's')) { e.preventDefault(); onRun(); return; }
    if (e.key === 'Escape') { tabEscapes.current = true; return; }

    if (e.key === 'Tab' && !tabEscapes.current) {
      e.preventDefault();
      const lineStart = v.lastIndexOf('\n', s - 1) + 1;
      const multi = v.slice(s, end).includes('\n');
      if (!e.shiftKey && !multi) { insert(ta, INDENT); return; }
      // indent / outdent every line in the selection
      const block = v.slice(lineStart, end);
      const next = e.shiftKey
        ? block.split('\n').map((l) => l.replace(new RegExp(`^ {1,${INDENT.length}}`), '')).join('\n')
        : block.split('\n').map((l) => INDENT + l).join('\n');
      insert(ta, next, lineStart, end);
      ta.setSelectionRange(lineStart, lineStart + next.length);
      return;
    }
    tabEscapes.current = false;

    if (e.key === 'Enter' && !e.shiftKey && !mod && !e.altKey) {
      e.preventDefault();
      const lineStart = v.lastIndexOf('\n', s - 1) + 1;
      const indent = /^[ \t]*/.exec(v.slice(lineStart, s))![0];
      const before = v[s - 1];
      const after = v[s];
      if (before && PAIRS[before]) {
        if (after === PAIRS[before]) {
          insert(ta, `\n${indent}${INDENT}\n${indent}`);
          const caret = s + 1 + indent.length + INDENT.length;
          ta.setSelectionRange(caret, caret);
        } else insert(ta, `\n${indent}${INDENT}`);
        return;
      }
      insert(ta, `\n${indent}`);
      return;
    }

    if (e.key === 'Backspace' && s === end && s > 0) {
      // delete a whole indent step when the caret sits in leading spaces
      const lineStart = v.lastIndexOf('\n', s - 1) + 1;
      const lead = v.slice(lineStart, s);
      if (lead.length >= INDENT.length && /^ +$/.test(lead)) {
        e.preventDefault();
        const cut = lead.length % INDENT.length || INDENT.length;
        insert(ta, '', s - cut, s);
      }
    }
  };

  return (
    <div className="ed">
      <div className="ed-gutter" ref={gutRef} aria-hidden="true">
        {Array.from({ length: lines }, (_, i) => <div key={i}>{i + 1}</div>)}
        <div>&nbsp;</div>
      </div>
      <div className="ed-body">
        <pre className="ed-hl" ref={hlRef} aria-hidden="true">
          {tokens.map((t, i) => (t.kind === 'plain' ? t.text : <span key={i} className={`t-${t.kind}`}>{t.text}</span>))}
          {'\n\n'}
        </pre>
        <textarea
          ref={taRef}
          className="ed-input"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={onKeyDown}
          onScroll={syncScroll}
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          wrap="off"
          aria-label={label}
          aria-describedby="ed-keys"
        />
      </div>
    </div>
  );
}
