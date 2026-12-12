import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { BaseSequencer } from 'vitest/node';

export function unitShardPlan(root, discoveredFiles) {
  const file = path.join(root, '.docker/unit-shard-plan.json');
  const info = lstatSync(file);
  assert.ok(info.isFile() && info.nlink === 1 && info.size <= 65536, 'Unsafe unit shard plan.');
  const bytes = readFileSync(file), lanes = JSON.parse(bytes);
  assert.ok(Array.isArray(lanes) && lanes.length === 4 && lanes.every(lane => Array.isArray(lane) && lane.length));
  for (const lane of lanes) assert.deepEqual(lane, [...lane].sort());
  const files = lanes.flat();
  assert.equal(new Set(files).size, files.length, 'Duplicate file in unit shard plan.');
  assert.deepEqual(files.sort(), [...discoveredFiles].sort(), 'Unit shard plan differs from the discovered files.');
  return { lanes, digest: createHash('sha256').update(bytes).digest('hex') };
}

export function selectUnitShard(specifications, { root, shard }) {
  assert.ok(shard?.count === 4 && [1, 2, 3, 4].includes(shard.index));
  const specs = new Map(specifications.map(spec => [path.relative(root, spec.moduleId), spec]));
  assert.equal(specs.size, specifications.length);
  const { lanes, digest } = unitShardPlan(root, [...specs.keys()]);
  return { selected: lanes[shard.index - 1].map(file => specs.get(file)), digest };
}

export class WeightedUnitSequencer extends BaseSequencer {
  shard(specifications) { return selectUnitShard(specifications, this.ctx.config).selected; }
}
