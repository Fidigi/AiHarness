import { mkdirSync, writeFileSync } from 'node:fs';

// Native JSON maps both actual skips and unfinished worker cases to "pending".
// Read final public API states, not buffered case-ready notifications/reason.
export default class UnitOutcomes {
  onTestRunEnd(modules, errors) {
    const cases = modules.flatMap(module => [...module.children.allTests()].map(test => ({
      file: module.moduleId, id: test.id, name: test.fullName,
      mode: test.options.mode, state: test.result().state,
    })));
    mkdirSync('test-results/unit', { recursive: true });
    writeFileSync('test-results/unit/outcomes.json', JSON.stringify({
      version: 1, unhandledErrors: errors.length, cases,
    }) + '\n', { flag: 'wx' });
  }
}
