import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { appearanceInitScript } from './src/store/appearance.ts';
import { typographyInitScript } from './src/store/typography.ts';

let appearanceStyles: string;
export default defineConfig({
  plugins: [react(), {
    name: 'aih-appearance-first-paint',
    configResolved: config => {
      const bytes = readFileSync(path.join(config.publicDir, 'appearance-palettes.css'));
      const version = createHash('sha256').update(bytes).digest('hex').slice(0, 12);
      appearanceStyles = `${config.base}appearance-palettes.css?v=${version}`;
    },
    transformIndexHtml: () => [{ tag: 'script', injectTo: 'head-prepend', children: appearanceInitScript(appearanceStyles) + typographyInitScript() }],
  }],
  resolve: {
    alias: [
      // Refractor's decoder must not use the DOM in the Source worker, including in Vite dev prebundles.
      { find: /^decode-named-character-reference$/, replacement: fileURLToPath(import.meta.resolve('decode-named-character-reference')) },
      { find: '@ai-harness/core/shell-input', replacement: path.resolve(import.meta.dirname, '../core/src/tools/shell-input.ts') },
      { find: '@ai-harness/core', replacement: path.resolve(import.meta.dirname, '../core/src/index.ts') },
      { find: '@', replacement: path.resolve(import.meta.dirname, './src') },
    ],
  },
  // Although loaded by a lazy worker, this dependency must be known before Vite starts serving modules.
  optimizeDeps: { include: ['refractor/all'] },
  build: {
    // Large Markdown diagrams are isolated in an on-demand chunk and governed by check-bundle-budget.mjs.
    chunkSizeWarningLimit: 1_600,
    // The data router stays eager; its static chunk also counts toward the eager budget.
    rolldownOptions: {
      output: { codeSplitting: { groups: [{ name: 'router', test: /node_modules\/react-router(?:-dom)?\// }] } },
    },
  },
  server: {
    port: 3080,
    host: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3099',
        changeOrigin: true,
        ws: true,
      },
    },
  },
});
