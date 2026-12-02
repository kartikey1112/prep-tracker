import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * The playground inlines React's UMD builds into its sandbox iframe. Those files sit
 * outside the packages' "exports" and confuse the dep optimizer, so serve them as
 * virtual modules whose default export is the file's source text.
 */
export function reactUmd(): Plugin {
  const require = createRequire(import.meta.url);
  const files: Record<string, string> = {
    'virtual:umd/react': join(dirname(require.resolve('react/package.json')), 'umd/react.development.js'),
    'virtual:umd/react-dom': join(dirname(require.resolve('react-dom/package.json')), 'umd/react-dom.development.js'),
  };
  return {
    name: 'react-umd-source',
    resolveId: (id) => (id in files ? `\0${id}` : undefined),
    load(id) {
      const file = files[id.slice(1)];
      if (!id.startsWith('\0') || !file) return undefined;
      this.addWatchFile(file);
      return `export default ${JSON.stringify(readFileSync(file, 'utf8'))};`;
    },
  };
}

export default defineConfig({
  plugins: [react(), reactUmd()],
  server: {
    port: 5173,
    proxy: { '/api': 'http://localhost:4000' },
  },
});
