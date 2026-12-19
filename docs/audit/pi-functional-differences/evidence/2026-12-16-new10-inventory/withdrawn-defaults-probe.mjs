import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isDeepStrictEqual, promisify } from 'node:util';
import * as core from '/app/packages/core/dist/index.js';
import { ANTHROPIC_DEFAULT_MODEL } from '/app/packages/core/dist/providers/anthropic-thinking.js';

// Released data compared by API and typed ID, not serialized object order or today's service catalogue.
const rows = async (pin, file) => Object.fromEntries(Object.entries(JSON.parse(await readFile(`/catalogues/${pin}/${file}`, 'utf8')))
  .flatMap(([api, group]) => Object.entries(group).map(([id, row]) => [`${api}:${id}`, row])));
const files = async pin => (await readdir(`/catalogues/${pin}`)).filter(file => !file.startsWith('.') && file !== 'radius.json').sort();
const names = await files('old'); assert.deepEqual(names, await files('new'));
const adapters = {
  'amazon-bedrock': 'Bedrock', 'ant-ling': 'AntLing', anthropic: 'Anthropic', azure: 'Azure', baseten: 'Baseten',
  'cloudflare-ai-gateway': 'CloudflareAiGateway', 'cloudflare-workers-ai': 'CloudflareWorkersAiMixed', google: 'Gemini',
  'google-vertex': 'VertexGemini', groq: 'Groq', huggingface: 'HuggingFace', mistral: 'Mistral', nvidia: 'Nvidia',
  openai: 'OpenAiMixed', opencode: 'OpenCode', 'opencode-go': 'OpenCodeGo', openrouter: 'OpenRouter', together: 'Together',
  'qwen-token-plan': 'QwenTokenPlan', 'qwen-token-plan-cn': 'QwenTokenPlanCn', 'qwen-token-plan-individual': 'QwenTokenPlanIndividual',
  'vercel-ai-gateway': 'VercelAiGateway', 'zai-coding-cn': 'ZaiCodingCn',
};
const config = type => ({ type, region: 'us-east-1', baseUrl: 'http://127.0.0.1:49121', apiKey: 'synthetic-only' });
const approved = process.argv.includes('--approved');
const former = { baseten: 'deepseek-ai/DeepSeek-V4-Flash-0731', huggingface: 'deepseek-ai/DeepSeek-R1', 'zai-coding-cn': 'glm-4.6v' };
const totals = { files: 0, added: 0, removed: 0, changed: 0, chat: 0, classifier: 0, image: 0 }, conflicts = [];
const resolver = {};
for (const pin of ['old', 'new']) {
  const source = await readFile(`/resolver-${pin}.ts`, 'utf8');
  const block = source.split('export const defaultModelPerProvider:')[1].split('};')[0];
  resolver[pin] = Object.fromEntries(Array.from(block.matchAll(/^\s*"?([\w-]+)"?: "([^"]+)",/gm), match => [match[1], match[2]]));
}
for (const file of names) {
  const id = file.slice(0, -5), old = await rows('old', file), current = await rows('new', file);
  const added = Object.keys(current).filter(key => !old[key]);
  const removed = Object.keys(old).filter(key => !current[key]);
  const changed = Object.keys(current).filter(key => old[key] && !isDeepStrictEqual(old[key], current[key]));
  if (!added.length && !removed.length && !changed.length) continue;
  totals.files++; totals.added += added.length; totals.removed += removed.length; totals.changed += changed.length;
  for (const key of removed) totals[old[key].type]++;
  const chat = removed.filter(key => old[key].type === 'chat').map(key => old[key].id);
  const result = { id, added: added.length, removed: removed.length, changed: changed.length, retiredChats: chat.length };
  if (chat.length && adapters[id]) {
    const Adapter = core[adapters[id] + 'Provider'], instance = new Adapter(config(id));
    const selected = instance.getConfiguredModel() ?? (id === 'anthropic' ? ANTHROPIC_DEFAULT_MODEL : undefined);
    assert(selected); result.nativeDefault = selected;
    const model = former[id] ?? selected;
    if (approved) assert(!chat.includes(selected));
    else assert.equal(selected, model);
    if (chat.includes(model)) {
      assert.equal(resolver.old[id], resolver.new[id]);
      const target = resolver.new[id], index = `openai-completions:chat:${target}`;
      assert(old[index] && current[index]);
      const profiles = instance.getPublishedModels();
      const previous = profiles.find(row => row.id === model), candidate = profiles.find(row => row.id === target);
      assert(previous && candidate);
      if (approved) {
        assert.equal(selected, target);
        const { cost, input, contextWindow, maxTokens } = current[index];
        assert.deepEqual(candidate.pricing, { inputPerMillion: cost.input, outputPerMillion: cost.output, cacheReadPerMillion: cost.cacheRead, cacheWritePerMillion: cost.cacheWrite });
        assert.equal(candidate.capabilities.imageInput, input.includes('image'));
        assert.deepEqual([candidate.contextWindow, candidate.maxOutputTokens], [contextWindow, maxTokens]);
      }
      conflicts.push({ id, model, target, previous, candidate, released: current[index] });
    }
  } else if (chat.length) assert(['github-copilot', 'qwen-token-plan-individual-cn'].includes(id));
  console.log(JSON.stringify(result));
}
assert.deepEqual(totals, { files: 28, added: 170, removed: 193, changed: 287, chat: 168, classifier: 7, image: 18 });
console.log(JSON.stringify({ totals, conflicts: conflicts.map(({ id, model, target }) => ({ id, model, target })) }));
assert.deepEqual(conflicts.map(row => row.id), ['baseten', 'huggingface', 'zai-coding-cn']);
const calls = [];
const server = createServer(async (req, res) => {
  let raw = ''; for await (const chunk of req) raw += chunk;
  const body = JSON.parse(raw);
  calls.push({ model: body.model, url: req.url, auth: req.headers.authorization });
  const frame = { model: body.model, choices: [{ index: 0, delta: { content: 'default-ok' }, finish_reason: 'stop' }], usage: { prompt_tokens: 4, completion_tokens: 2 } };
  res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end(`data: ${JSON.stringify(frame)}\n\ndata: [DONE]\n\n`);
});
const home = await mkdtemp(join(tmpdir(), 'aih-withdrawn-defaults-'));
try {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  for (const { id, model, target, previous, candidate, released } of conflicts) {
    const prefix = id.toUpperCase().replaceAll('-', '_'), key = `synthetic-${id}`, baseUrl = `http://127.0.0.1:${server.address().port}/proxy`;
    for (const selection of [undefined, model, target]) {
      const expected = selection ?? (approved ? target : model), cwd = join(home, `${id}-${calls.length}`); await mkdir(cwd);
      const pending = promisify(execFile)(process.execPath, ['/app/packages/cli/dist/index.js', '--offline', '--approve', '--no-extensions', '--no-context-files', '--no-tools',
        '--session-dir', join(cwd, 'sessions'), '--session-id', 'default-probe', '--mode', 'json', ...(selection ? ['--model', `${id}/${selection}`] : []), 'select'], {
        cwd, timeout: 15000, env: { PATH: process.env.PATH, HOME: cwd, AI_HARNESS_AGENT_DIR: join(cwd, 'agent'), AI_HARNESS_DEFAULT_PROVIDER: id,
          [`${prefix}_API_KEY`]: key, [`${prefix}_BASE_URL`]: baseUrl, NO_COLOR: '1' } });
      pending.child.stdin.end(); const { stdout, stderr } = await pending;
      assert.deepEqual(calls.at(-1), { model: expected, url: '/proxy/chat/completions', auth: `Bearer ${key}` });
      const journal = await readFile(join(cwd, 'sessions/default-probe.jsonl'), 'utf8'); assert(!(stdout + stderr + journal).includes(key));
      const reply = journal.trim().split('\n').map(line => JSON.parse(line)).find(row => row.role === 'assistant');
      assert.equal(reply.provider, id); assert.equal(reply.model, expected); assert.equal(reply.content, 'default-ok');
      if (approved && expected === target) assert(Math.abs(reply.usage.costUsd - (4 * released.cost.input + 2 * released.cost.output) / 1e6) < 1e-12);
      console.log(JSON.stringify({ id, selection: selection ?? 'implicit', physical: expected, cost: reply.usage.costUsd }));
    }
    console.log(JSON.stringify({ id, before: previous.pricing, candidate: candidate.pricing, released: released.cost,
      images: [previous.capabilities.imageInput, candidate.capabilities.imageInput], context: [previous.contextWindow, candidate.contextWindow] }));
  }
  assert.equal(calls.length, 9);
} finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await rm(home, { recursive: true, force: true }); }
