import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { attempt } from './test-accounting.mjs';
import { BaseSequencer } from 'vitest/node';

// Native JSON maps both actual skips and unfinished worker cases to "pending".
// Read final public API states, not buffered case-ready notifications/reason.
export default class UnitOutcomes {
  attempt = attempt();
  record(event) {
    appendFileSync('test-results/unit/progress.jsonl', JSON.stringify({ ...event, observedAt: new Date().toISOString() }) + '\n');
  }
  onInit(ctx) { this.ctx = ctx; }
  async onTestRunStart(specifications) {
    mkdirSync('test-results/unit', { recursive: true });
    writeFileSync('test-results/unit/progress.jsonl', '', { flag: 'wx' });
    // Vitest5 starts reporters BEFORE pool sharding. Use its public stock
    // selector, not a copied hash algorithm or an unsharded expected-file count.
    // Do not invoke unknown/stateful custom selectors a second time for metadata.
    let weighted;
    if (process.env.CI_WEIGHTED_UNITS === '1') {
      // Resolve the audited sequencer exactly as the coverage config does.
      const { selectUnitShard, WeightedUnitSequencer } = createRequire(import.meta.url)('./unit-shard-plan.mjs');
      if (this.ctx.config.sequence.sequencer !== WeightedUnitSequencer) throw new Error('Expected the weighted unit sequencer.');
      weighted = selectUnitShard(specifications, this.ctx.config);
    }
    const selected = weighted ? weighted.selected : !this.ctx.config.shard ? specifications : this.ctx.config.sequence.sequencer === BaseSequencer
      ? await new BaseSequencer(this.ctx).shard([...specifications]) : null;
    this.record({ kind: 'plan', version: 1, attempt: this.attempt,
      files: selected?.map(spec => spec.moduleId) ?? null,
      discoveredFiles: specifications.map(spec => spec.moduleId), shard: this.ctx.config.shard ?? null,
      ...(weighted ? { layoutDigest: weighted.digest } : {}),
      selectionAuthority: weighted ? 'native-specifications-and-weighted-shard-plan'
        : selected === null ? 'unavailable-custom-sequencer' : 'native-specifications-and-stock-shard-selector' });
  }
  onTestModuleCollected(module) {
    this.record({ kind: 'collected', file: module.moduleId,
      cases: [...module.children.allTests()].map(test => ({ id: test.id, name: test.fullName, mode: test.options.mode })) });
  }
  hook(hook, event) {
    // Buffered notifications are phase observations, NOT hook timings/body entry.
    if (hook.name === 'beforeAll' || hook.name === 'afterAll') this.record({ kind: 'hook-observed', event,
      hook: hook.name, file: hook.entity.type === 'module' ? hook.entity.moduleId : hook.entity.module.moduleId,
      ownerId: hook.entity.id });
  }
  onHookStart(hook) { this.hook(hook, 'start'); }
  onHookEnd(hook) { this.hook(hook, 'end'); }
  onTestModuleEnd(module) {
    this.record({ kind: 'module-end-observed', file: module.moduleId, state: module.state() });
  }
  onTestRunEnd(modules, errors) {
    const cases = modules.flatMap(module => [...module.children.allTests()].map(test => {
      const diagnostic = test.result().state === 'pending' ? undefined : test.diagnostic();
      return { file: module.moduleId, id: test.id, name: test.fullName,
        mode: test.options.mode, state: test.result().state,
        // Skipped/pending cases can have no diagnostic. Keep null, not a made-up
        // zero duration. Native lifecycle timing is not pure body time either.
        nativeDiagnostic: diagnostic ? { durationMs: diagnostic.duration, startTime: diagnostic.startTime,
          retryCount: diagnostic.retryCount, repeatCount: diagnostic.repeatCount } : null };
    }));
    const diagnostics = modules.map(module => {
      const { environmentSetupDuration, prepareDuration, collectDuration, setupDuration, duration } = module.diagnostic();
      return { file: module.moduleId, state: module.state(), errors: module.errors().length,
        // Native setupDuration means setup-file import, not beforeAll. Module
        // lifecycle includes tests/hooks; zero proves neither entry nor nonentry.
        nativeDiagnostic: { environmentSetupDuration, prepareDuration, collectDuration, setupDuration, duration } };
    });
    writeFileSync('test-results/unit/outcomes.json', JSON.stringify({
      version: 1, attempt: this.attempt, unhandledErrors: errors.length, modules: diagnostics, cases,
    }) + '\n', { flag: 'wx' });
    this.record({ kind: 'run-end-observed', unhandledErrors: errors.length });
  }
}
