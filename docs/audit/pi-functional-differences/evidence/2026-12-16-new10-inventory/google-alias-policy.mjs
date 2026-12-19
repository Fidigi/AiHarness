// Offline #12321 probe: synthetic prior tool calls cross a model/provider boundary.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { GeminiProvider, VertexGeminiProvider } from '/app/packages/core/dist/index.js';

const approved = process.argv.includes('--aliases');
const apiKey = 'synthetic-alias-key', calls = [];
const tool = { name: 'echo', description: 'Echo', parameters: { type: 'object', properties: {} },
  constrainedSampling: { type: 'json_schema', strict: 'prefer' } };
const prior = { provider: 'prior-owner', api: 'openai-completions', model: 'prior-chat' };
const toolCallId = 'prior.owner:call-7', mappedId = 'prior_owner_call-7', signature = 'YWJjZA==';
const user = { role: 'user', content: 'Test', timestamp: 0 };
const image = { type: 'image', data: 'YWJj', mimeType: 'image/png' };
globalThis.fetch = async (target, init) => {
  const body = JSON.parse(init?.body ?? await target.text());
  assert(!JSON.stringify(body).includes(signature));
  const parts = body.contents.flatMap(turn => turn.parts);
  const call = parts.find(part => part.functionCall).functionCall;
  const result = parts.find(part => part.functionResponse).functionResponse;
  assert.equal(call.id, result.id);
  const nested = result.parts?.[0]?.inlineData, separate = parts.find(part => part.inlineData)?.inlineData;
  assert(!(separate && nested));
  if (nested || separate) assert.equal((nested ?? separate).data, image.data);
  const mode = body.toolConfig?.functionCallingConfig?.mode;
  assert([undefined, 'AUTO', 'VALIDATED'].includes(mode));
  calls.push({ strict: mode === 'VALIDATED', id: call.id ?? null, image: nested ? 'nested' : separate ? 'separate' : 'absent' });
  return new Response(`data: ${JSON.stringify({ candidates: [{ index: 0, content: { role: 'model', parts: [{ text: 'Ready' }] }, finishReason: 'STOP' }] })}\n\n`,
    { headers: { 'content-type': 'text/event-stream' } });
};
for (const [scope, Adapter] of [['google', GeminiProvider], ['google-vertex', VertexGeminiProvider]]) {
  const vertex = scope === 'google-vertex';
  const native = new Adapter({ type: vertex ? 'vertex' : 'google', apiKey, ...(vertex ? { vertexAuthMode: 'api-key' } : {}) });
  const pins = [];
  for (const [version, dir] of [['old', '/old'], ['new', '/reference']]) {
    const dist = `${dir}/node_modules/@earendil-works/pi-ai/dist`;
    const rows = JSON.parse(await readFile(`/catalogues/${version}/${scope}.json`, 'utf8'));
    const profile = rows[vertex ? 'google-vertex' : 'google-generative-ai']['chat:gemini-4-argon'];
    const { streamSimple } = await import(`${dist}/api/${profile.api}.js`);
    const { normalizeContext } = await import(`${dist}/utils/transcript.js`);
    pins.push({ streamSimple, normalizeContext, profile });
  }
  for (const [id, supportsStrictMode, withImage] of [
    ['vendor-gemini-4-argon', undefined, false], ['vendor-gemini-4-argon', undefined, true],
    ['vendor-gemini-2.5-pro', undefined, true], ['argon-latest', true, false], ['gemini-4-argon', false, false],
    ['vendor-gemini-4-argon', false, false], ['gemini-4-argon-unreviewed', undefined, false],
  ]) {
    const start = calls.length;
    for (const { profile, streamSimple, normalizeContext } of pins) {
      const model = { ...profile, id, compat: { supportsStrictMode } };
      const messages = [user, { role: 'assistant', ...prior, stopReason: 'toolUse', timestamp: 1, usage: { totalTokens: 10 },
        content: [{ type: 'toolCall', id: toolCallId, name: tool.name, arguments: {}, thoughtSignature: signature }] },
      { role: 'toolResult', toolCallId, toolName: tool.name, isError: false, timestamp: 2,
        content: [{ type: 'text', text: 'result' }, ...(withImage ? [image] : [])] }];
      const result = await streamSimple(model, normalizeContext({ messages, tools: [tool] }), { apiKey, maxRetries: 0, fetch: globalThis.fetch }).result();
      assert.equal(result.stopReason, 'stop', result.errorMessage);
    }
    const messages = [{ ...user, id: 'u' }, { id: 'a', role: 'assistant', ...prior, content: '',
      toolCalls: [{ id: toolCallId, name: tool.name, input: {}, thoughtSignature: signature }] },
    { id: 't', role: 'tool', name: tool.name, content: 'result', toolCallId,
      ...(withImage ? { blocks: [{ type: 'image', mediaType: image.mimeType, url: `data:${image.mimeType};base64,${image.data}` }] } : {}) }];
    const compat = approved && supportsStrictMode !== undefined ? { supportsStrictMode } : undefined;
    let reply;
    await native.streamChat(messages.map((m, n) => ({ ...m, timestamp: new Date(n) })), () => {}, value => { reply = value; }, e => { throw e; }, { model: id, tools: [tool], compat });
    assert.equal(reply.content, 'Ready');
    const [old, current, local] = calls.slice(start);
    console.log(JSON.stringify({ scope, id, supportsStrictMode, withImage, old, current, local }));
    const exact = id === 'gemini-4-argon', modern = id.includes('gemini-4');
    const anchored = id.startsWith('gemini-4');
    assert.deepEqual(old, { strict: anchored, id: anchored ? mappedId : null, image: withImage ? 'nested' : 'absent' });
    assert.deepEqual(current, { strict: supportsStrictMode ?? modern, id: modern ? mappedId : null, image: !withImage ? 'absent' : modern ? 'nested' : 'separate' });
    assert.deepEqual(local, approved ? current : { strict: exact, id: exact ? mappedId : null, image: withImage ? 'separate' : 'absent' });
  }
}
assert.equal(calls.length, 42);

