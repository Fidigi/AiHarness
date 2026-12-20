// Intercept actual released and native Completions streams. No real accounts or vendor requests.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { SessionManager } from './node_modules/@earendil-works/pi-coding-agent/dist/core/session-manager.js';
import { OpenRouterCompletionsProvider, OpenRouterImagesProvider, OpenRouterProvider } from '/app/packages/core/dist/index.js';
const split = process.argv.includes('--split'), codes = process.argv.includes('--codes');
const root = mkdtempSync('/tmp/stop-'), model = '~z-ai/glm-latest', apiKey = 'disposable-openrouter-stop';
const user = { role: 'user', content: 'probe', timestamp: 0 };
const cases = {
  visible: [{ delta: { content: 'visible' }, finish_reason: 'stop', native_finish_reason: 'MALFORMED_RESPONSE' }],
  empty: [{ delta: {}, finish_reason: 'stop', native_finish_reason: 'SAFETY' }],
  split: [{ delta: {}, native_finish_reason: 'malformed_response' }, { delta: {}, finish_reason: 'stop' }],
  changed: [{ delta: {}, native_finish_reason: 'MALFORMED_RESPONSE' }, { delta: {}, finish_reason: 'stop', native_finish_reason: 'OTHER' }],
  repeated: [{ delta: {}, finish_reason: 'error', native_finish_reason: 'MALFORMED_FUNCTION_CALL' }, { delta: {}, finish_reason: 'error' }],
  arbitrary: [{ delta: { content: 'OK' }, finish_reason: 'stop', native_finish_reason: 'private-peer-note: synthetic\nsecond line' }],
  failure: [{ delta: {}, finish_reason: 'error', native_finish_reason: 'private-peer-note: synthetic\nsecond line' }],
};
let frames, count = 0;
globalThis.fetch = async (target, init) => {
  assert.equal(target instanceof Request ? target.url : String(target), 'https://openrouter.ai/api/v1/chat/completions');
  assert.equal(new Headers(init.headers).get('authorization'), `Bearer ${apiKey}`);
  assert.equal(JSON.parse(init.body).model, model); count++;
  return new Response(frames.map(choice => `data: ${JSON.stringify({ id: 'm', model, choices: [{ index: 0, ...choice }] })}\n\n`).join('') + 'data: [DONE]\n\n',
    { headers: { 'content-type': 'text/event-stream' } });
};
try {
  for (const [pin, dir] of [['old', '/old'], ['new', '/reference']]) {
    const { streamSimple } = await import(`${dir}/node_modules/@earendil-works/pi-ai/dist/api/openai-completions.js`);
    const profile = JSON.parse(readFileSync(`/catalogues/${pin}/openrouter.json`))['openai-completions'][`chat:${model}`];
    const manager = SessionManager.create(root, root); manager.appendMessage(user);
    for (const [name, values] of Object.entries(cases)) {
      frames = values;
      const answer = await streamSimple(profile, { messages: [user] }, { apiKey, maxRetries: 0, maxTokens: 64, fetch: globalThis.fetch }).result();
      const base = values.at(-1).finish_reason, native = values.findLast(choice => choice.native_finish_reason).native_finish_reason;
      assert.equal(answer.stopReason, base === 'error' || (name === 'split' && pin === 'new') ? 'error' : 'stop', name);
      assert.equal(answer.rawStopReason, pin === 'new' ? `${base}.${native}` : base, name);
      if (base === 'error') assert.equal(answer.errorMessage.includes(native), pin === 'new');
      manager.appendMessage(answer);
      const saved = JSON.parse(readFileSync(manager.getSessionFile(), 'utf8').trim().split('\n').at(-1)).message;
      assert.equal(saved.rawStopReason, answer.rawStopReason); assert.equal(saved.errorMessage, answer.errorMessage);
    }
  }
  for (const Adapter of [OpenRouterCompletionsProvider, OpenRouterProvider]) {
    const provider = new Adapter({ type: 'openrouter', apiKey, model });
    for (const [name, values] of Object.entries(cases)) {
      frames = values; let answer, failure;
      await provider.streamChat([{ ...user, timestamp: new Date(0), id: 'u' }], () => {}, value => { answer = value; }, error => { failure = error; });
      assert.equal(Boolean(failure), ['repeated', 'failure'].includes(name) || (split && name === 'split'), name);
      if (split && name === 'split') assert.equal(failure.message, 'OpenRouter returned an empty response (native_finish_reason: MALFORMED_RESPONSE).');
      if (codes) {
        const expected = { visible: 'stop.MALFORMED_RESPONSE', empty: 'stop.SAFETY', split: 'stop.malformed_response', changed: 'stop.OTHER',
          repeated: 'error.MALFORMED_FUNCTION_CALL', arbitrary: 'stop', failure: undefined };
        assert.equal((answer ?? failure).rawStopReason, expected[name], name);
        if (name === 'repeated') assert.equal(failure.message, 'Provider finish_reason: error (native_finish_reason: MALFORMED_FUNCTION_CALL)');
      } else {
        assert.equal(answer?.rawStopReason, undefined); assert.doesNotMatch(JSON.stringify(answer ?? failure.message), /MALFORMED_FUNCTION_CALL/);
      }
      assert.doesNotMatch(JSON.stringify(answer ?? failure.message), /private-peer-note/);
    }
  }
  assert.equal(count, 28);
  const id = 'google/gemini-2.5-flash-image', input = [{ type: 'text', text: 'pixel' }];
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j1ioAAAAASUVORK5CYII=';
  for (const reason of ['IMAGE_SAFETY', 'private-peer-note: synthetic\nsecond line']) {
    globalThis.fetch = async (target, init) => {
      assert.equal(String(target), 'https://openrouter.ai/api/v1/chat/completions');
      assert.equal(new Headers(init.headers).get('authorization'), `Bearer ${apiKey}`);
      assert.equal(JSON.parse(init.body).model, id); count++;
      return Response.json({ choices: [{ finish_reason: 'error', native_finish_reason: reason,
        message: { content: 'image', images: [{ image_url: { url: `data:image/png;base64,${png}` } }] } }] });
    };
    for (const [pin, dir, api] of [['old', '/old', 'openrouter-images'], ['new', '/reference', 'openrouter-chat-images']]) {
      const { generateImages } = await import(`${dir}/node_modules/@earendil-works/pi-ai/dist/api/${api}.js`);
      const profile = JSON.parse(readFileSync(`/catalogues/${pin}/openrouter.json`))[api][`image:${id}`];
      const answer = await generateImages(profile, { input }, { apiKey, maxRetries: 0, fetch: globalThis.fetch });
      assert.equal(answer.stopReason, pin === 'new' ? 'error' : 'stop');
      if (pin === 'new') { assert.deepEqual(answer.output, []); assert.equal(answer.errorMessage, `Provider finish_reason: error (native_finish_reason: ${reason})`); }
    }
    const answer = await new OpenRouterImagesProvider({ type: 'openrouter', apiKey, model: id }).generateNativeImages({ model: id, input });
    assert.deepEqual(answer.output, []); assert.equal(answer.errorMessage, codes && reason === 'IMAGE_SAFETY'
      ? 'Provider finish_reason: error (native_finish_reason: IMAGE_SAFETY)' : 'Invalid OpenRouter image response.');
  }
  assert.equal(count, 34); console.log(JSON.stringify({ cases: Object.keys(cases), imageErrors: 2, count }));
} finally { rmSync(root, { recursive: true, force: true }); }
