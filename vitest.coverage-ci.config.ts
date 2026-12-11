import base from './vitest.config.ts';

// Partial collections are never a global coverage gate. The merge uses base.
if (!/^[a-f0-9]{40}:\d+:\d+$/.test(process.env.COVERAGE_CONTEXT ?? '')) {
  throw new Error('CI coverage requires a source/run/attempt context.');
}
export default {
  ...base,
  test: {
    ...base.test,
    coverage: { ...base.test.coverage, thresholds: undefined, reporter: [] },
  },
};
