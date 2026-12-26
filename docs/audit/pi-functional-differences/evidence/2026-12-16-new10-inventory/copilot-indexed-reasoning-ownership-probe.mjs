import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stream as pi16 } from '/old/node_modules/@earendil-works/pi-ai/dist/api/openai-completions.js';
import { normalizeContext as context16 } from '/old/node_modules/@earendil-works/pi-ai/dist/utils/transcript.js';
import { stream as pi18 } from './node_modules/@earendil-works/pi-ai/dist/api/openai-completions.js';
import { normalizeContext as context18 } from './node_modules/@earendil-works/pi-ai/dist/utils/transcript.js';
import { EncryptedCredentialStore, ExtensionRegistry, GitHubCopilotProvider, JsonlSessionStore, ProviderCredentialService, SessionManager,
  closeProviderNetworkDispatchers, serializeSessionForExport } from '/app/packages/core/dist/index.js';
import { streamProviderTurn } from '/app/packages/core/dist/agent/provider-turn.js';
import { runToolLoop } from '/app/packages/core/dist/agent/tool-loop.js';

const indexed = process.argv.includes('--indexed');

const provider = 'github-copilot', api = 'openai-completions', model = 'gemini-4-neon';
const endpoint = 'https://api.individual.githubcopilot.com/chat/completions';
const token = owner => `disposable-indexed-credential-${owner}`;
const first = 'synthetic-signature-index-zero', second = 'synthetic-signature-index-one';
const read = async pin => JSON.parse(await readFile(`/catalogues/${pin}/github-copilot.json`, 'utf8'))[api][`chat:${model}`];
const root = await mkdtemp(join(tmpdir(), 'aih-copilot-indexed-probe-'));
let requests = 0;
try {
  const results = [];
  for (const shape of ['mixed', 'both-signature-only']) {
    const user = content => ({ role: 'user', content, timestamp: 0 });
    const delta = (fields, finish_reason = null) => ({ choices: [{ index: 0, delta: fields, finish_reason }] });
    const details = [{ type: 'reasoning.text', index: 0, ...(shape === 'mixed' ? { text: 'Visible detail' } : { text: null }), signature: first },
      { type: 'reasoning.text', index: 1, signature: second }];
    let last;
    const peer = async (target, init) => {
      assert.equal(String(target instanceof Request ? target.url : target), endpoint);
      const bearer = new Headers(init.headers).get('authorization');
      assert([token('a'), token('b')].some(key => bearer === `Bearer ${key}`));
      const body = JSON.parse(String(init.body)), assistant = body.messages.find(row => row.role === 'assistant');
      assert.equal(body.model, model); requests++;
      last = { bearer, details: assistant?.reasoning_details };
      const events = [...(assistant ? [] : details.map(detail => delta({ reasoning_details: [detail] }))), delta({ content: 'ok' }, 'stop')];
      return new Response(events.map(event => `data: ${JSON.stringify(event)}\n\n`).join('') + 'data: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } });
    };
    globalThis.fetch = peer;
    const expectWire = (owner, projected) => {
      assert.equal(last.bearer, `Bearer ${token(owner)}`);
      assert.deepEqual(last.details, projected);
    };
    const normalized = details.map(detail => ({ ...detail, text: detail.text ?? '' }));
    for (const [pin, stream, context] of [['old', pi16, context16], ['new', pi18, context18]]) {
      const profile = await read(pin);
      const call = (messages, owner) => stream(profile, context({ messages }), { apiKey: token(owner), fetch: peer, cacheRetention: 'none', maxRetries: 0 }).result();
      const initial = await call([user('Initial')], 'a');
      assert.equal(initial.stopReason, 'stop', initial.errorMessage);
      expectWire('a', undefined);
      for (const owner of ['a', 'b']) {
        const result = await call([user('Initial'), JSON.parse(JSON.stringify(initial)), user('Next')], owner);
        assert.equal(result.stopReason, 'stop', result.errorMessage);
        expectWire(owner, pin === 'new' ? normalized : shape === 'mixed' ? [normalized[0]] : undefined);
      }
    }

    const dir = join(root, shape), store = new JsonlSessionStore(join(dir, 'sessions'));
    const open = () => new ProviderCredentialService({ store: new EncryptedCredentialStore(join(dir, 'credentials.enc'), 'synthetic-indexed-probe-master') });
    let credentials = open(); await credentials.load();
    const publish = owner => credentials.setOAuth(provider, { accessToken: token(owner), refreshToken: `disposable-indexed-grant-${owner}`, expiresAt: Date.now() + 3_600_000,
      subscription: { provider, availableModelIds: [model] } });
    await publish('a');
    const adapter = new GitHubCopilotProvider({ type: provider, model }, async signal => (await credentials.resolve(provider, { env: {}, subscriptionProvider: provider, signal })).credential);
    const manager = new SessionManager({ store }), { id } = await manager.create();
    const registry = new ExtensionRegistry();
    const dispatch = async (source, content) => {
      await source.addMessage(id, { role: 'user', content });
      assert.equal(await runToolLoop({ sessionId: id, sessionManager: source, extensionRegistry: registry, tools: [],
        toolContext: { sessionManager: source, currentSessionId: id, notify() {} },
        streamTurn: messages => streamProviderTurn({ provider: adapter, providerName: provider, model, routeReason: 'user',
          sessionId: id, sessionManager: source, messages, tools: [], extensionRegistry: registry, maxRetries: 0, cacheWarming: 'off' }) }), 'ok');
    };
    await dispatch(manager, 'Initial');
    expectWire('a', undefined);
    const saved = await readFile(store.getSessionFilePath(id), 'utf8');
    assert(saved.includes(first)); assert.equal(saved.includes(second), indexed);
    const cold = new SessionManager({ store }); await cold.loadFromStore(id); credentials = open(); await credentials.load();
    const session = cold.get(id);
    const ordinary = JSON.stringify(serializeSessionForExport(session));
    const explicit = JSON.stringify(serializeSessionForExport(session, { includeOpaqueContinuations: true }));
    for (const signature of [first, second]) assert(!ordinary.includes(signature));
    assert(explicit.includes(first)); assert.equal(explicit.includes(second), indexed);
    const expected = indexed ? normalized : [normalized[0]];
    await dispatch(cold, 'Same authorization'); expectWire('a', expected);
    await publish('b');
    await dispatch(cold, 'Replacement authorization'); expectWire('b', expected);
    results.push({ shape, pi16ReplacementIndexes: shape === 'mixed' ? [0] : [], pi18ReplacementIndexes: [0, 1],
      nativeReplacementIndexes: last.details.map(detail => detail.index), nativeOrdinaryExportSignatureCount: 0,
      nativeExplicitExportSignatureCount: indexed ? 2 : 1 });
  }
  assert.equal(requests, 18);
  let archivedProjections = 0;
  if (indexed) {
    const { indexedCopilotArchiveBlocks } = await import('/app/packages/cli/src/cli/fixtures/copilot-indexed-archive.mjs');
    const { parseOpenAIReasoningDetail, appendOpenAIReasoningDetail } = await import('./node_modules/@earendil-works/pi-ai/dist/api/openai-completions-reasoning.js');
    const archive = JSON.parse(await readFile('/app/tests/fixtures/github-copilot-continuation-reference.json', 'utf8'));
    for (const row of archive.rows.filter(row => row.api === api && row.lane === 'details')) {
      // Some archived Copilot IDs are not in either released catalogue. Check the decoder, not model availability.
      const actual = [];
      for (const raw of row.seed.events.flatMap(event => event.choices?.flatMap(choice => choice.delta?.reasoning_details ?? []) ?? [])) {
        const detail = parseOpenAIReasoningDetail(raw);
        if (detail) appendOpenAIReasoningDetail(actual, detail);
      }
      const expected = indexedCopilotArchiveBlocks(row.seed.blocks).find(block => block.type === 'reasoning');
      // The pinned decoder leaves optional keys set to undefined before JSON persistence.
      assert.deepEqual(JSON.parse(JSON.stringify(actual)), JSON.parse(expected.thinkingSignature));
      archivedProjections++;
    }
    assert.equal(archivedProjections, 6);
  }
  console.log(JSON.stringify({ cases: results, requests, archivedProjections, network: 'none' }));
} finally { await closeProviderNetworkDispatchers(); await rm(root, { force: true, recursive: true }); }
