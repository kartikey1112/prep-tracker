export type TokenKind = 'com' | 'str' | 'num' | 'kw' | 'tag' | 'fn' | 'prop' | 'plain';
export interface Token { kind: TokenKind; text: string }

const KW = 'const|let|var|function|return|if|else|for|while|do|switch|case|break|continue|new|class|extends|super|this|import|export|default|from|as|async|await|yield|try|catch|finally|throw|typeof|instanceof|in|of|delete|void|null|undefined|true|false|static|get|set|interface|type|enum|implements|readonly|keyof|NaN|Infinity';

// One pass; the group that matched gives the token kind.
const JS = new RegExp([
  String.raw`(\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$))`, // 1 comment
  String.raw`(\`(?:\\[\s\S]|[^\\\`])*\`?|'(?:\\.|[^\\'\n])*'?|"(?:\\.|[^\\"\n])*"?)`, // 2 string
  String.raw`(\b0[xXbBoO][\da-fA-F_]+n?\b|\b\d[\d_]*(?:\.\d+)?(?:[eE][+-]?\d+)?n?\b)`, // 3 number
  String.raw`(\b(?:${KW})\b)`, // 4 keyword
  String.raw`(<\/?[A-Za-z][\w.]*|\/>|(?<![=\s-])>)`, // 5 jsx tag (not the > of => or a > b)
  String.raw`([A-Za-z_$][\w$]*(?=\s*\())`, // 6 call
].join('|'), 'g');

const CSS = new RegExp([
  String.raw`(\/\*[\s\S]*?(?:\*\/|$))`, // 1 comment
  String.raw`('(?:\\.|[^\\'\n])*'?|"(?:\\.|[^\\"\n])*"?)`, // 2 string
  String.raw`(#[\da-fA-F]{3,8}\b|-?\b\d*\.?\d+(?:px|rem|em|%|vh|vw|dvh|s|ms|deg|fr|ch)?\b)`, // 3 number
  String.raw`(@[\w-]+|!important)`, // 4 at-rule
  String.raw`([\w-]+(?=\s*:[^:{]*[;}]))`, // 5 property
  String.raw`([.#]?[A-Za-z][\w-]*(?=[^{}]*\{))`, // 6 selector
].join('|'), 'g');

const JS_KINDS: TokenKind[] = ['plain', 'com', 'str', 'num', 'kw', 'tag', 'fn'];
const CSS_KINDS: TokenKind[] = ['plain', 'com', 'str', 'num', 'kw', 'prop', 'tag'];

export function tokenize(src: string, lang: 'js' | 'css'): Token[] {
  const re = lang === 'css' ? CSS : JS;
  const kinds = lang === 'css' ? CSS_KINDS : JS_KINDS;
  const out: Token[] = [];
  let last = 0;
  re.lastIndex = 0;
  for (let m = re.exec(src); m; m = re.exec(src)) {
    if (m[0] === '') { re.lastIndex++; continue; }
    if (m.index > last) out.push({ kind: 'plain', text: src.slice(last, m.index) });
    const g = m.findIndex((x, i) => i > 0 && x !== undefined);
    out.push({ kind: kinds[g] ?? 'plain', text: m[0] });
    last = m.index + m[0].length;
  }
  if (last < src.length) out.push({ kind: 'plain', text: src.slice(last) });
  return out;
}

/** Same length as src, with comments and strings blanked out, so structural scans can't be fooled by them. */
export function maskCode(src: string): string {
  return tokenize(src, 'js')
    .map((t) => (t.kind === 'com' || t.kind === 'str' ? t.text.replace(/[^\n]/g, ' ') : t.text))
    .join('');
}
