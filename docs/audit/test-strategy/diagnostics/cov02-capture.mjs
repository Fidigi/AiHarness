// Diagnostic reporter for the pinned Vitest 5.0.3 provider. Not registered in any config.
import assert from 'node:assert/strict';
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';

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
    let records = 0, bytes = 0, group = 0;
    const status = { firstDrop: null, inputs: 0, outputs: 0, finals: 0, remappedHits: null, finalHits: null };
    const note = () => {
      // Fixed keys, numeric pairs and literal reasons only. A stale/non-final status is incomplete.
      try {
        writeFileSync(`${dir}/status.tmp`, JSON.stringify(status), { mode: 0o600, flag: 'wx' });
        renameSync(`${dir}/status.tmp`, `${dir}/status.json`);
      } catch { /* No diagnostic I/O error may replace the native outcome. */ }
    };
    const drop = (stage, reason) => { status.firstDrop ??= { stage, reason }; };
    const hits = coverage => {
      if (!coverage?.branchMap) return null;
      const slots = Object.entries(coverage.branchMap).filter(([, b]) => b.type === 'if' && b.loc?.start?.line === 317
        && b.loc.start.column === 6 && b.loc.end?.line === 319);
      const pair = slots.length === 1 && coverage.b?.[slots[0][0]];
      return Array.isArray(pair) && pair.length === 2 && pair.every(Number.isSafeInteger) ? [...pair] : null;
    };
    note();
    const save = (stage, projectRecord) => {
      if (status.firstDrop) return;
      let reason = 'projection';
      try {
        const row = { stage, group, ...projectRecord() };
        // JSON would otherwise turn unmapped/infinite end columns into null.
        const data = JSON.stringify(row, (_, v) => typeof v === 'number' && !Number.isFinite(v) ? String(v) : v);
        const size = Buffer.byteLength(data);
        reason = 'size-or-count-limit';
        // Reserve space/entries for the status file and its temporary replacement.
        assert(size <= 2 * 1024 ** 2 && bytes + size <= 8 * 1024 ** 2 - 2048 && records < 62);
        reason = 'record-write';
        writeFileSync(`${dir}/${String(records++).padStart(2, '0')}-${stage}.json`, data, { mode: 0o600, flag: 'wx' });
        bytes += size;
      } catch {
        // Never replace a native test/converter/threshold failure with an observer error.
        // A missing final record invalidates the diagnostic, including after a native zero.
        drop(stage, reason);
        note();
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
      if (filename === url) {
        status.inputs++;
        if (!sources?.map) drop('remap-input', 'missing-map');
        else if (!Array.isArray(sources.map.sources) || sources.map.sources.length !== 1 || sources.map.sources[0] !== url) drop('remap-input', 'source-list');
        else if (typeof sources.code !== 'string') drop('remap-input', 'missing-code');
        else if (/sourceMappingURL=data:/i.test(sources.code)) drop('remap-input', 'embedded-map');
        save('remap-input', () => ({ url, wrapperLength: wrapperLength ?? null, code: sources.code, map: sources.map, functions }));
        note();
      }
      const converted = await remap.call(this, filename, wrapperLength, sources, functions);
      if (filename === url) {
        status.outputs++;
        try { status.remappedHits = hits(converted[target]); } catch { drop('remap-output', 'projection'); }
        save('remap-output', () => ({ branches: converted[target].b, locations: converted[target].branchMap }));
        note();
      }
      return converted;
    };
    this.final = map => {
      status.finals++;
      try {
        const coverage = map.fileCoverageFor(target);
        status.finalHits = hits(coverage);
        save('final', () => ({ branches: coverage.b, locations: coverage.branchMap }));
      } catch { drop('final', 'projection'); }
      note();
    };
  }
  onTestRunStart(specifications) {
    assert.deepEqual(specifications.map(spec => spec.moduleId), [target.replace(/\.ts$/, '.test.ts')]);
  }
  onCoverage(map) { this.final(map); }
}
