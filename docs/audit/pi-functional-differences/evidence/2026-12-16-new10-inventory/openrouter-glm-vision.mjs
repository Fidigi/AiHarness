// Real released codecs and QuickJS guests, with synthetic-only API keys and intercepted transport.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { ModelRuntime } from './node_modules/@earendil-works/pi-coding-agent/dist/core/model-runtime.js';
import { executeCodemode } from './node_modules/@earendil-works/pi-coding-agent/dist/extensions/codemode/execute.js';
import { OpenRouterProvider, SpecializedModels, closeProviderNetworkDispatchers, runCodemode } from '/app/packages/core/dist/index.js';
import { createConfiguredProviders, getConfiguredSpecializedProviders } from '/app/packages/cli/dist/providers/configured-providers.js';

const approved = process.argv.includes('--chat-only');
const id = '~z-ai/glm-latest', control = '~google/gemini-flash-latest';
const key = 'synthetic-openrouter-only', other = 'synthetic-deepseek-only', calls = [];
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6L3sAAAAASUVORK5CYII=';
const image = { type: 'image', data: png, mimeType: 'image/png' };
const url = `data:image/png;base64,${png}`;
const chatRows = async (version, file) => Object.values(JSON.parse(await readFile(`/catalogues/${version}/${file}`, 'utf8')))
  .flatMap(group => Object.values(group)).filter(row => row.type === 'chat');
