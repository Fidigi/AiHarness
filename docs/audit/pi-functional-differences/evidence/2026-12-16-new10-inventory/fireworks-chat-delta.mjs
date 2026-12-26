import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';
import { streamSimple as oldA } from '/old/node_modules/@earendil-works/pi-ai/dist/api/anthropic-messages.js';
import { streamSimple as newA } from './node_modules/@earendil-works/pi-ai/dist/api/anthropic-messages.js';
import { streamSimple as newC } from './node_modules/@earendil-works/pi-ai/dist/api/openai-completions.js';
import { clampThinkingLevel as oldClamp } from '/old/node_modules/@earendil-works/pi-ai/dist/models.js';
import { clampThinkingLevel, getSupportedThinkingLevels as levels } from './node_modules/@earendil-works/pi-ai/dist/models.js';
import { FireworksProvider, getSupportedThinkingLevels } from '/app/packages/core/dist/index.js';
const read = pin => Object.values(JSON.parse(readFileSync(`/catalogues/${pin}/fireworks.json`, 'utf8'))).flatMap(rows => Object.values(rows));
const before = process.argv.includes('--before'), old = read('old'), delta = read('new').filter(row => !old.some(item => isDeepStrictEqual(item, row)));
assert.equal(delta.length, 20);
const apiKey = 'synthetic-only-fireworks', user = { role: 'user', content: 'probe', timestamp: 0 }, calls = [];
globalThis.fetch = async (target, init) => {
  const body = JSON.parse(String(init.body)), headers = new Headers(init.headers), url = String(target).replace(/\?beta=true$/, ''), a = url.endsWith('/messages');
  assert.equal(url, `https://api.fireworks.ai/inference/v1/${a ? 'messages' : 'chat/completions'}`);
  assert.equal(headers.get(a ? 'x-api-key' : 'authorization'), a ? apiKey : `Bearer ${apiKey}`);
  assert.equal(headers.get(a ? 'authorization' : 'x-api-key'), null);
  const { model, max_tokens, max_completion_tokens, thinking, output_config, reasoning_effort, stream } = body;
  calls.push({ url, model, max_tokens, max_completion_tokens, thinking, output_config, reasoning_effort, stream,
    affinity: ['session_id', 'x-client-request-id', 'x-session-affinity'].map(name => headers.get(name)) });
  const frames = a ? [{ type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model, content: [],
    usage: { input_tokens: 8, output_tokens: 0, cache_read_input_tokens: 2 } } },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'OK' } }, { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 2 } }, { type: 'message_stop' }]
    : [{ model, choices: [{ index: 0, delta: { content: 'OK' }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12, prompt_tokens_details: { cached_tokens: 2 } } }];
  return new Response(frames.map(event => (a ? `event: ${event.type}\n` : '') + `data: ${JSON.stringify(event)}\n\n`).join('') + (a ? '' : 'data: [DONE]\n\n'), { headers: { 'content-type': 'text/event-stream' } });
};
const native = new FireworksProvider({ type: 'fireworks', apiKey });
let missing = 0, pairs = 0, prior = 0;
for (const model of delta) {
  const previous = old.find(row => row.id === model.id), row = native.getPublishedModels().find(row => row.id === model.id);
  if (!row) missing++;
  if (!before) {
    assert.deepEqual([row.name, row.api, row.contextWindow, row.capabilities.imageInput, row.capabilities.reasoning],
      [model.name, model.api, model.contextWindow, model.input.includes('image'), model.reasoning]);
    assert.deepEqual(getSupportedThinkingLevels('fireworks', model.id, undefined, native), levels(model));
    if (model.id === 'accounts/fireworks/routers/kimi-latest') {
      assert.deepEqual({ ...previous, name: model.name }, model);
      assert.equal(row.maxOutputTokens, 131072);
      assert.deepEqual(row.pricing, { inputPerMillion: 3, outputPerMillion: 15, cacheReadPerMillion: 0.3, cacheWritePerMillion: 0 });
    } else {
      assert.equal(row.maxOutputTokens, model.maxTokens);
      assert.deepEqual(row.pricing, { inputPerMillion: model.cost.input, outputPerMillion: model.cost.output, cacheReadPerMillion: model.cost.cacheRead, cacheWritePerMillion: model.cost.cacheWrite });
    }
  }
  const summary = [];
  for (const thinking of [undefined, 'off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']) {
    const options = { sessionId: 'fw-synthetic', cacheRetention: thinking === 'off' ? 'none' : 'short',
      ...(thinking === undefined || model.id.includes('lightning') ? {} : { maxTokens: 20000 }) };
    const pinned = async (stream, clamp, profile) => {
      const level = thinking && clamp(profile, thinking);
      const result = await stream(profile, { messages: [user] }, { ...options, apiKey, maxRetries: 0, reasoning: level === 'off' ? undefined : level, fetch: globalThis.fetch }).result();
      assert.equal(result.stopReason, 'stop', result.errorMessage); return { wire: calls.at(-1), cost: result.usage.cost.total };
    };
    if (previous) { assert.equal(previous.api, 'anthropic-messages'); await pinned(oldA, oldClamp, previous); prior++; }
    const { wire, cost } = await pinned(model.api === 'anthropic-messages' ? newA : newC, clampThinkingLevel, model);
    if (before) { summary.push([wire.max_tokens ?? wire.max_completion_tokens, wire.output_config?.effort ?? wire.thinking?.budget_tokens ?? wire.thinking?.type ?? wire.reasoning_effort]); continue; }
    let answer;
    await native.streamChat([{ ...user, timestamp: new Date(0), id: 'u' }], () => {}, value => { answer = value; }, undefined, { ...options, model: model.id, thinking });
    const alias = model.id === 'accounts/fireworks/routers/kimi-latest';
    assert.equal(answer.usage.totalTokens, 12); assert.ok(Math.abs(answer.usage.costUsd - (alias ? 0.0000546 : cost)) < 1e-12, model.id);
    if (alias && !thinking) assert.equal(wire.max_tokens, 1044478);
    assert.deepEqual(calls.at(-1), alias && !thinking ? { ...wire, max_tokens: 131072 } : wire); pairs++;
  }
  if (before) console.log(model.id, !!row, JSON.stringify(summary));
}
assert.equal(missing, before ? 16 : 0); assert.equal(prior, 32); assert.equal(pairs, before ? 0 : 160); assert.equal(calls.length, 192 + pairs);
console.log({ before, missing, prior, pairs, requests: calls.length });
if (!before) {
  const root = await mkdtemp('/tmp/fireworks-rpc-');
  const peer = createServer(async (req, res) => {
    let body = ''; for await (const chunk of req) body += chunk;
    const reply = await globalThis.fetch(`https://api.fireworks.ai${req.url}`, { body, headers: req.headers });
    res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end(await reply.text());
  });
  await new Promise(resolve => peer.listen(0, '127.0.0.1', resolve));
  try {
    for (const [session, id, effort, cost] of [['mini', 'models/inkling-2-mini', 'minimal', 0.00000223],
      ['ultra', 'models/nemotron-3-ultra-nvfp4', 'medium', 0.00000984], ['glm', 'routers/glm-5p3-flex', 'low', 0.00001026]]) {
      const model = 'accounts/fireworks/' + id, count = calls.length;
      const stdout = await new Promise((resolve, reject) => {
        const child = execFile(process.execPath, ['/app/packages/cli/dist/index.js', '--approve', '--offline', '--no-extensions', '--no-tools', '--no-context-files',
          '--mode', 'rpc', '--model', 'fireworks/' + model, '--thinking', session === 'ultra' ? 'low' : 'off', '--session-dir', root, '--session-id', session],
        { cwd: root, timeout: 15000, env: { PATH: process.env.PATH, HOME: root, AI_HARNESS_AGENT_DIR: root, FIREWORKS_API_KEY: apiKey,
          FIREWORKS_BASE_URL: `http://127.0.0.1:${peer.address().port}/inference` } }, (error, output) => error ? reject(error) : resolve(output));
        child.stdin.end('{"type":"prompt","id":"probe","message":"hello"}\n');
      });
      const journal = readFileSync(`${root}/${session}.jsonl`, 'utf8');
      const replies = journal.trim().split('\n').map(line => JSON.parse(line)).filter(row => row.role === 'assistant');
      assert.equal(calls.length, count + 1); assert.equal(calls.at(-1).model, model);
      assert.equal(calls.at(-1).output_config?.effort ?? calls.at(-1).reasoning_effort, effort);
      assert.equal(replies.length, 1); assert.equal(replies[0].model, model); assert.equal(replies[0].content, 'OK');
      assert(Math.abs(replies[0].usage.costUsd - cost) < 1e-12); assert(!`${stdout}${journal}`.includes(apiKey));
      console.log({ rpc: model, effort, cost });
    }
  } finally { peer.closeAllConnections(); peer.close(); await rm(root, { force: true, recursive: true }); }
}