if (approved) {
  const root = await mkdtemp('/tmp/google-alias-');
  try {
    await writeFile(`${root}/probe.txt`, 'synthetic local result');
    await writeFile(`${root}/peer.mjs`, `import assert from 'node:assert/strict';
      let calls = 0;
      globalThis.fetch = async (target, init) => {
        const url = new URL(target), body = JSON.parse(init.body);
        assert.equal(url.origin + url.pathname, 'https://generativelanguage.googleapis.com/v1beta/models/vendor-gemini-4-argon:streamGenerateContent');
        assert.equal(url.searchParams.get('key'), process.env.GEMINI_API_KEY);
        assert(!init.body.includes('dG9vbA=='));
        assert(++calls <= 2);
        if (calls === 2) {
          assert.equal(body.contents.at(-2).parts[0].functionCall.id, 'alias-read');
          const result = body.contents.at(-1).parts[0].functionResponse;
          assert.equal(result.id, 'alias-read'); assert.match(result.response.output, /synthetic local result/);
        }
        const part = calls === 1 ? { functionCall: { id: 'alias-read', name: 'read', args: { path: 'probe.txt' } }, thoughtSignature: 'dG9vbA==' } : { text: 'CLI correlated' };
        return new Response('data: ' + JSON.stringify({ candidates: [{ content: { parts: [part] }, finishReason: 'STOP' }] }) + '\\n\\n', { headers: { 'content-type': 'text/event-stream' } });
      };`);
    const output = await new Promise((resolve, reject) => {
      const child = execFile(process.execPath, ['--import', `${root}/peer.mjs`, '/app/packages/cli/dist/index.js', '--approve', '--offline',
        '--no-extensions', '--no-context-files', '--tools', 'read', '--mode', 'rpc', '--model', 'google/vendor-gemini-4-argon', '--session-dir', root, '--session-id', 'alias'],
      { cwd: root, timeout: 15000, env: { PATH: process.env.PATH, HOME: root, AI_HARNESS_AGENT_DIR: root, GEMINI_MODEL: 'vendor-gemini-4-argon', GEMINI_API_KEY: apiKey } },
      (error, stdout) => error ? reject(error) : resolve(stdout));
      child.stdin.end('{"type":"prompt","id":"probe","message":"Read probe.txt"}\n');
    });
    const journal = await readFile(`${root}/alias.jsonl`, 'utf8');
    assert(journal.includes('CLI correlated')); assert(journal.includes('alias-read'));
    for (const value of [apiKey, 'dG9vbA==']) assert(!(journal + output).includes(value));
    console.log('Google alias RPC: read and response correlated');
  } finally { await rm(root, { recursive: true, force: true }); }
}
