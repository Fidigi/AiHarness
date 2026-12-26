import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { JsonlSessionStore, SessionManager, OpenAICodexProvider, closeProviderNetworkDispatchers } from '/app/packages/core/dist/index.js';
import { buildProviderToolHistory } from '/app/packages/core/dist/providers/provider-tool-history.js';

const root = await mkdtemp(join(tmpdir(), 'aih-oauth-loadout-probe-'));
const provider = 'openai-codex', api = 'openai-codex-responses', model = 'gpt-6.2-sol';
const account = ['synthetic-a', 'synthetic-b'];
const credential = accountId => ({ version: 1, type: 'oauth', expiresAt: Date.now() + 60_000,
  accessToken: 'e30.' + Buffer.from(JSON.stringify({ 'https://api.openai.com/auth': { chatgpt_account_id: accountId } })).toString('base64url') + '.fixture',
  refreshToken: `disposable-${accountId}`, subscription: { provider, accountId } });
let current = credential(account[0]);
const requests = [];
globalThis.fetch = async (target, init) => {
  const url = new URL(String(target)), headers = new Headers(init.headers);
  assert.equal(url.origin, 'https://chatgpt.com');
  assert.equal(headers.get('chatgpt-account-id'), current.subscription.accountId);
  assert.equal(headers.get('authorization'), `Bearer ${current.accessToken}`);
  if (url.pathname === '/backend-api/codex/models') {
    assert.equal(url.search, '?client_version=0.167.2');
    return Response.json({ models: [{ slug: model, visibility: 'list' }] });
  }
  assert.equal(url.pathname, '/backend-api/codex/responses');
  requests.push({ account: current.subscription.accountId, body: JSON.parse(String(init.body)) });
  const response = { id: 'resp_fixture', status: 'completed', output: [{ type: 'message', id: 'msg_fixture', role: 'assistant',
    status: 'completed', content: [{ type: 'output_text', text: 'Ready', annotations: [] }] }],
    usage: { input_tokens: 4, output_tokens: 2, total_tokens: 6 } };
  return new Response(`data: ${JSON.stringify({ type: 'response.completed', response })}\n\n`, { headers: { 'content-type': 'text/event-stream' } });
};
try {
  const store = new JsonlSessionStore(root);
  const first = new SessionManager({ store }), { id } = await first.create();
  const sdk = new OpenAICodexProvider({ type: provider, model }, async () => current);
  const tool = { name: 'synthetic_tool', description: 'Synthetic historical definition', parameters: { type: 'object' } };
  const loadout = { provider, model, tools: [tool], thinking: null, systemPrompt: '' };
  const messages = manager => manager.getEffectiveContext(id).flatMap(entry => entry.type === 'message'
    ? [{ ...entry, timestamp: new Date(entry.timestamp) }] : []);
  await first.addMessage(id, { role: 'user', content: 'First' });
  await first.recordSessionLoadout(id, loadout);
  const reply = await sdk.chat(messages(first), { tools: [tool] });
  assert.equal(reply.content, 'Ready');
  await first.addMessage(id, { role: 'assistant', content: reply.content, blocks: reply.blocks, provider: reply.provider, api: reply.api, model: reply.model });
  const second = new SessionManager({ store }); await second.loadFromStore(id);
  await second.addMessage(id, { role: 'user', content: 'Continue' });
  await second.recordSessionLoadout(id, { ...loadout, tools: [] });
  const path = await second.getActiveBranchEntries(id);
  assert(path.some(entry => entry.type === 'loadout' && entry.changes.tools?.some(item => item.name === tool.name)));
  const candidates = () => buildProviderToolHistory(provider, model, messages(second), path, [], api);
  const owned = candidates();
  current = credential(account[1]);
  const switched = candidates();
  assert.deepEqual(switched, owned);
  assert.deepEqual(switched.initial, [tool]);
  assert.deepEqual(switched.updates, [{ before: undefined, added: [], removed: [tool.name] }]);
  assert.deepEqual(switched.current, []);
  const publicReply = await sdk.chat(messages(second));
  assert.equal(publicReply.content, 'Ready');
  assert.deepEqual(requests.map(request => request.account), account);
  assert(requests[0].body.tools.some(item => item.name === tool.name));
  assert(!JSON.stringify(requests[1].body).includes(tool.name)); // existing Codex does not project the candidates
  console.log(JSON.stringify({ accounts: account.length, inferenceRequests: requests.length, coldJournal: true,
    indistinguishableRemovedToolCandidates: 1, transmittedToSecondAccount: 0 }));
} finally { await closeProviderNetworkDispatchers(); await rm(root, { recursive: true, force: true }); }
