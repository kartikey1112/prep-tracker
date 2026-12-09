import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useStore } from '../store';
import type { Content } from '../types';
import { CodeEditor, type CodeEditorHandle } from '../playground/CodeEditor';
import { compile, sandboxDoc, type Mode } from '../playground/sandbox';

// ---------- snippets: what is being edited, and what it starts as ----------
interface Files { code: string; css: string }
interface Snippet { key: string; mode: Mode; title?: string; itemId?: string; back?: [string, string]; defaults: Files }

const JS_STARTER = `// Predict the output, then press Run (Ctrl/⌘ + Enter).
console.log('1 · sync');

setTimeout(() => console.log('4 · macrotask (setTimeout)'), 0);

Promise.resolve().then(() => console.log('3 · microtask (promise)'));

queueMicrotask(() => console.log('3b · microtask (queueMicrotask)'));

console.log('2 · sync');

const user = { name: 'Asha', skills: ['react', 'ts'], meta: new Map([['level', 2]]) };
console.log(user);
console.table([{ id: 1, done: true }, { id: 2, done: false }]);
`;

const REACT_STARTER = `import { useState } from "react";

export default function App() {
    const [count, setCount] = useState(0);
    return (
        <main className="app">
            <h1>React playground</h1>
            <p>Edit App.tsx or styles.css. With auto-run on, the preview updates as you type.</p>
            <button onClick={() => setCount((c) => c + 1)}>Clicked {count} times</button>
        </main>
    );
}
`;

const CSS_STARTER = `.app {
    font-family: system-ui, sans-serif;
    max-width: 560px;
}

button {
    padding: 8px 14px;
    border-radius: 6px;
    border: 1px solid #1240e0;
    background: #1240e0;
    color: #fff;
    cursor: pointer;
}
`;

function commentBlock(label: string, text: string, width = 78): string[] {
  if (!text || text === 'N/A') return [];
  const out = [`// ${label}`];
  for (const para of text.split(/\n+/)) {
    let line = '//  ';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      if (line.length + word.length + 1 > width && line.trim() !== '//') { out.push(line.trimEnd()); line = '//  '; }
      line += word + ' ';
    }
    if (line.trim() !== '//') out.push(line.trimEnd());
  }
  return [...out, '//'];
}

function resolveSnippet(c: Content, params: URLSearchParams): Snippet {
  const mcId = params.get('mc');
  const mc = mcId ? c.mc.find((m) => m.id === mcId) : undefined;
  if (mc) {
    const header = [
      `// ${mc.id} · ${mc.n} · ${mc.level} · target ${mc.time} min`,
      '//',
      ...commentBlock('Problem', mc.statement),
      ...commentBlock('Requirements', mc.req),
      ...commentBlock('Edge cases', mc.edge),
    ];
    return {
      key: `mc:${mc.id}`, mode: 'react', title: `${mc.id} · ${mc.n}`, itemId: mc.id, back: ['/machine-coding', 'Machine coding'],
      defaults: {
        code: `${header.join('\n')}\nimport { useState } from "react";\n\nexport default function App() {\n    return (\n        <main className="app">\n            <h1>{${JSON.stringify(mc.n)}}</h1>\n        </main>\n    );\n}\n`,
        css: CSS_STARTER,
      },
    };
  }
  const qId = params.get('q');
  const q = qId ? c.js.find((x) => x.id === qId) : undefined;
  if (q) {
    return {
      key: `js:${q.id}`, mode: 'js', title: `${q.id} · ${q.topic}`, itemId: q.id, back: ['/js', 'JS output'],
      defaults: { code: q.code.endsWith('\n') ? q.code : `${q.code}\n`, css: '' },
    };
  }
  return params.get('mode') === 'js'
    ? { key: 'scratch:js', mode: 'js', defaults: { code: JS_STARTER, css: '' } }
    : { key: 'scratch:react', mode: 'react', defaults: { code: REACT_STARTER, css: CSS_STARTER } };
}

const storeKey = (k: string) => `pg:v1:${k}`;
function loadFiles(s: Snippet): Files {
  try {
    const raw = localStorage.getItem(storeKey(s.key));
    if (raw) return { ...s.defaults, ...(JSON.parse(raw) as Partial<Files>) };
  } catch { /* fall through to defaults */ }
  return s.defaults;
}

// ---------- console ----------
type Level = 'log' | 'info' | 'warn' | 'error' | 'debug' | 'group' | 'system';
interface Entry { id: number; level: Level; text: string; depth: number; n: number }
const MAX_ENTRIES = 1000;

interface Run { id: number; mode: Mode; code: string; css: string }

