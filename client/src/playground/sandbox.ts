import { transform } from 'sucrase';
import reactUmd from 'virtual:umd/react';
import reactDomUmd from 'virtual:umd/react-dom';
import runtime from './runtime.js?raw';
import { maskCode } from './tokens';

export type Mode = 'js' | 'react';

const BASE_CSS = `
  html { color-scheme: light; }
  body { margin: 0; padding: 16px; font: 15px/1.5 system-ui, sans-serif; color: #0a0d18; background: #fff; }
  .__pg-hint { color: #4b5578; }
  .__pg-crash { margin: 0; padding: 12px 14px; border-radius: 6px; background: #fde4ea; color: #c4123c; white-space: pre-wrap; font: 13px/1.5 ui-monospace, monospace; }
`;

const safe = (js: string) => js.replace(/<\/script/gi, '<\\/script');

let reactDoc: string | null = null;
let jsDoc: string | null = null;

/** The iframe document for a mode. Built once; each run loads it fresh. */
export function sandboxDoc(mode: Mode): string {
  if (mode === 'react') {
    reactDoc ??= `<!doctype html><html><head><meta charset="utf-8"><style>${BASE_CSS}</style></head><body><div id="root"></div>`
      + `<script>${safe(reactUmd)}</script><script>${safe(reactDomUmd)}</script><script>${safe(runtime)}</script></body></html>`;
    return reactDoc;
  }
  jsDoc ??= `<!doctype html><html><head><meta charset="utf-8"><style>${BASE_CSS}</style></head><body><script>${safe(runtime)}</script></body></html>`;
  return jsDoc;
}

/**
 * Inserts `__pgGuard();` at the start of every braced loop body so a runaway loop
 * throws instead of freezing the tab. Insertions add no newlines, so line numbers hold.
 */
export function guardLoops(src: string): string {
  const masked = maskCode(src);
  const inserts: number[] = [];
  const head = /\b(for|while)\s*\(|\bdo\s*\{/g;
  for (let m = head.exec(masked); m; m = head.exec(masked)) {
    let i = m.index + m[0].length;
    if (m[0].startsWith('do')) { inserts.push(i); continue; }
    // find the matching ')' of the loop header
    let depth = 1;
    while (i < masked.length && depth > 0) {
      const ch = masked[i++];
      if (ch === '(') depth++;
      else if (ch === ')') depth--;
    }
    while (i < masked.length && /\s/.test(masked[i])) i++;
    // `while (...);` closing a do-while, or a single-statement body: leave alone
    if (masked[i] === '{') inserts.push(i + 1);
  }
  let out = src;
  for (const at of inserts.sort((a, b) => b - a)) out = out.slice(0, at) + '__pgGuard();' + out.slice(at);
  return out;
}

export interface Compiled { ok: true; code: string }
export interface CompileError { ok: false; error: string }

/** JS runs as written (a classic script, so `this`, `var` and sloppy mode behave like a browser). React code is TS/JSX → CommonJS. */
export function compile(mode: Mode, code: string): Compiled | CompileError {
  if (mode === 'js') return { ok: true, code: guardLoops(code) };
  try {
    const out = transform(code, {
      transforms: ['typescript', 'jsx', 'imports'],
      jsxPragma: 'React.createElement',
      jsxFragmentPragma: 'React.Fragment',
      production: true,
    }).code;
    return { ok: true, code: guardLoops(out) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? `${e.name}: ${e.message}` : String(e) };
  }
}
