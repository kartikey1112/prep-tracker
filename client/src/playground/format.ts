export type EditorLang = 'js' | 'tsx' | 'css';

const PARSER: Record<EditorLang, string> = { js: 'babel', tsx: 'babel-ts', css: 'css' };

/**
 * Format with Prettier, keeping the caret where it was in the code. Prettier and its
 * parsers are loaded on first use so they stay out of the main bundle.
 */
export async function formatCode(code: string, lang: EditorLang, cursorOffset: number) {
  const [prettier, plugins] = await Promise.all([
    import('prettier/standalone'),
    lang === 'css'
      ? Promise.all([import('prettier/plugins/postcss')])
      : Promise.all([import('prettier/plugins/babel'), import('prettier/plugins/estree')]),
  ]);
  // LeetCode's editor indents by 4 and does not restyle quotes or wrap at 80 columns.
  return prettier.formatWithCursor(code, {
    parser: PARSER[lang],
    plugins: plugins.map((p) => ('default' in p ? p.default : p)) as never,
    cursorOffset: Math.min(cursorOffset, code.length),
    printWidth: 120,
    tabWidth: 4,
    useTabs: false,
    semi: true,
    singleQuote: false,
    jsxSingleQuote: false,
    trailingComma: 'es5',
    bracketSpacing: true,
    bracketSameLine: false,
    arrowParens: 'always',
    endOfLine: 'lf',
  });
}
