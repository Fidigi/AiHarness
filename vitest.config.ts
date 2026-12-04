import { defineConfig } from 'vitest/config';
import path from 'path';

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
      provider: 'v8',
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
