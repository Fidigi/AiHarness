import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { streamSimple as oldGoogle } from '/old/node_modules/@earendil-works/pi-ai/dist/api/google-generative-ai.js';
import { streamSimple as oldVertex } from '/old/node_modules/@earendil-works/pi-ai/dist/api/google-vertex.js';
import { streamSimple as google } from './node_modules/@earendil-works/pi-ai/dist/api/google-generative-ai.js';
import { streamSimple as vertex } from './node_modules/@earendil-works/pi-ai/dist/api/google-vertex.js';
import { GeminiProvider, VertexGeminiProvider } from '/app/packages/core/dist/index.js';

const before = process.argv.includes('--before');
const read = async (version, scope) => Object.values(JSON.parse(await readFile(`/catalogues/${version}/${scope}.json`, 'utf8'))).flatMap(rows => Object.values(rows));
const calls = [], user = { role: 'user', content: 'probe', timestamp: 0 };
let pairs = 0, oldRefusals = 0;
for (const [scope, oldStream, newStream, Adapter] of [['google', oldGoogle, google, GeminiProvider], ['google-vertex', oldVertex, vertex, VertexGeminiProvider]]) {
  const previous = await read('old', scope), current = await read('new', scope), isVertex = scope === 'google-vertex';
  const apiKey = `synthetic-${scope}-only`, provider = new Adapter({ type: isVertex ? 'vertex' : 'google', apiKey, ...(isVertex ? { vertexAuthMode: 'api-key' } : {}) });
  for (const id of ['gemini-4-argon', 'gemini-4-carbon', 'gemini-4-hydrogen', 'gemini-4-neon', isVertex ? 'gemini-2.5-flash-lite' : 'gemini-2.5-pro']) {
    const old = previous.find(row => row.id === id), latest = current.find(row => row.id === id), profile = latest ?? old;
    if (latest) assert.deepEqual({ ...old, cost: latest.cost }, latest);
    const row = provider.getPublishedModels().find(entry => entry.id === id);
    console.log(JSON.stringify({ scope, id, listed: !!row, old: old.cost, latest: latest?.cost, native: row?.pricing }));
    if (!before) {
      assert.deepEqual([row.name, row.contextWindow, row.maxOutputTokens, row.capabilities.imageInput], [profile.name, profile.contextWindow, profile.maxTokens, true]);
      assert.deepEqual(row.pricing, { inputPerMillion: profile.cost.input, outputPerMillion: profile.cost.output, cacheReadPerMillion: profile.cost.cacheRead, cacheWritePerMillion: profile.cost.cacheWrite });
    }
    const xhigh = profile.thinkingLevelMap?.xhigh === 'xhigh';
    const levels = id.startsWith('gemini-4') ? [undefined, 'off', 'low', 'medium', 'high', ...(xhigh ? ['xhigh'] : []), 'max'] : isVertex ? ['minimal'] : ['low', 'high'];
    for (const reasoning of levels) {
      const prompt = id === 'gemini-2.5-pro' ? reasoning === 'low' ? 200000 : 200001 : 12;
      globalThis.fetch = async (target, init) => {
        const url = target instanceof Request ? target.url : String(target), headers = new Headers(init?.headers ?? target.headers);
        assert.equal(headers.get('x-goog-api-key'), apiKey); assert(!headers.has('authorization'));
        assert(!new URL(url).searchParams.has('key'));
        const body = JSON.parse(init?.body ?? await target.text());
        calls.push({ url, generation: body.generationConfig });
        return new Response(`data: ${JSON.stringify({ candidates: [{ index: 0, content: { role: 'model', parts: [{ text: 'Ready' }] }, finishReason: 'STOP' }],
          usageMetadata: { promptTokenCount: prompt, cachedContentTokenCount: 4, candidatesTokenCount: 2, thoughtsTokenCount: 3, totalTokenCount: prompt + 5 } })}\n\n`,
        { headers: { 'content-type': 'text/event-stream' } });
      };
      const maxTokens = reasoning === undefined ? undefined : 64;
      const results = [], refused = xhigh && (reasoning === 'xhigh' || reasoning === 'max');
      for (const [model, stream] of [[old, oldStream], [profile, newStream]]) {
        if (stream === oldStream && refused) {
          const count = calls.length;
          assert.throws(() => stream(model, { messages: [user] }, { apiKey, reasoning, maxTokens, fetch: globalThis.fetch, maxRetries: 0 }), /Unsupported Google thinking level mapping.*xhigh/);
          assert.equal(calls.length, count); oldRefusals++; continue;
        }
        // The withdrawn Vertex Flash Lite row is an explicit old declaration on both codecs, not a current listing.
        const answer = await stream(model, { messages: [user] }, { apiKey, reasoning, maxTokens, fetch: globalThis.fetch, maxRetries: 0 }).result();
        assert.equal(answer.stopReason, 'stop', answer.errorMessage);
        results.push(answer.usage.cost.total);
      }
      const [a, b] = calls.slice(-2);
      if (refused) assert.deepEqual(b.generation.thinkingConfig, { includeThoughts: true, thinkingLevel: 'XHIGH' });
      else if (!latest) assert.deepEqual([a.generation.thinkingConfig.thinkingBudget, b.generation.thinkingConfig.thinkingBudget], [128, 512]);
      else assert.deepEqual(a, b);
      if (before) { console.log(JSON.stringify({ id, reasoning, a: refused ? 'refused before transport' : a, b, results })); continue; }
      let reply;
      await provider.streamChat([{ ...user, id: 'user', timestamp: new Date(0) }], () => {}, value => { reply = value; }, e => { throw e; }, { model: id, thinking: reasoning, maxTokens });
      assert.deepEqual(calls.at(-1), b, `${scope}/${id}/${reasoning}`);
      assert.equal(reply.content, 'Ready');
      assert.deepEqual([reply.usage.promptTokens, reply.usage.completionTokens, reply.usage.cacheReadTokens, reply.usage.totalTokens], [prompt - 4, 5, 4, prompt + 5]);
      assert(Math.abs(reply.usage.costUsd - results.at(-1)) < 1e-12, `${reply.usage.costUsd} vs ${results.at(-1)}`);
      pairs++;
    }
  }
}
assert.equal(oldRefusals, 8); assert.equal(pairs, before ? 0 : 55); assert.equal(calls.length, before ? 102 : 157);
console.log(JSON.stringify({ pairs, requests: calls.length, oldRefusals }));
if (!before) {
  const root = await mkdtemp(join(tmpdir(), 'aih-gemini-cli-'));
  try {
    const preload = join(root, 'peer.mjs');
    await writeFile(preload, `import assert from 'node:assert/strict';
      globalThis.fetch = async (target, init) => {
        const model = process.env.GEMINI_MODEL, body = JSON.parse(init.body);
        assert.equal(String(target), 'https://generativelanguage.googleapis.com/v1beta/models/' + model + ':streamGenerateContent?alt=sse');
        assert.equal(new Headers(init.headers).get('x-goog-api-key'), 'synthetic-cli-google');
        assert.equal(body.generationConfig.maxOutputTokens, model === 'gemini-4-carbon' ? 32768 : 65536);
        if (model === 'gemini-4-neon') assert.equal(body.generationConfig.thinkingConfig.thinkingLevel, 'XHIGH');
        const event = { candidates: [{ content: { role: 'model', parts: [{ text: 'Ready' }] }, finishReason: 'STOP' }],
          usageMetadata: { promptTokenCount: 12, cachedContentTokenCount: 4, candidatesTokenCount: 2, thoughtsTokenCount: 3, totalTokenCount: 17 } };
        return new Response('data: ' + JSON.stringify(event) + '\\n\\n', { headers: { 'content-type': 'text/event-stream' } });
      };`);
    for (const [model, cost] of [['gemini-4-carbon', 0.0001328], ['gemini-2.5-pro', 0.00002505], ['gemini-4-neon', 0.0000996]]) {
      const stdout = await new Promise((resolve, reject) => {
        const child = execFile(process.execPath, ['--import', preload, '/app/packages/cli/dist/index.js', '--approve', '--offline', '--no-extensions', '--no-tools', '--no-context-files',
          '--mode', 'rpc', '--model', 'google/' + model, ...(model === 'gemini-4-neon' ? ['--thinking', 'xhigh'] : []), '--session-dir', root, '--session-id', 'google-' + model.replaceAll('.', '-')],
        { cwd: root, timeout: 15000, env: { PATH: process.env.PATH, HOME: root, AI_HARNESS_AGENT_DIR: root, GEMINI_MODEL: model, GEMINI_API_KEY: 'synthetic-cli-google' } },
        (error, output) => error ? reject(error) : resolve(output));
        child.stdin.end('{"type":"prompt","id":"probe","message":"hello"}\n');
      });
      const journal = await readFile(join(root, 'google-' + model.replaceAll('.', '-') + '.jsonl'), 'utf8');
      const replies = journal.trim().split('\n').map(line => JSON.parse(line)).filter(row => row.role === 'assistant');
      assert.equal(replies.length, 1); assert.equal(replies[0].model, model); assert.equal(replies[0].content, 'Ready');
      assert(Math.abs(replies[0].usage.costUsd - cost) < 1e-12); assert(!`${stdout}${journal}`.includes('synthetic-cli-google'));
      console.log(JSON.stringify({ rpc: model, costUsd: replies[0].usage.costUsd }));
    }
  } finally { await rm(root, { force: true, recursive: true }); }
}
