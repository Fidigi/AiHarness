import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { request } from '@playwright/test';
import { quotaDelayMs, reserveQuota } from '../e2e/fixtures/api-budget.ts';
const observation = (remaining, reset, reserve = 200) => ({
  headers: { 'ratelimit-remaining': remaining, 'ratelimit-reset': reset }, reserve,
});
test('ordinary CI step budgets leave positive job/export margins without extending case clocks', () => {
  const workflow = readFileSync('.github/workflows/ci.yml', 'utf8');
  for (const name of ['typecheck', 'test', 'test-e2e', 'build-prod']) {
    const block = new RegExp('\\n  ' + name + ':\\n([\\s\\S]*?)(?=\\n  [a-z][^ ]*:|$)').exec(workflow)?.[1];
    assert.ok(block, name);
    assert.match(block, /^    timeout-minutes: 90$/m);
    const steps = [...block.matchAll(/^        timeout-minutes: (\d+)$/gm)].map(match => Number(match[1]));
    assert.ok(steps.includes(70)); assert.ok(steps.reduce((a, b) => a + b, 0) < 90);
    if (name.startsWith('test')) assert.ok(steps.includes(5));
  }
  const demo = readFileSync('.github/workflows/demo-pages.yml', 'utf8').split('\n  deploy:')[0];
  assert.match(demo, /timeout-minutes: 25/);
  assert.deepEqual([...demo.matchAll(/^        timeout-minutes: (\d+)$/gm)].map(m => Number(m[1])), [2, 18, 2, 2]);
  assert.ok(2 + 18 + 2 + 2 < 25);
});
// These five existing arithmetic controls were outside Root's configured globs.
// Keep their vectors, but give them a real owner in the existing Node build lane.
test('does not delay when quota covers the case, including the exact boundary', () => {
  assert.equal(quotaDelayMs([observation('200', '60')], 1000), 0);
});
test('waits through the genuine reset with a small rounding margin, even after 429', () => {
  assert.equal(quotaDelayMs([observation('0', '60')], 1000), 59_200);
});
test('waits once for the latest independent GET/auth window, rather than summing waits', () => {
  assert.equal(quotaDelayMs([observation('20', '60'), observation('30', '65', 60)], 1000), 64_200);
});
test('does not delay for expired windows or hosts with no limiter headers', () => {
  assert.equal(quotaDelayMs([observation('0', '1'), { headers: {}, reserve: 200 }], 2000), 0);
});
test('fails on malformed applicable headers instead of silently disabling scheduling', () => {
  assert.throws(() => quotaDelayMs([observation('NaN', '60')], 1000), /Invalid server quota headers/);
  assert.throws(() => quotaDelayMs([observation('0', '-1')], 1000), /Invalid server quota headers/);
});

test('bounds and disposes quota requests while rechecking genuine headers, not retrying bodies', async () => {
  let calls = 0, disposed = 0;
  const peer = { get: async (_url, options) => {
    calls++; assert.ok(options.timeout > 0 && options.timeout <= 5000);
    return { headers: () => ({ 'ratelimit-remaining': calls <= 2 ? '0' : '300', 'ratelimit-reset': '0' }),
      dispose: async () => { disposed++; } };
  } };
  await reserveQuota(peer, '', 200, performance.now() + 2000);
  assert.equal(calls, 4); assert.equal(disposed, 4);
  let admitted = false;
  await assert.rejects(reserveQuota({ get: async () => { admitted = true; } }, '', 200, performance.now() - 1), /deadline exhausted/);
  assert.equal(admitted, false);
});
test('cancels a quota wait without its private reason and refuses a reset outside the budget', async () => {
  let reads = 0, disposed = 0;
  const peer = { get: async () => { reads++; return { headers: () => ({ 'ratelimit-remaining': '0', 'ratelimit-reset': String(Math.ceil(Date.now() / 1000) + 3600) }), dispose: async () => { disposed++; } }; } };
  const controller = new AbortController();
  const pending = reserveQuota(peer, '', 200, performance.now() + 60_000, controller.signal);
  const timer = setTimeout(() => controller.abort('synthetic-private-quota-reason'), 20);
  try { await assert.rejects(pending, error => error.name === 'AbortError' && !JSON.stringify(error).includes('synthetic-private-quota-reason')); }
  finally { clearTimeout(timer); }
  assert.equal(reads, 2); assert.equal(disposed, 2);
  await assert.rejects(reserveQuota(peer, '', 200, performance.now() + 30), /deadline exhausted/);
});
test('preserves deadline exhaustion after response disposal before starting a quota wait', async t => {
  let reads = 0, disposed = 0;
  t.mock.method(performance, 'now', () => disposed === 2 ? 20 : 10);
  const peer = { get: async (_url, options) => {
    reads++; assert.equal(options.timeout, 10);
    return { headers: () => ({ 'ratelimit-remaining': '0', 'ratelimit-reset': '0' }),
      dispose: async () => { disposed++; } };
  } };
  await assert.rejects(reserveQuota(peer, '', 200, 20), { message: 'Quota admission deadline exhausted.' });
  assert.equal(reads, 2); assert.equal(disposed, 2);
});
test('native quota request timeout retires a real loopback read before its outer owner', async () => {
  let closed;
  const retired = new Promise(resolve => { closed = resolve; });
  const server = createServer((_req, response) => { response.on('close', closed); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const context = await request.newContext();
  try {
    await assert.rejects(reserveQuota(context, `http://127.0.0.1:${server.address().port}`, 200, performance.now() + 100), /Quota admission request failed/);
    // Observe actual socket retirement, not merely the timeout rejection.
    let timer;
    await Promise.race([retired, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Quota read did not retire.')), 1000); })]).finally(() => clearTimeout(timer));
    const following = await request.newContext(); await following.dispose();
  } finally { await context.dispose(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
});
