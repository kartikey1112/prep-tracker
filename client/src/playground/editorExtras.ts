import { RangeSetBuilder, type Extension } from '@codemirror/state';
import { indentUnit } from '@codemirror/language';
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view';

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);

/**
 * What to insert when `>` is typed, so JSX closes the way Monaco does in Cursor and LeetCode.
 * `before` is the text in front of the cursor, not including the `>`.
 * Returns the text to insert and the caret offset inside it.
 */
export function jsxCloseInsert(before: string): { insert: string; cursor: number } | null {
  const lt = before.lastIndexOf('<');
  if (lt < 0) return null;
  const prev = lt === 0 ? '\n' : before[lt - 1];
  if (/[\w$.]/.test(prev)) return null; // `Array<T>` / `useState<T>`, not a tag
  if (before[lt + 1] === '/' || before[lt + 1] === '!') return null;

  if (lt === before.length - 1) return { insert: '></>', cursor: 1 };

  const tag = before.slice(lt + 1);
  const nameMatch = /^[A-Za-z][\w.-]*/.exec(tag);
  if (!nameMatch) return null;
  if (tag.trimEnd().endsWith('/')) return null;
  // `>` inside `{...}` or a quoted attribute is not the end of the tag.
  let depth = 0;
  let quote = '';
  for (const ch of tag.slice(nameMatch[0].length)) {
    if (quote) { if (ch === quote) quote = ''; continue; }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === '{') depth++;
    else if (ch === '}') depth--;
    else if ((ch === '>' || ch === '<') && depth === 0) return null;
    if (depth < 0) return null;
  }
  if (depth !== 0 || quote) return null; // still inside `{...}` or a string, so this `>` is an arrow or a comparison
  const name = nameMatch[0];
  if (VOID.has(name.toLowerCase())) {
    const spaced = /\s$/.test(tag);
    const insert = spaced ? '/>' : ' />';
    return { insert, cursor: insert.length };
  }
  return { insert: `></${name}>`, cursor: 1 };
}

/** Indent depth of each line, in indent units. Blank lines keep the guides of the surrounding block. */
export function indentLevels(lines: string[], unit: number, tabSize: number): number[] {
  const raw = lines.map((text) => (text.trim() === '' ? -1 : Math.floor(columns(text, tabSize) / unit)));
  const prev = new Array<number>(raw.length);
  let p = 0;
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] !== -1) p = raw[i];
    prev[i] = p;
  }
  const next = new Array<number>(raw.length);
  let n = 0;
  for (let i = raw.length - 1; i >= 0; i--) {
    if (raw[i] !== -1) n = raw[i];
    next[i] = n;
  }
  return raw.map((level, i) => (level === -1 ? Math.max(prev[i], next[i]) : level));
}

function columns(text: string, tabSize: number): number {
  let col = 0;
  for (const ch of text) {
    if (ch === ' ') col++;
    else if (ch === '\t') col += tabSize - (col % tabSize);
    else break;
  }
  return col;
}

/** Close a tag on `>`, the way Monaco does in Cursor and LeetCode. Enter-to-split is a keymap so it can outrank the default. */
function jsxEditing(): Extension {
  return EditorView.inputHandler.of((view, from, to, text) => {
    if (text !== '>' || from !== to || view.state.selection.ranges.length > 1) return false;
    const before = view.state.sliceDoc(Math.max(0, from - 400), from);
    const close = jsxCloseInsert(before);
    if (!close) return false;
    view.dispatch({
      changes: { from, to, insert: close.insert },
      selection: { anchor: from + close.cursor },
      userEvent: 'input',
    });
    return true;
  });
}

function splitJsxLine(view: EditorView): boolean {
  const range = view.state.selection.main;
  if (!range.empty || view.state.selection.ranges.length > 1) return false;
  const pos = range.head;
  if (view.state.sliceDoc(pos - 1, pos + 2) !== '></') return false;
  const line = view.state.doc.lineAt(pos);
  const base = /^\s*/.exec(line.text)![0];
  const unit = view.state.facet(indentUnit);
  const mid = base + unit;
  view.dispatch({
    changes: { from: pos, insert: `\n${mid}\n${base}` },
    selection: { anchor: pos + 1 + mid.length },
    scrollIntoView: true,
    userEvent: 'input',
  });
  return true;
}

class GuideWidget extends WidgetType {
  constructor(private n: number, private step: number, private active: number) { super(); }
  eq(other: GuideWidget) { return other.n === this.n && other.step === this.step && other.active === this.active; }
  ignoreEvent() { return true; }
  toDOM() {
    const wrap = document.createElement('span');
    wrap.className = 'cm-indent-guides';
    wrap.setAttribute('aria-hidden', 'true');
    for (let i = 1; i <= this.n; i++) {
      const mark = document.createElement('span');
      mark.className = i === this.active ? 'cm-indent-guide on' : 'cm-indent-guide';
      mark.style.left = `${i * this.step - 1}px`;
      wrap.appendChild(mark);
    }
    return wrap;
  }
}

/** Vertical indent guides, with the guide that holds the caret drawn brighter (VS Code / Cursor). */
function indentGuides(): Extension {
  return ViewPlugin.fromClass(class {
    decorations: DecorationSet;
    constructor(view: EditorView) { this.decorations = guides(view); }
    update(update: ViewUpdate) {
      if (update.docChanged || update.viewportChanged || update.geometryChanged || update.selectionSet)
        this.decorations = guides(update.view);
    }
  }, { decorations: (v) => v.decorations });
}

/** Lines that belong to the caret's indent block: up and down until a shallower line. */
function blockSpan(levels: number[], index: number, active: number): [number, number] {
  if (active <= 0) return [index, index];
  let start = index;
  for (let i = index; i >= 0; i--) {
    if (levels[i] < active) break;
    start = i;
  }
  let end = index;
  for (let i = index; i < levels.length; i++) {
    if (levels[i] < active) break;
    end = i;
  }
  return [start, end];
}

function guides(view: EditorView): DecorationSet {
  const unit = Math.max(1, view.state.facet(indentUnit).replace(/\t/g, ' '.repeat(view.state.tabSize)).length);
  const step = unit * view.defaultCharacterWidth;
  if (!(step > 0)) return Decoration.none;
  const doc = view.state.doc;
  const lines: string[] = [];
  for (let i = 1; i <= doc.lines; i++) lines.push(doc.line(i).text);
  const levels = indentLevels(lines, unit, view.state.tabSize);
  const cursorLine = doc.lineAt(view.state.selection.main.head);
  const active = levels[cursorLine.number - 1] ?? 0;
  const [blockFrom, blockTo] = blockSpan(levels, cursorLine.number - 1, active);
  const builder = new RangeSetBuilder<Decoration>();
  const seen = new Set<number>();
  for (const range of view.visibleRanges) {
    for (let pos = range.from; pos <= range.to;) {
      const line = doc.lineAt(pos);
      const n = levels[line.number - 1] ?? 0;
      if (n > 0 && !seen.has(line.from)) {
        seen.add(line.from);
        const inBlock = line.number - 1 >= blockFrom && line.number - 1 <= blockTo;
        const activeHere = inBlock && active > 0 && active <= n ? active : 0;
        builder.add(line.from, line.from, Decoration.widget({
          widget: new GuideWidget(n, Math.round(step * 100) / 100, activeHere),
          side: -1,
        }));
      }
      if (line.to >= range.to) break;
      pos = line.to + 1;
    }
  }
  return builder.finish();
}

export function editorBehavior(jsx: boolean): Extension {
  return jsx ? [indentGuides(), jsxEditing()] : indentGuides();
}

export { splitJsxLine };
