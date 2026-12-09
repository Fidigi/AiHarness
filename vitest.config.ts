import { defineConfig } from 'vitest/config';
import path from 'path';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

export default defineConfig({
  test: {
    globals: true,
    // Serialize CI files: executable contract tests already spawn real Node children.
    // Parallel files contend with their existing per-case deadlines on small runners.
    maxWorkers: process.env.CI ? 1 : undefined,
    include: [
      'packages/core/src/**/*.test.{ts,tsx}',
      'packages/cli/src/**/*.test.{ts,tsx}',
      'packages/server/src/**/*.test.{ts,tsx}',
      'packages/web/src/**/*.test.{ts,tsx}',
      'tests/functional-parity/**/*.test.ts',
      'tests/functional-parity/**/*.test.mjs',
    ],
    exclude: [
      '**/node_modules/**',
      '**/dist/**',
      '**/.*/**',
      '**/e2e/**',
    ],
    coverage: {
      provider: 'istanbul',
      instrumenter(options) {
        // Count branches directly; ordinary runs do not load the instrumenter.
        const { createInstrumenter } = createRequire(import.meta.url)('@vitest/istanbul-lib-instrument') as typeof import('@vitest/istanbul-lib-instrument');
        const native = createInstrumenter({ ...options, produceSourceMap: true, autoWrap: false,
          esModules: true, compact: false, ignoreLines: true });
        return {
          instrumentSync: native.instrumentSync.bind(native),
          lastSourceMap: native.lastSourceMap.bind(native),
          lastFileCoverage() {
            const file = native.lastFileCoverage();
            // Istanbul's remapper drops native empty files: there is no position to map.
            // Only unwrap Vitest's uncovered-file probe with its unique, byte-matching source.
            const match = /^([^?]+)\?cache=\d+&vitest-uncovered-coverage=true$/.exec(file.path);
            if (!match || !path.isAbsolute(match[1]) || [file.s, file.f, file.b, file.statementMap, file.fnMap, file.branchMap]
              .some(table => Object.keys(table).length)) return file;
            const { inputSourceMap, ...empty } = file;
            if (inputSourceMap?.sources.length !== 1 || inputSourceMap.sources[0] !== match[1]
              || inputSourceMap.sourcesContent?.[0] !== readFileSync(match[1], 'utf8')) return file;
            return { ...empty, path: match[1] };
          },
        };
      },
      reporter: ['text', 'json', 'html'],
      reportOnFailure: true,
      include: [
        'packages/core/src/**/*.{ts,tsx}',
        'packages/cli/src/**/*.{ts,tsx}',
        'packages/server/src/**/*.{ts,tsx}',
        'packages/web/src/**/*.{ts,tsx}',
      ],
      exclude: [
        '**/*.test.{ts,tsx}',
        '**/*.mock.{ts,tsx}',
        '**/*.d.ts',
        '**/tests/**',
      ],
      thresholds: {
        statements: 68,
        branches: 55,
        functions: 70,
        lines: 70,
      },
    },
  },
  resolve: {
    alias: [
      { find: '@ai-harness/core/shell-input', replacement: path.resolve(import.meta.dirname, 'packages/core/src/tools/shell-input.ts') },
      { find: '@ai-harness/core', replacement: path.resolve(import.meta.dirname, 'packages/core/src/index.ts') },
      { find: '@ai-harness/cli', replacement: path.resolve(import.meta.dirname, 'packages/cli/src/index.ts') },
      { find: '@ai-harness/server', replacement: path.resolve(import.meta.dirname, 'packages/server/src/index.ts') },
    ],
  },
});
