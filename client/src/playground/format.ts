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
  // Prettier defaults, which is what Cursor formats with: 2 spaces, single quotes,
  // double quotes in JSX, trailing commas, and tags broken across lines at 80 columns.
  return prettier.formatWithCursor(code, {
    parser: PARSER[lang],
    plugins: plugins.map((p) => ('default' in p ? p.default : p)) as never,
    cursorOffset: Math.min(cursorOffset, code.length),
    printWidth: 80,
    tabWidth: 2,
    useTabs: false,
    semi: true,
    singleQuote: true,
    jsxSingleQuote: false,
    trailingComma: 'all',
    bracketSpacing: true,
    bracketSameLine: false,
    arrowParens: 'always',
    endOfLine: 'lf',
  });
}