const transitions = [];
for (const file of (await readdir('/catalogues/old')).filter(file => !file.startsWith('.') && file !== 'radius.json')) {
  const old = await chatRows('old', file), current = await chatRows('new', file);
  for (const row of current) {
    const prior = old.find(entry => entry.id === row.id && entry.api === row.api);
    if (prior && row.input.includes('image') !== prior.input.includes('image')) transitions.push([file, row.id, row.input.includes('image')]);
  }
}
assert.deepEqual(transitions, [['openrouter.json', id, true]]);
const root = await mkdtemp('/tmp/aih-openrouter-glm-');
globalThis.fetch = async (target, init) => {
  assert.equal(target instanceof Request ? target.url : String(target), 'https://openrouter.ai/api/v1/chat/completions');
  const headers = new Headers(init?.headers ?? target.headers);
  assert.equal(headers.get('authorization'), `Bearer ${key}`);
  const body = JSON.parse(init?.body ?? await target.text());
  const images = body.messages.flatMap(m => Array.isArray(m.content) ? m.content.filter(p => p.type === 'image_url').map(p => p.image_url.url) : []);
  assert.deepEqual(images, images.length ? [url] : []);
  calls.push({ model: body.model, images: images.length });
  const text = '{"label":"yes"}', usage = { prompt_tokens: 4, completion_tokens: 1, total_tokens: 5 };
  const frame = { id: 'm', model: body.model, usage, choices: [{ index: 0, finish_reason: 'stop', [body.stream ? 'delta' : 'message']: { role: 'assistant', content: text } }] };
  return body.stream ? new Response(`data: ${JSON.stringify(frame)}\n\ndata: [DONE]\n\n`, { headers: { 'content-type': 'text/event-stream' } }) : Response.json(frame);
};
try {
  for (const [pin, dir] of [['old', '/old'], ['new', '/reference']]) {
    const { streamSimple } = await import(`${dir}/node_modules/@earendil-works/pi-ai/dist/api/openai-completions.js`);
    const model = (await chatRows(pin, 'openrouter.json')).find(m => m.id === id);
    const messages = [{ role: 'user', content: 'check', timestamp: 0 },
      { role: 'assistant', content: [{ type: 'toolCall', id: 'read1', name: 'read', arguments: {} }], provider: 'prior', api: 'openai-completions',
        model: 'prior-model', stopReason: 'toolUse', timestamp: 1, usage: { totalTokens: 10 } },
      { role: 'toolResult', toolCallId: 'read1', toolName: 'read', content: [{ type: 'text', text: 'result' }, image], isError: false, timestamp: 2 }];
    const reply = await streamSimple(model, { messages }, { apiKey: key, fetch: globalThis.fetch, maxRetries: 0, maxTokens: 64 }).result();
    assert.equal(reply.stopReason, 'stop', reply.errorMessage);
    assert.deepEqual(calls.at(-1), { model: id, images: pin === 'new' ? 1 : 0 });
  }
  const runtime = await ModelRuntime.create({ authPath: `${root}/auth.json`, modelsPath: null, allowModelNetwork: false });
  await runtime.setRuntimeApiKey('deepseek', other); await runtime.setRuntimeApiKey('openrouter', key);
  const currentChat = runtime.getModelOfType('chat', 'deepseek', 'deepseek-v4-pro'); assert(currentChat);
  for (const candidate of [id, `${id}:classifier`]) {
    const code = `await models.classify({ provider: 'openrouter', id: ${JSON.stringify(candidate)} }, { state: {}, images: [${JSON.stringify(image)}], questions: { ok: { type: 'bool', instructions: 'OK?', criteria: { true: 'OK', false: 'Not OK' } } } });`;
    const result = await executeCodemode('synthetic-call', { code }, undefined, undefined, { tools: [], model: currentChat, modelRegistry: runtime,
      sessionManager: { getSessionId: () => 'synthetic-session', getBranch: () => [] } }, { models: true });
    assert(result.isError, JSON.stringify(result)); assert.match(JSON.stringify(result), /not a classifier|Unknown classifier/);
    assert.equal(calls.length, 2);
  }
  for (const model of [id, control]) {
    const providers = createConfiguredProviders({ OPENROUTER_API_KEY: key, OPENROUTER_MODEL: model, DEEPSEEK_API_KEY: other });
    const openrouter = providers.get('openrouter'), deepseek = providers.get('deepseek');
    assert(openrouter instanceof OpenRouterProvider && deepseek); assert.equal(openrouter.getConfiguredModel(), model);
    const source = () => getConfiguredSpecializedProviders(providers); assert.equal(source().get('openrouter'), openrouter);
    const history = [{ role: 'user', id: 'u', content: 'check' }, { role: 'assistant', id: 'a', content: '', provider: 'prior', api: 'openai-completions',
      model: 'prior-model', toolCalls: [{ id: 'read1', name: 'read', input: {} }] },
    { role: 'tool', id: 't', name: 'read', toolCallId: 'read1', content: 'result', blocks: [{ type: 'image', mediaType: 'image/png', url }] }];
    const start = calls.length;
    const chat = openrouter.chat(history.map((m, n) => ({ ...m, timestamp: new Date(n) })));
    if (model === id && !approved) await assert.rejects(chat, /does not support images/);
    else {
      const answer = await chat;
      if (model === id) assert(Math.abs(answer.usage.costUsd - 0.000005) < 1e-12);
    }
    for (const auxiliary of [false, true]) {
      const provider = auxiliary ? deepseek : openrouter, specializedProviders = auxiliary ? source : undefined;
      const bridge = new SpecializedModels(provider, undefined, undefined, specializedProviders);
      const ref = `${auxiliary ? 'openrouter::' : ''}${model}:classifier`;
      const descriptor = bridge.getAvailableOfType('classifier').find(item => item.id === ref);
      assert(descriptor?.virtual, ref); assert.equal(descriptor.imageInput === true, model === control);
      for (const withImage of [false, true]) {
        const request = { model: ref, input: 'check', labels: ['yes', 'no'], ...(withImage ? { images: [{ mediaType: 'image/png', data: png }] } : {}) };
        const guest = await runCodemode({ code: `return (await models.classify(${JSON.stringify(request)})).label;`,
          context: { provider, specializedProviders }, tools: () => [], execute: async () => { throw Error('Unexpected tool'); } });
        const blocked = withImage && model === id;
        assert.equal(guest.isError, blocked, guest.content);
        assert.match(guest.content, blocked ? /image|failed/ : /yes$/);
      }
    }
    assert.deepEqual(calls.slice(start), (model === id ? approved ? [1, 0, 0] : [0, 0] : [1, 0, 1, 0, 1]).map(images => ({ model, images })));
  }
  console.log(JSON.stringify({ transitions, calls }));
} finally { await closeProviderNetworkDispatchers(); await rm(root, { force: true, recursive: true }); }
