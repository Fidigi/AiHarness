import type { Reporter, TestCase, TestResult } from '@playwright/test/reporter';

// A stdout witness, not a terminal report. Never forward test labels or output.
export default class CaseProgress implements Reporter {
  private remaining = 1_024;

  private record(event: 'begin' | 'end', test: TestCase, result: TestResult) {
    if (this.remaining <= 0) return;
    if (--this.remaining === 0) {
      console.log('[e2e-case-progress] truncated');
      return;
    }
    const id = /^[a-f0-9]{20}-[a-f0-9]{20}$/.test(test.id) ? test.id : null;
    console.log('[e2e-case-progress] ' + JSON.stringify({ event, id, retry: result.retry,
      ...(event === 'end' ? { status: result.status, durationMs: result.duration } : {}) }));
  }

  onTestBegin(test: TestCase, result: TestResult) { this.record('begin', test, result); }
  onTestEnd(test: TestCase, result: TestResult) { this.record('end', test, result); }
}
