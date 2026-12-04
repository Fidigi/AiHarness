import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const source = 'https://repo.maven.apache.org/maven2/net/sourceforge/plantuml/plantuml/1.2026.10/plantuml-1.2026.10.jar';
const download = fetcher => import('./install-plantuml.mjs').then(module => module.downloadPlantUml(fetcher));

test('installer HTTP rejection retains numeric status without body reads or retries', async context => {
  for (const status of [429, 503, 404]) {
    let requests = 0, bodies = 0;
    const fetcher = async url => {
      requests++; assert.equal(url, source);
      return { ok: false, status, arrayBuffer() { bodies++; throw new Error('Rejected body must not be read.'); } };
    };
    // Also covers the original top-level installer without permitting live fetch.
    context.mock.method(globalThis, 'fetch', fetcher);
    await assert.rejects(download(fetcher), { message: `PlantUML build artifact unavailable (HTTP ${status}).` });
    assert.equal(requests, 1); assert.equal(bodies, 0);
    context.mock.restoreAll();
  }
});

test('installer retains fixed source,redirect refusal and60s signal with pinned valid JAR bytes', async context => {
  const bytes = await readFile('/usr/local/share/ai-harness/plantuml.jar');
  const timeout = AbortSignal.timeout.bind(AbortSignal), deadlines = [];
  context.mock.method(AbortSignal, 'timeout', milliseconds => { deadlines.push(milliseconds); return timeout(milliseconds); });
  let requests = 0;
  const result = await download(async (url, options) => {
    requests++; assert.equal(url, source); assert.equal(options.redirect, 'error');
    assert.ok(options.signal instanceof AbortSignal); assert.equal(options.signal.aborted, false);
    return { ok: true, status: 200, arrayBuffer: async () => bytes };
  });
  assert.deepEqual(result, bytes); assert.equal(requests, 1); assert.deepEqual(deadlines, [60_000]);
});

test('installer digest mismatch remains fatal without another fetch', async () => {
  let requests = 0;
  await assert.rejects(download(async () => {
    requests++; return { ok: true, status: 200, arrayBuffer: async () => Buffer.from('synthetic changed artifact') };
  }), { message: 'PlantUML build artifact digest mismatch.' });
  assert.equal(requests, 1);
});

test('installer propagates original transport error and cause without retry', async () => {
  const cause = Object.assign(new Error('synthetic socket loss'), { code: 'ECONNRESET' });
  const failure = new Error('synthetic transport failure', { cause });
  let requests = 0;
  await assert.rejects(download(async () => { requests++; throw failure; }), error => error === failure && error.cause === cause);
  assert.equal(requests, 1);
});
