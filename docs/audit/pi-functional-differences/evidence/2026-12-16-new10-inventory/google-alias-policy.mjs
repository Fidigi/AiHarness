// Offline #12321 probe: synthetic prior tool calls cross a model/provider boundary.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { GeminiProvider, VertexGeminiProvider } from '/app/packages/core/dist/index.js';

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
    // No corresponding compat field in the predecessor's GoogleChatOptions.
    let reply;
    await native.streamChat(messages.map((m, n) => ({ ...m, timestamp: new Date(n) })), () => {}, value => { reply = value; }, e => { throw e; }, { model: id, tools: [tool] });
    assert.equal(reply.content, 'Ready');
    const [old, current, local] = calls.slice(start);
    console.log(JSON.stringify({ scope, id, supportsStrictMode, withImage, old, current, local }));
    const exact = id === 'gemini-4-argon', modern = id.includes('gemini-4');
    const anchored = id.startsWith('gemini-4');
    assert.deepEqual(old, { strict: anchored, id: anchored ? mappedId : null, image: withImage ? 'nested' : 'absent' });
    assert.deepEqual(current, { strict: supportsStrictMode ?? modern, id: modern ? mappedId : null, image: !withImage ? 'absent' : modern ? 'nested' : 'separate' });
    assert.deepEqual(local, { strict: exact, id: exact ? mappedId : null, image: withImage ? 'separate' : 'absent' });
  }
}
assert.equal(calls.length, 42);