export function PlaygroundPage() {
  const { content, open } = useStore();
  const [params, setParams] = useSearchParams();
  const snippet = useMemo(() => resolveSnippet(content, params), [content, params]);
  const { mode } = snippet;

  const [files, setFiles] = useState<Files>(() => loadFiles(snippet));
  const [loadedKey, setLoadedKey] = useState(snippet.key);
  const [tab, setTab] = useState<'code' | 'css'>('code');
  const [auto, setAuto] = useState(() => localStorage.getItem('pg:auto') !== 'off');
  const [run, setRun] = useState<Run | null>(null);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [status, setStatus] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);

  const frameRef = useRef<HTMLIFrameElement>(null);
  const editorPaneRef = useRef<HTMLElement>(null);
  const editorRef = useRef<CodeEditorHandle>(null);
  const [full, setFull] = useState(false);
  const onFormatError = useCallback((msg: string | null) => setStatus(msg ? `Can't format: ${msg}` : 'Formatted'), []);
  const runRef = useRef<Run | null>(null);
  const nextId = useRef(1);
  const logRef = useRef<HTMLOListElement>(null);
  const lastRun = useRef<Files | null>(null);

  // Switching snippet (via the URL) swaps the files in.
  if (loadedKey !== snippet.key) {
    setLoadedKey(snippet.key);
    setFiles(loadFiles(snippet));
    setTab('code');
    setConfirmReset(false);
  }

  const update = (patch: Partial<Files>) => {
    setFiles((f) => {
      const next = { ...f, ...patch };
      try { localStorage.setItem(storeKey(snippet.key), JSON.stringify(next)); } catch { /* storage full or blocked */ }
      return next;
    });
  };

  const push = useCallback((level: Level, text: string, depth = 0) => {
    setEntries((list) => {
      const last = list[list.length - 1];
      if (last && last.level === level && last.text === text && last.depth === depth) {
        return [...list.slice(0, -1), { ...last, n: last.n + 1 }];
      }
      const next = [...list, { id: nextId.current++, level, text, depth, n: 1 }];
      return next.length > MAX_ENTRIES ? next.slice(-MAX_ENTRIES) : next;
    });
  }, []);

  const execute = useCallback(() => {
    lastRun.current = files;
    const out = compile(mode, files.code);
    setEntries([]);
    if (!out.ok) {
      setRun(null);
      runRef.current = null;
      setStatus('Compile error');
      push('error', out.error);
      return;
    }
    const r: Run = { id: (runRef.current?.id ?? 0) + 1, mode, code: out.code, css: mode === 'react' ? files.css : '' };
    runRef.current = r;
    setRun(r);
    setStatus(`Ran at ${new Date().toLocaleTimeString()}`);
  }, [mode, files.code, files.css, push]);

  // Messages from the sandbox.
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const win = frameRef.current?.contentWindow;
      if (!win || e.source !== win) return;
      const d = e.data as { __pg?: string; type?: string; level?: Level; text?: string; depth?: number };
      if (d?.__pg !== 'out') return;
      if (d.type === 'ready') {
        const r = runRef.current;
        if (r) win.postMessage({ __pg: 'run', mode: r.mode, code: r.code, css: r.css }, '*');
      } else if (d.type === 'log') push(d.level ?? 'log', String(d.text ?? ''), d.depth ?? 0);
      else if (d.type === 'clear') { setEntries([]); push('system', 'Console was cleared'); }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [push]);

  // Run once whenever a different snippet opens.
  const executeRef = useRef(execute);
  executeRef.current = execute;
  useEffect(() => { executeRef.current(); }, [snippet.key]);

  // Auto-run after a pause in typing.
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) { firstRender.current = false; return; }
    if (!auto || lastRun.current === files) return; // already ran this exact code (e.g. Ctrl+Enter)
    const t = setTimeout(() => { if (lastRun.current !== files) executeRef.current(); }, mode === 'react' ? 600 : 900);
    return () => clearTimeout(t);
  }, [files, auto, mode]);

  // Keep the newest console line in view.
  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [entries]);

  const setMode = (m: Mode) => setParams(m === 'js' ? { mode: 'js' } : {});
  const reset = () => {
    if (!confirmReset) { setConfirmReset(true); setTimeout(() => setConfirmReset(false), 3000); return; }
    localStorage.removeItem(storeKey(snippet.key));
    setFiles(snippet.defaults);
    setConfirmReset(false);
  };
  const toggleAuto = (on: boolean) => { setAuto(on); localStorage.setItem('pg:auto', on ? 'on' : 'off'); };

  useEffect(() => {
    const onChange = () => { if (!document.fullscreenElement) setFull(false); };
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);
  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      setFull(false);
      if (document.fullscreenElement) void document.exitFullscreen();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [full]);
  const toggleFull = () => {
    const next = !full;
    setFull(next);
    const el = editorPaneRef.current;
    if (!el) return;
    if (next) void el.requestFullscreen?.().catch(() => { /* stay in the in-page full layout */ });
    else if (document.fullscreenElement) void document.exitFullscreen();
  };

  const errors = entries.filter((e) => e.level === 'error').length;

  return (
    <div className="page pg">
      <div className="pg-head">
        <div>
          <h1 className="title">Playground</h1>
          {snippet.title ? (
            <p className="lede">
              {snippet.title}
              {snippet.itemId && <> · <button type="button" className="linkish pg-link" onClick={() => open(snippet.itemId!)}>{mode === 'react' ? 'Spec' : 'Question'}</button></>}
              {snippet.back && <> · <Link to={snippet.back[0]}>Back to {snippet.back[1]}</Link></>}
            </p>
          ) : (
            <p className="lede">{mode === 'react' ? 'Build React components with a live preview. TypeScript and JSX work.' : 'Run plain JavaScript and see exactly what the console prints, in order.'}</p>
          )}
        </div>
        <div className="seg" role="group" aria-label="Language">
          <button type="button" className={mode === 'js' && !snippet.itemId ? 'on' : ''} aria-pressed={mode === 'js' && !snippet.itemId} onClick={() => setMode('js')}>JavaScript</button>
          <button type="button" className={mode === 'react' && !snippet.itemId ? 'on' : ''} aria-pressed={mode === 'react' && !snippet.itemId} onClick={() => setMode('react')}>React</button>
        </div>
      </div>

      <div className="pg-bar">
        <button type="button" className="primary" onClick={execute}>▶ Run</button>
        <label className="pg-check"><input type="checkbox" checked={auto} onChange={(e) => toggleAuto(e.target.checked)} /> Auto-run</label>
        <button type="button" className="ghost" onClick={() => editorRef.current?.format()} title="Ctrl/⌘ + S, or Shift + Alt + F. Indents by 4 spaces.">Format</button>
        <button type="button" className={confirmReset ? 'danger' : 'ghost'} onClick={reset}>{confirmReset ? 'Click again to reset' : 'Reset code'}</button>
        <span id="ed-keys" className="muted small pg-keys">Ctrl/⌘ + Enter runs · Ctrl/⌘ + S formats · Esc leaves the editor full screen</span>
        <span className="muted small pg-status" aria-live="polite">{status}</span>
      </div>

      <div className={`pg-work ${mode}`}>
        <section className={`pg-pane pg-editor${full ? ' pg-editor-full' : ''}`} ref={editorPaneRef} aria-label="Editor">
          <div className="pg-tabs">
            <div className="pg-tablist" role="tablist">
              <button type="button" role="tab" aria-selected={tab === 'code'} className={tab === 'code' ? 'on' : ''} onClick={() => setTab('code')}>
                {mode === 'react' ? 'App.tsx' : 'script.js'}
              </button>
              {mode === 'react' && (
                <button type="button" role="tab" aria-selected={tab === 'css'} className={tab === 'css' ? 'on' : ''} onClick={() => setTab('css')}>styles.css</button>
              )}
            </div>
            <button type="button" className="pg-fullbtn" aria-pressed={full} onClick={toggleFull} title="Full screen is the code editor only. Esc leaves it.">
              {full ? 'Exit full screen' : 'Full screen'}
            </button>
          </div>
          {tab === 'css' && mode === 'react'
            ? <CodeEditor ref={editorRef} key="css" lang="css" label="styles.css" onFormatError={onFormatError} value={files.css} onChange={(css) => update({ css })} onRun={execute} />
            : <CodeEditor ref={editorRef} key="code" lang={mode === 'react' ? 'tsx' : 'js'} onFormatError={onFormatError} label={mode === 'react' ? 'App.tsx' : 'script.js'} value={files.code} onChange={(code) => update({ code })} onRun={execute} />}
        </section>

        <section className="pg-pane pg-out" aria-label="Output">
          {mode === 'react' && (
            <div className="pg-preview">
              <div className="pg-tabs"><span className="on">Preview</span></div>
              {run
                ? <iframe key={run.id} ref={frameRef} title="Preview" srcDoc={sandboxDoc('react')} sandbox="allow-scripts allow-modals allow-forms allow-popups" />
                : <p className="pg-empty">{status === 'Compile error' ? 'Fix the compile error (see console) to see the preview.' : ''}</p>}
            </div>
          )}
          {mode === 'js' && run && (
            <iframe key={run.id} ref={frameRef} title="JavaScript sandbox" srcDoc={sandboxDoc('js')} sandbox="allow-scripts allow-modals" hidden />
          )}
          <div className="pg-console">
            <div className="pg-tabs">
              <span className="on">Console{errors > 0 && <b className="pg-errs">{errors}</b>}</span>
              <button type="button" className="pg-clear" onClick={() => setEntries([])}>Clear</button>
            </div>
            <ol className="pg-log" ref={logRef} aria-live="polite" aria-label="Console output">
              {entries.length === 0 && <li className="pg-none">{run ? 'No output yet.' : ''}</li>}
              {entries.map((e) => (
                <li key={e.id} className={`lv-${e.level}`} style={e.depth ? { paddingLeft: 12 + e.depth * 16 } : undefined}>
                  {e.n > 1 && <span className="pg-n">{e.n}</span>}
                  <span className="pg-text">{e.text}</span>
                </li>
              ))}
            </ol>
          </div>
        </section>
      </div>
    </div>
  );
}
