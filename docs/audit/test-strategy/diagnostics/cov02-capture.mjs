// Diagnostic reporter for the pinned Vitest 5.0.3 provider. Not registered in any config.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';

const target = '/app/packages/core/src/tools/shell-command-runtime.ts';
const url = `file://${target}`;
const dir = '/tmp/cov02-shell-capture';

export default class ShellCoverageCapture {
  onInit(ctx) {
    const provider = ctx.coverageProvider;
    assert.equal(ctx.version, '5.0.3');
    assert.equal(provider.name, 'v8');
    assert.equal(provider.version, ctx.version);
    // Refuse stale output before the diagnostic starts. Never append to an old capture.
    mkdirSync(dir, { mode: 0o700 });
    let records = 0, bytes = 0, group = 0, failed = false;
    const save = (stage, projectRecord) => {
      if (failed) return;
      try {
        const row = { stage, group, ...projectRecord() };
        // JSON would otherwise turn unmapped/infinite end columns into null.
        const data = JSON.stringify(row, (_, v) => typeof v === 'number' && !Number.isFinite(v) ? String(v) : v);
        const size = Buffer.byteLength(data);
        assert(size <= 2 * 1024 ** 2 && bytes + size <= 8 * 1024 ** 2 && records < 64);
        writeFileSync(`${dir}/${String(records++).padStart(2, '0')}-${stage}.json`, data, { mode: 0o600, flag: 'wx' });
        bytes += size;
      } catch {
        // Never replace a native test/converter/threshold failure with an observer error.
        // A missing final record invalidates the diagnostic, including after a native zero.
        failed = true;
      }
    };
    const read = provider.readCoverageFiles;
    provider.readCoverageFiles = function (hooks) {
      return read.call(this, { ...hooks,
        onFileRead(coverage) {
          for (const script of coverage.result) if (script.url === url) {
            // mergeScriptCovs may normalize its argument in place. Serialize BEFORE forwarding.
            save('window', () => ({ scriptId: script.scriptId, url, startOffset: script.startOffset ?? null,
              isExtendedContext: script.isExtendedContext ?? null, functions: script.functions }));
          }
          return hooks.onFileRead(coverage);
        },
        async onFinished(project, environment) {
          save('group', () => ({ project: project?.name ?? null, environment: environment ?? null }));
          const result = await hooks.onFinished(project, environment);
          group++;
          return result;
        },
      });
    };
    const remap = provider.remapCoverage;
    provider.remapCoverage = async function (filename, wrapperLength, sources, functions) {
      if (filename === url) save('remap-input', () => {
        assert.deepEqual(sources.map?.sources, [url]);
        assert.equal(typeof sources.code, 'string');
        assert(!/sourceMappingURL=data:/i.test(sources.code));
        return { url, wrapperLength: wrapperLength ?? null, code: sources.code, map: sources.map, functions };
      });
      const converted = await remap.call(this, filename, wrapperLength, sources, functions);
      if (filename === url) save('remap-output', () => ({ branches: converted[target].b, locations: converted[target].branchMap }));
      return converted;
    };
    this.final = map => save('final', () => {
      const coverage = map.fileCoverageFor(target);
      return { branches: coverage.b, locations: coverage.branchMap };
    });
  }
  onTestRunStart(specifications) {
    assert.deepEqual(specifications.map(spec => spec.moduleId), [target.replace(/\.ts$/, '.test.ts')]);
  }
  onCoverage(map) { this.final(map); }
}
