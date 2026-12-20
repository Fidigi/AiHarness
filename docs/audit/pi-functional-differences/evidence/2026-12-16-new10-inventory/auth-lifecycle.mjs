// Run with the two released SDKs and emitted native packages in a disposable network-none container.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createConnection } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { InMemoryModelsStore } from '@earendil-works/pi-ai';
import { startOAuthCallbackServer as oldServer } from '/old/node_modules/@earendil-works/pi-ai/dist/auth/oauth/callback-server.js';
import { startOAuthCallbackServer as newServer } from './node_modules/@earendil-works/pi-ai/dist/auth/oauth/callback-server.js';
import { AuthStorage } from './node_modules/@earendil-works/pi-coding-agent/dist/core/auth-storage.js';
import { ModelRuntime } from './node_modules/@earendil-works/pi-coding-agent/dist/core/model-runtime.js';
import { ProviderCredentialService, EncryptedCredentialStore } from '/app/packages/core/dist/index.js';
import { loginAnthropic } from '/app/packages/cli/dist/security/anthropic-login.js';
import { loginOpenAICodexBrowser } from '/app/packages/cli/dist/security/codex-login.js';

const loopback = globalThis.fetch, root = await mkdtemp('/tmp/auth-lifecycle-'), agent = `${root}/agent`, file = `${agent}/credentials.enc`;
const master = 'synthetic-lifecycle-master', key = 'synthetic-lifecycle-key', issuer = 'anthropic';
const open = () => new ProviderCredentialService({ store: new EncryptedCredentialStore(file, master) });
let exchanges = 0;
globalThis.fetch = async () => { throw new Error('Unexpected request'); };
async function callback(redirect, code, state, expectedStatus) {
  const target = new URL(redirect); assert(['localhost', '127.0.0.1'].includes(target.hostname));
  target.hostname = '127.0.0.1'; target.search = new URLSearchParams({ code, state });
  const res = await loopback(target, { redirect: 'error', signal: AbortSignal.timeout(3000) });
  assert.equal(res.status, expectedStatus); assert.equal(res.headers.get('cache-control'), 'no-store'); return res.text();
}
async function withSpare(port, submit, shouldClose) {
  const spare = createConnection({ host: '127.0.0.1', port });
  try {
    await once(spare, 'connect'); const closed = once(spare, 'close').then(() => true);
    await submit(); assert.equal(await Promise.race([closed, delay(2000, false, { ref: false })]), shouldClose);
  } finally { spare.destroy(); }
}
async function pinned(start, current) {
  let port = 0;
  for (const step of [1, 2]) {
    const state = `state-${step}`, code = `synthetic-${step}`;
    const server = await start({ providerName: 'Example', host: '127.0.0.1', port, path: '/callback', state, complete: async value => value });
    port = Number(new URL(server.redirectUri).port);
    try {
      await withSpare(port, async () => {
        const wait = server.wait().finally(() => server.close());
        assert.match(await callback(server.redirectUri, code, state, 200), /Signed in to Example/);
        assert.equal(await wait, code);
      }, current);
    } finally { server.close(); }
  }
  console.log(`Pi ${current ? '1.8' : '1.6'} shared callback: two complete pages, spare closed within 2s=${current}`);
}
async function native(service, owner, port) {
  let previous;
  for (const step of [1, 2]) {
    const code = `synthetic-${owner}-${step}`, refresh = `refresh-${code}`;
    const access = owner === 'anthropic' ? `access-${code}` : 'e30.' + Buffer.from(JSON.stringify({
      'https://api.openai.com/auth': { chatgpt_account_id: `synthetic-account-${step}` },
    })).toString('base64url') + '.c3ludGhldGlj';
    const signal = AbortSignal.timeout(8000);
    let publishUrl;
    const ready = new Promise(resolve => { publishUrl = resolve; });
    const pending = owner === 'anthropic' ? loginAnthropic(service, owner, 'browser', publishUrl, signal)
      : loginOpenAICodexBrowser(service, owner, publishUrl, signal);
    const url = new URL(await Promise.race([ready, pending])), redirect = url.searchParams.get('redirect_uri'), state = url.searchParams.get('state');
    assert(state && state !== previous); assert.equal(Number(new URL(redirect).port), port);
    const before = exchanges;
    globalThis.fetch = async (target, init) => {
      assert.equal(String(target), owner === 'anthropic' ? 'https://platform.claude.com/v1/oauth/token' : 'https://auth.openai.com/oauth/token');
      const body = owner === 'anthropic' ? JSON.parse(init.body) : Object.fromEntries(new URLSearchParams(init.body));
      assert.equal(body.code, code); assert.equal(body.redirect_uri, redirect); exchanges++;
      return Response.json({ access_token: access, refresh_token: refresh, expires_in: 3600 });
    };
    await withSpare(port, async () => {
      assert.equal(await callback(redirect, code, previous ?? 'wrong', 400), 'Invalid authorization callback.');
      assert.equal(exchanges, before);
      assert.equal(await callback(redirect, code, state, 200), 'Authorization received. Return to AiHarness.');
      await pending;
    }, true);
    const reader = open(); await reader.load(); const stored = reader.readStoredCredential(owner);
    assert.equal(stored.subscription.provider, owner); assert.equal(stored.accessToken, access); assert.equal(stored.refreshToken, refresh);
    for (const secret of [access, refresh, code, state]) assert(!(await readFile(file)).includes(secret));
    assert.equal(exchanges, before + 1); previous = state;
  }
  console.log(`${owner}: two same-port logins, stale states refused, complete pages, spare sockets closed, encrypted reloads`);
}
try {
  await mkdir(agent); await mkdir(`${root}/work`);
  await pinned(oldServer, false); await pinned(newServer, true);
  const service = open(); await service.load();
  await native(service, issuer, 53692); await native(service, 'openai-codex', 1455); assert.equal(exchanges, 4);
  globalThis.fetch = async () => { throw new Error('Unexpected request'); };
  const initial = await readFile(file);
  for (const command of ['print-api-key', 'print-bearer-token']) {
    const child = spawnSync(process.execPath, ['/app/packages/cli/dist/index.js', 'auth', command, '--model', 'claude-sonnet-4-6'], {
      env: { HOME: root, AI_HARNESS_AGENT_DIR: agent, AI_HARNESS_MASTER_KEY: master, ANTHROPIC_API_KEY: key },
      cwd: `${root}/work`, encoding: 'utf8', timeout: 10000 });
    assert.equal(child.status, 2); assert.equal(child.stdout, ''); assert.match(child.stderr, /^Auth usage error/); assert(!child.stderr.includes(key));
    assert.deepEqual(await readFile(file), initial);
  }
  console.log('Both emitted auth print commands refused, encrypted bytes unchanged');
  const command = `test -f ${root}/ready && printf ${key}`, value = { type: 'api_key', key: `!${command}` };
  const credentials = AuthStorage.inMemory({ [issuer]: value });
  const runtime = await ModelRuntime.create({ credentials, modelsPath: null, modelsStore: new InMemoryModelsStore(), allowModelNetwork: false });
  assert.deepEqual(runtime.getProviderAuthStatus(issuer), { configured: false, source: 'stored' });
  assert.equal((await credentials.read(issuer)).key, undefined);
  const options = { env: { AI_HARNESS_ANTHROPIC_API_KEY_COMMAND: command } };
  await assert.rejects(service.resolve(issuer, options), { code: 'command-failed' });
  const listModels = () => {
    const child = spawnSync(process.execPath, ['/app/packages/cli/dist/index.js', '--approve', '--no-extensions', '--no-context-files', '--list-models', 'openai'], {
      env: { HOME: root, AI_HARNESS_AGENT_DIR: agent, AI_HARNESS_OPENAI_API_KEY_COMMAND: command, OPENAI_BASE_URL: 'http://127.0.0.1:1/v1' },
      cwd: `${root}/work`, encoding: 'utf8', timeout: 10000 });
    assert.equal(child.signal, null); assert(!(child.stdout + child.stderr).includes(key)); return child;
  };
  const failed = listModels(); assert.equal(failed.status, 1); assert(!failed.stdout.includes('gpt-'));
  await writeFile(`${root}/ready`, 'ready');
  const retried = listModels(); assert.equal(retried.status, 0); assert.match(retried.stdout, /gpt-/);
  console.log('Emitted CLI: failed command refused startup, same command recovered in next model listing');
  assert.equal((await credentials.read(issuer)).key, undefined);
  await credentials.modify(issuer, async () => value); assert.equal((await credentials.read(issuer)).key, key);
  assert.equal(await service.resolve(issuer, { ...options, allowCommands: false }), undefined);
  const recovered = await service.resolve(issuer, options);
  assert.equal(recovered.descriptor.source, 'command'); assert.equal(recovered.credential.apiKey, key);
  assert.deepEqual(await readFile(file), initial);
  console.log('Pi stored command recovered after re-save; native command recovered on next admitted resolution without fallback');
} finally { await rm(root, { force: true, recursive: true }); }
