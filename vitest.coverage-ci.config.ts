import { createRequire } from 'node:module';
import base from './vitest.config.ts';

// Partial collections are never a global coverage gate. The merge uses base.
if (!/^[a-f0-9]{40}:\d+:\d+$/.test(process.env.COVERAGE_CONTEXT ?? '')) {
  throw new Error('CI coverage requires a source/run/attempt context.');
}
const weightedSequencer = process.env.CI_WEIGHTED_UNITS === '1'
  ? createRequire(import.meta.url)('./.docker/unit-shard-plan.mjs').WeightedUnitSequencer
  : undefined;
export default {
  ...base,
  test: {
    ...base.test,
    ...(weightedSequencer ? { sequence: { ...base.test.sequence, sequencer: weightedSequencer } } : {}),
    coverage: { ...base.test.coverage, thresholds: undefined, reporter: [] },
  },
};
