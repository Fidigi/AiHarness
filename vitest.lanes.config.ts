import { defineConfig } from 'vitest/config';
import base from './vitest.config.ts';
import { vitestLanes } from './.docker/test-lanes.mjs';

// Keep the root aggregate/CI shards untouched. Inline Vitest5 projects inherit
// aliases/globals/exclusions; empty root includes prevent array-merge duplicates.
export default defineConfig({
  ...base,
  test: {
    ...base.test,
    include: [],
    projects: Object.entries(vitestLanes(base.test!)).map(([name, lane]) => ({
      test: { name, include: lane.files },
    })),
  },
});
