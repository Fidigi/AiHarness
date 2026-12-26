// Identical final declarations and conversation, different first availability of an unused tool.
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { stream } from './node_modules/@earendil-works/pi-ai/dist/api/openai-completions.js';
import { FireworksProvider, OpenCodeProvider, JsonlSessionStore, SessionManager, ExtensionRegistry, streamProviderTurn } from '/app/packages/core/dist/index.js';
const api = 'openai-completions', calls = [], approved = process.argv.includes('--approved');
const tool = name => ({ name, description: name, parameters: { type: 'object', properties: {}, required: [] } });
const read = tool('inspect'), write = tool('publish'), current = [read, write];
const route = slot => ({ apiKey: `synthetic-key-${slot}`, baseUrl: `https://synthetic-${slot}.invalid/v1` });
const user = content => ({ role: 'user', content, timestamp: 0 });
globalThis.fetch = async (target, init) => {
  const body = JSON.parse(String(init.body)), headers = new Headers(init.headers);
  const slot = new URL(target).hostname === 'synthetic-a.invalid' ? 'a' : 'b';
  assert.equal(String(target), route(slot).baseUrl + '/chat/completions');
  assert.equal(headers.get('authorization'), `Bearer ${route(slot).apiKey}`);
  assert(!JSON.stringify(body).includes('synthetic-key-'));
  if (body.messages.some(row => row.content === 'replace')) {
    assert.equal(body.tools.find(t => t.function.name === 'publish').function.description, 'replacement');
    assert.equal(JSON.stringify(body).includes('"description":"publish"'), false);
  }
  const names = tools => (tools ?? []).map(t => t.function.name);
  calls.push({ slot, model: body.model, root: names(body.tools), transcript: body.messages.map(m => m.tools ? [m.role, names(m.tools)] : [m.role, m.content]) });
  const event = { model: body.model, choices: [{ index: 0, delta: { content: 'ok' }, finish_reason: 'stop' }], usage: { prompt_tokens: 4, completion_tokens: 1 } };
  return new Response(`data: ${JSON.stringify(event)}\n\ndata: [DONE]\n\n`, { headers: { 'content-type': 'text/event-stream' } });
};
const root = await mkdtemp('/tmp/aih-kimi-history-');
try {
  for (const [provider, Adapter] of [['fireworks', FireworksProvider], ['opencode', OpenCodeProvider]]) {
    const rows = async pin => JSON.parse(await readFile(`/catalogues/${pin}/${provider}.json`, 'utf8'))[api];
    const old = await rows('old'), changed = Object.entries(await rows('new')).filter(([key, row]) => !old[key] && row.compat?.supportsMidConvoSystemMessages && row.compat.supportsMidConvoToolAdditions);
    assert.equal(changed.length, provider === 'fireworks' ? 3 : 1);
    for (const [, profile] of changed) {
      const model = profile.id;
      for (const later of [false, true]) {
        const initial = later ? [read] : current;
        const messages = [{ role: 'system', content: 'guard', timestamp: 0, toolsAdded: initial }, user('first')];
        const pi = async slot => {
          const answer = await stream({ ...profile, baseUrl: route(slot).baseUrl }, { messages }, { apiKey: route(slot).apiKey, maxTokens: 64, maxRetries: 0 }).result();
          assert.equal(answer.stopReason, 'stop', answer.errorMessage); return answer;
        };
        messages.push(await pi('a'), user('next'));
        if (later) messages.push({ role: 'system', content: '', timestamp: 1, toolsAdded: [write] });
        messages.push(await pi('a'), user('after replacement'));
        messages.push(await pi('b')); const reference = calls.at(-1);
        assert.deepEqual(reference.root, later ? ['inspect'] : ['inspect','publish']);
        const transcript = [['system','guard'], ['user','first'], ['assistant','ok'], ['user','next']];
        const tail = [['assistant','ok'], ['user','after replacement']];
        assert.deepEqual(reference.transcript, [...transcript, ...(later ? [['system',['publish']]] : []), ...tail]);
        const store = new JsonlSessionStore(root);
        let manager = new SessionManager({ store }); const { id } = await manager.create();
        const turn = async (slot, content, tools) => {
          await manager.addMessage(id, { role: 'user', content });
          const history = manager.getEffectiveContext(id).filter(e => e.type === 'message').map(e => ({ ...e, timestamp: new Date(e.timestamp) }));
          const result = await streamProviderTurn({ provider: new Adapter({ type: provider, model, ...route(slot) }), providerName: provider, model,
            sessionManager: manager, sessionId: id, messages: history, extensionRegistry: new ExtensionRegistry(), systemPrompt: 'guard', tools, maxTokens: 64, cacheWarming: 'off' });
          assert.equal(result.content, 'ok');
          await manager.addMessage(id, { role: 'assistant', content: result.content, api: result.api, provider: result.provider, model: result.model });
        };
        await turn('a', 'first', initial);
        await turn('a', 'next', current);
        manager = new SessionManager({ store }); await manager.loadFromStore(id);
        assert.deepEqual(manager.getSessionLoadout(id).tools.map(t => t.name), ['inspect','publish']);
        const loadouts = (await manager.getActiveBranchEntries(id)).filter(e => e.type === 'loadout');
        assert.deepEqual(loadouts[0].changes.tools.map(t => t.name), initial.map(t => t.name));
        await turn('b', 'after replacement', current);
        assert.deepEqual(calls.at(-1), approved ? reference : { slot: 'b', model, root: ['inspect','publish'], transcript: [...transcript, ...tail] });
        if (approved && later) {
          const replacement = { ...write, description: 'replacement' }, extra = tool('later');
          for (const [content, tools, toolsRemoved, toolsAdded] of [
            ['remove', [read], [{ name: 'publish' }], []], ['restore', current, [], [write]],
            ['replace', [read, replacement], [{ name: 'publish' }], [replacement]],
            ['append', [read, replacement, extra], [], [extra]],
          ]) {
            if (content === 'remove') {
              messages.push({ role: 'system', content: 'late guidance', timestamp: 2 });
              await manager.addMessage(id, { role: 'system', content: 'late guidance' });
            }
            messages.push(user(content), { role: 'system', content: '', timestamp: 3, toolsRemoved, toolsAdded });
            messages.push(await pi('b')); const expected = calls.at(-1);
            assert.deepEqual(expected.root, content === 'remove' ? ['inspect'] : ['inspect','publish']);
            assert.deepEqual(expected.transcript.filter(([role, value]) => role === 'system' && Array.isArray(value)),
              content === 'append' ? [['system',['later']]] : []);
            await turn('b', content, tools); assert.deepEqual(calls.at(-1), expected);
          }
        }
      }
      console.log({ provider, model, piDistinguishesAddition: true, nativeDistinguishesAddition: approved });
    }
  }
  assert.equal(calls.length, approved ? 80 : 48); console.log({ requests: calls.length });
} finally { await rm(root, { force: true, recursive: true }); }
