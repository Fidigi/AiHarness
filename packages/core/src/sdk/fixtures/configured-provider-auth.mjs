import assert from 'node:assert/strict';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
const { createAgentSession, EncryptedCredentialStore, ProviderCredentialService } = await import(process.argv[2]);
const cwd = process.cwd(), agent = process.env.AI_HARNESS_AGENT_DIR;
const file = path.join(agent, 'credentials.enc');
const creds = new ProviderCredentialService({ store: new EncryptedCredentialStore(file, process.env.AI_HARNESS_MASTER_KEY) });
const anthropic = { accessToken: 'fixture-expired', refreshToken: 'fixture-refresh', expiresAt: 1,
  subscription: { provider: 'anthropic', grantId: '12345678-1234-4234-8234-123456789abc' } };
await creds.setOAuth('anthropic', anthropic);
const records = [];
const model = 'claude-sonnet-4-6';
let enterRefresh, releaseRefresh;
globalThis.fetch = async (url, init) => {
  const endpoint = String(url);
  records.push(endpoint);
  if (endpoint === 'https://platform.claude.com/v1/oauth/token') {
    assert.equal(JSON.parse(init.body).refresh_token, 'fixture-refresh');
    if (enterRefresh) {
      enterRefresh();
      await new Promise(resolve => { releaseRefresh = resolve; });
    }
    return Response.json({ access_token: 'fixture-new-secret', refresh_token: 'fixture-new-refresh', expires_in: 3600 });
  }
  if (endpoint === 'https://sdk-fixture.invalid/v1/messages') {
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer fixture-new-secret');
    const events = [
      { type: 'message_start', message: { id: 'sdk-fixture', type: 'message', role: 'assistant', model, content: [], usage: { input_tokens: 5 } } },
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Synthetic subscription reply' } },
      { type: 'content_block_stop', index: 0 },
      { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 2 } },
      { type: 'message_stop' },
    ];
    return new Response(events.map(event => `data: ${JSON.stringify(event)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });
  }
  throw new Error('Unexpected request in synthetic SDK fixture: ' + endpoint);
};

await writeFile(path.join(agent, 'settings.json'), JSON.stringify({ defaultProvider: 'deepseek', defaultModel: 'deepseek-chat', defaultTools: [] }));
const before = await readFile(file);
process.env.AI_HARNESS_OFFLINE = '1';
const offline = await createAgentSession();
try {
  assert.equal(offline.snapshot().providerConfig.type, 'deepseek');
  assert.ok(offline.models().some(row => row.provider === 'deepseek' && row.id === 'deepseek-chat'));
  assert.ok(!offline.models().some(row => row.provider === 'anthropic'));
  await assert.rejects(offline.setModel({ provider: 'anthropic', id: model }), /unavailable/);
} finally { await offline.dispose(); }
assert.deepEqual(records, []);
assert.deepEqual(await readFile(file), before);
delete process.env.AI_HARNESS_OFFLINE;
const sdk = await createAgentSession();
try {
  assert.equal(sdk.snapshot().providerConfig.type, 'deepseek');
  assert.ok(sdk.models().some(row => row.provider === 'anthropic' && row.id === model));
  assert.deepEqual(records, []);
  assert.deepEqual(await readFile(file), before);
  await sdk.setModel({ provider: 'anthropic', id: model });
  assert.deepEqual(records, ['https://platform.claude.com/v1/oauth/token']);
  await creds.load();
  assert.equal(creds.readStoredCredential('anthropic').accessToken, 'fixture-new-secret');
  assert.equal((await sdk.promptAndWait('Synthetic subscription prompt')).phase, 'completed');
  assert.equal(sdk.messages().at(-1).content, 'Synthetic subscription reply');
  assert.deepEqual(records, ['https://platform.claude.com/v1/oauth/token', 'https://sdk-fixture.invalid/v1/messages']);
  assert.ok(!(await readFile(path.join(agent, 'sessions', `${sdk.id}.jsonl`), 'utf8')).includes('fixture-new-secret'));
  await sdk.setModel({ provider: 'deepseek', id: 'deepseek-chat' });
  await creds.setOAuth('anthropic', anthropic);
  const expired = await readFile(file), entered = new Promise(resolve => { enterRefresh = resolve; });
  const pending = assert.rejects(sdk.setModel({ provider: 'anthropic', id: model }), /unavailable|retired/);
  await entered;
  await rename(cwd, cwd + '-retired');
  await mkdir(cwd);
  releaseRefresh();
  await pending;
  assert.equal(sdk.snapshot().providerConfig.type, 'deepseek');
  assert.deepEqual(await readFile(file), expired);
} finally { await sdk.dispose(); }
console.log('configured SDK provider auth witness');
