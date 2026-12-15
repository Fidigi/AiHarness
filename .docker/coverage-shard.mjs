import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { ReportersMap } from 'vitest/node';
import path from 'node:path';
import base from '../vitest.config.ts';
import { coveragePartitionCount, manifest, validContext } from './coverage-ci.mjs';

export default class CoverageShard {
  onInit(ctx) {
    this.ctx = ctx;
    this.blob = new ReportersMap.blob({ outputFile: path.join(ctx.config.coverage.reportsDirectory, 'blob.json') });
    this.blob.onInit(ctx);
  }
  onCoverage(coverage) { this.blob.onCoverage(coverage); }
  async onTestRunStart(specifications) {
    const { root, shard } = this.ctx.config, count = coveragePartitionCount();
    if (!validContext(process.env.COVERAGE_CONTEXT) || shard?.count !== count || !Number.isInteger(shard.index) || shard.index < 1 || shard.index > count) {
      throw new Error(`Expected one CI coverage partition N/${count} and source/run/attempt context.`);
    }
    const source = await manifest(root, base);
    this.record = { version: 1, context: process.env.COVERAGE_CONTEXT, root: source.root,
      digest: source.digest, vitestVersion: this.ctx.version, shard,
      discoveredFiles: specifications.map(spec => path.relative(root, spec.moduleId)).sort(), files: [],
      ...(source.layout ? { layoutDigest: source.layout.digest } : {}),
      startedAt: Date.now(), finishedAt: null };
    if (source.layout) assert.deepEqual(this.record.discoveredFiles, source.tests);
    this.file = path.join(this.ctx.config.coverage.reportsDirectory, 'shard.json');
    await mkdir(path.dirname(this.file), { recursive: true });
    await writeFile(this.file, JSON.stringify(this.record) + '\n', { flag: 'wx' });
  }
  async onTestRunEnd(modules, errors) {
    await this.blob.onTestRunEnd(modules, errors);
    if (this.record) {
      const blob = await readFile(path.join(path.dirname(this.file), 'blob.json'));
      await writeFile(this.file, JSON.stringify({ ...this.record,
        files: modules.map(module => path.relative(this.record.root, module.moduleId)).sort(),
        blobSha256: createHash('sha256').update(blob).digest('hex'), finishedAt: Date.now() }) + '\n');
    }
  }
}
