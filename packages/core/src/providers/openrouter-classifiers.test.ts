import { createServer, type Server } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OpenRouterClassifiersProvider, OpenRouterProvider, OPENROUTER_CLASSIFIER_MODELS, TypesafeProvider, OpenAiDecisionsProvider, MockProvider } from './index.js';
import { SpecializedModelError, SpecializedModels } from './specialized-models.js';
import { runCodemode } from '../tools/codemode.js';
import { SessionManager } from '../sessions/session-manager.js';

const model = '~typesafe/jev-latest';
const request = { model, state: { approved: true }, questions: {
  approved: { type: 'bool' as const, instructions: 'Approved?', criteria: { true: 'Approved', false: 'Review' } },
  severity: { type: 'score' as const, instructions: 'Severity?', criteria: ['Low', 'High'] },
} };
const output = () => ({ answers: { approved: { type: 'noul', noul: 0.5 }, severity: { type: 'score', score: 1.25, confidence: 0.9 } },
  usage: { input_tokens: 10, output_tokens: 2 } });
const servers: Server[] = [];
afterEach(async () => { vi.unstubAllGlobals(); for (const server of servers.splice(0)) { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); } });
async function fixture(reply: (response: import('node:http').ServerResponse) => void = response => response.end(JSON.stringify(output()))) {
  const calls: Array<{ url?: string; authorization?: string; body: unknown }> = [];
  const server = createServer(async (incoming, response) => {
    let text = ''; for await (const chunk of incoming) text += chunk;
    calls.push({ url: incoming.url, authorization: incoming.headers.authorization, body: JSON.parse(text) });
    response.setHeader('content-type', 'application/json'); reply(response);
  });
  servers.push(server); await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}/proxy/api/v1`;
  const provider = new OpenRouterClassifiersProvider({ type: 'operator-router', apiKey: 'disposable-router', baseUrl });
  return { provider, calls, baseUrl };
}

describe('native OpenRouter System One classifiers', () => {
  it('publishes released and archived profiles without claiming ambiguous zero prices or archived vision', async () => {
    const { provider, calls } = await fixture();
    expect(OPENROUTER_CLASSIFIER_MODELS).toHaveLength(53); expect(Object.isFrozen(OPENROUTER_CLASSIFIER_MODELS)).toBe(true);
    expect(OPENROUTER_CLASSIFIER_MODELS.filter(profile => profile.declaredInput.includes('image'))).toHaveLength(38);
    expect(OPENROUTER_CLASSIFIER_MODELS.filter(profile => profile.pricing === undefined)).toHaveLength(9);
    const profiles = new SpecializedModels(provider).getModelsOfType('classifier');
    expect(profiles).toHaveLength(52); expect(profiles.filter(profile => profile.imageInput === true)).toHaveLength(36);
    expect(profiles.find(profile => profile.model === model)).toMatchObject({ name: 'TypeSafe: Jev Latest', api: 'typesafe-system-one',
      contextWindow: 262144, imageInput: true, pricing: { inputPerMillion: 0.042 } });
    profiles[0].pricing!.inputPerMillion = 999;
    expect(provider.getSpecializedModels()[0].pricing?.inputPerMillion).toBe(0.02);
    expect(provider.getModelApi('openai/gpt-6-luna-decisions')).toBe('typesafe-system-one');
    expect(provider.getConfiguredModel()).toBeUndefined(); expect(provider.canDiscoverModels()).toBe(false);
    expect(new SpecializedModels(provider).getModelsOfType('image')).toEqual([]);
    await expect(provider.chat([])).rejects.toThrow('OpenRouter classifiers is classifier-only.');
    expect(JSON.stringify(profiles)).not.toMatch(/disposable|proxy/); expect(calls).toEqual([]);
  });

  it('dispatches real System One questions and scalar confidence with provider-local prices', async () => {
    const { provider, calls } = await fixture();
    for (const profile of OPENROUTER_CLASSIFIER_MODELS) {
      const result = await provider.classifyNativeQuestions({ ...request, model: profile.id });
      expect(result).toMatchObject({ api: 'typesafe-system-one', provider: 'operator-router', model: profile.id, stopReason: 'stop',
        answers: { approved: { type: 'bool', probability: 0.5 }, severity: { type: 'score', score: 1.25, confidence: 0.9 } },
        usage: { inputTokens: 10, outputTokens: 2, totalTokens: 12 } });
      expect(result.usage?.costUsd).toBe(profile.pricing ? 10 * profile.pricing.inputPerMillion / 1_000_000 : undefined);
      expect(result.answers.severity).not.toHaveProperty('probabilities');
      expect(calls.at(-1)).toEqual({ url: '/proxy/api/v1/systemone', authorization: 'Bearer disposable-router', body: {
        model: profile.id, state: request.state, questions: { ...request.questions, approved: { ...request.questions.approved, type: 'noul' } },
      } });
    }
    const typesafe = new TypesafeProvider({ type: 'openrouter', apiKey: 'disposable', baseUrl: 'https://fixture.invalid' });
    expect(typesafe.getSpecializedModels()[0].pricing?.inputPerMillion).toBe(0);
    const decisions = new OpenAiDecisionsProvider({ type: 'openrouter', apiKey: 'disposable', baseUrl: 'https://fixture.invalid' });
    expect(decisions.getModelApi()).toBe('openai-decisions');
  });

  it('prefers complete OpenRouter charges and retains bounded direct generation IDs on answered or failed requests', async () => {
    const baseUsage = { input_tokens: 10, output_tokens: 2, input_tokens_details: { cached_tokens: 4, cache_write_tokens: 1 } };
    let body: Record<string, unknown> = {};
    const { provider, calls, baseUrl } = await fixture(response => response.end(JSON.stringify(body)));
    const estimate = 5 * 0.042 / 1e6;
    for (const [charge, cost] of [
      [{ cost: 0.004, is_byok: false }, 0.004],
      [{ cost: 0, is_byok: false }, 0],
      [{ cost: 0.004, is_byok: true, cost_details: { upstream_inference_cost: 0.006 } }, 0.01],
      [{ cost: 0.004, is_byok: true, cost_details: { upstream_inference_cost: null, upstream_inference_prompt_cost: 0.001, upstream_inference_completions_cost: 0.002 } }, 0.007],
      [{ cost: 0.004, is_byok: true, cost_details: { upstream_inference_cost: -1 } }, estimate],
      [{ cost: 0.004 }, estimate],
    ] as const) {
      body = { ...output(), id: 'gen-disposable-123', usage: { ...baseUsage, ...charge } };
      expect(await provider.classifyNativeQuestions(request)).toMatchObject({ stopReason: 'stop', responseId: 'gen-disposable-123',
        usage: { inputTokens: 5, outputTokens: 2, cacheReadTokens: 4, cacheWriteTokens: 1, totalTokens: 12, costUsd: cost } });
    }
    body = { id: 'gen-disposable-123', answers: {}, usage: { ...baseUsage, cost: 0.004, is_byok: false } };
    expect(await provider.classifyNativeQuestions(request)).toMatchObject({ stopReason: 'error', answers: {}, responseId: 'gen-disposable-123', usage: { costUsd: 0.004 } });
    for (const id of ['gen-disposable-router', 'gen-with\nnewline', 'g'.repeat(257)]) {
      body.id = id;
      expect(await provider.classifyNativeQuestions(request)).not.toHaveProperty('responseId');
    }
    const typesafe = new TypesafeProvider({ type: 'openrouter', apiKey: 'disposable-router', baseUrl, model });
    body.id = 'gen-disposable-123';
    const foreign = await typesafe.classifyNativeQuestions(request);
    expect(foreign).not.toHaveProperty('responseId');
    expect(foreign.usage).toEqual({ inputTokens: 10, outputTokens: 2, totalTokens: 12 });
    expect(calls).toHaveLength(11);
  });

  it('projects both bounded operation catalogues and sends image-state questions for a newly released ID', async () => {
    const { provider, calls, baseUrl } = await fixture(response => response.end(JSON.stringify({ answers: { approved: { type: 'noul', noul: 0.8 } } })));
    const mixed = new OpenRouterProvider({ type: 'operator-router', apiKey: 'disposable-router', baseUrl });
    const sdk = new SpecializedModels(mixed), decision = 'baseten/groundhog-1';
    expect(mixed.getSpecializedModels()).toHaveLength(98);
    expect(sdk.getAvailableOfType('image')).toHaveLength(71);
    expect(sdk.getAvailableOfType('classifier')).toHaveLength(53);
    expect(sdk.getAvailableOfType('classifier').find(row => row.id === decision)).toMatchObject({ contextWindow: 16384, imageInput: true });
    expect(await mixed.getAvailableModels()).not.toContain(decision);
    const auxiliary = new SpecializedModels(new MockProvider({ type: 'mock' }), undefined, undefined, () => new Map([['router', mixed]]));
    const availableAuxiliary = auxiliary.getAvailableOfType('classifier').filter(row => row.provider === 'router');
    expect(availableAuxiliary).toHaveLength(21);
    expect(availableAuxiliary.some(row => row.id === `router::${decision}`)).toBe(false);
    const images = [{ mediaType: 'image/png' as const, data: 'iVBORw0KGgo=' }, { mediaType: 'image/jpeg' as const, data: '/9j/' }];
    const parts = images.map(({ mediaType, data }) => ({ type: 'image_url', image_url: { url: `data:${mediaType};base64,${data}` } }));
    const finite = { model: decision, state: 'keep scalar', questions: { approved: { type: 'boolean' as const, prompt: 'Approved?' } }, images };
    expect((await sdk.classifyQuestions(finite)).answers.approved.value).toBe(true);
    expect(calls[0]).toMatchObject({ url: '/proxy/api/v1/systemone', authorization: 'Bearer disposable-router', body: { model: decision, state: [...parts, finite.state] } });
    const direct = { model: decision, state: { probe: true }, questions: { approved: request.questions.approved }, images };
    expect(await provider.classifyNativeQuestions(direct)).toMatchObject({ stopReason: 'stop', answers: { approved: { type: 'bool', probability: 0.8 } } });
    expect(calls[1].body).toMatchObject({ state: [...parts, direct.state] });
    expect(calls).toHaveLength(2);
  });

  it('refuses unsupported or invalid image input before I/O', async () => {
    const { provider, calls, baseUrl } = await fixture();
    const images = [{ mediaType: 'image/png' as const, data: 'iVBORw0KGgo=' }];
    for (const profile of OPENROUTER_CLASSIFIER_MODELS.filter(profile => !profile.imageInput)) {
      expect(await provider.classifyNativeQuestions({ ...request, model: profile.id, images })).toMatchObject({ stopReason: 'error', answers: {}, errorMessage: 'Invalid native classifier request.' });
      await expect(new SpecializedModels(provider).classify({ model: profile.id, input: 'Review', labels: ['safe'], images })).rejects.toThrow(profile.id === 'liquid/d1' ? 'not available' : 'does not support image input');
    }
    const unknown = new OpenRouterClassifiersProvider({ type: 'operator-router', apiKey: 'disposable-router', baseUrl, model: 'future/decision' });
    for (const refused of [images.map(image => ({ ...image, data: 'https://fixture.invalid/png' })), Array(5).fill(images[0])]) {
      expect(await provider.classifyNativeQuestions({ ...request, images: refused })).toMatchObject({ stopReason: 'error' });
    }
    expect(await unknown.classifyNativeQuestions({ ...request, model: 'future/decision', images })).toMatchObject({ stopReason: 'error' });
    expect(calls).toEqual([]);
  });

  it('only publishes safe current System One IDs, even on a decoded failure', async () => {
    let id = 'gen-witness', stale = false, malformed = false;
    const sources = new Map<string, TypesafeProvider>();
    const { baseUrl } = await fixture(response => {
      if (stale) sources.clear();
      response.end(JSON.stringify({ id, answers: malformed ? {} : { approved: { type: 'noul', noul: 1 } }, usage: { output_tokens: 2 } }));
    });
    const auxiliary = new TypesafeProvider({ type: 'operator', apiKey: 'synthetic-only', baseUrl, customHeaders: { 'x-private': 'header-value' } });
    sources.set('aux', auxiliary);
    const sdk = new SpecializedModels(new MockProvider({ type: 'mock' }), value => value.replace('other-secret', 'hidden'), undefined, () => sources);
    const finite = { model: 'aux::jev-latest', state: {}, questions: { approved: { type: 'boolean' as const, prompt: 'OK?' } } };
    expect(await sdk.classifyQuestions(finite)).toMatchObject({ responseId: id });
    for (id of ['gen-synthetic-only', 'gen-header-value', 'gen-other-secret', 'bad\n', 'x'.repeat(257)]) {
      expect(await sdk.classifyQuestions(finite)).not.toHaveProperty('responseId');
    }
    id = 'gen-rejected'; malformed = true;
    const caught = await runCodemode({ code: `try { await models.classifyQuestions(${JSON.stringify(finite)}); } catch (e) { return e.responseId; }`,
      context: { sessionManager: new SessionManager(), notify() {}, provider: new MockProvider({ type: 'mock' }), specializedProviders: () => sources },
      tools: () => [], execute: async () => { throw Error('Unexpected tool'); } });
    expect(caught.content).toContain(id); expect(caught.details?.nestedCalls).toMatchObject([{ state: 'failed' }]);
    expect(JSON.stringify(caught.details)).not.toContain(id);
    stale = true;
    const error = await sdk.classifyQuestions(finite).catch(error => error);
    expect(error).toBeInstanceOf(SpecializedModelError); expect(error).not.toHaveProperty('responseId');
    expect(error.usage).toEqual({ outputTokens: 2 });
  });

  it('preserves decoded failure accounting through finite labels, questions and failed guest settlement', async () => {
    let malformed = false;
    const cost = 0.004;
    const { provider, calls } = await fixture(response => response.end(JSON.stringify({ id: 'gen-private-router-guest', answers: malformed ? {} : {
      label: { type: 'choice', choice: 'safe', confidence: 0.75, probabilities: { safe: 0.75, review: 0.25 } },
    }, usage: { input_tokens: 10, output_tokens: 2, cost, is_byok: false } })));
    expect(await new SpecializedModels(provider).classify({ model, input: 'Reviewed', labels: ['safe', 'review'] })).toMatchObject({ label: 'safe', responseId: 'gen-private-router-guest', usage: { totalTokens: 12, costUsd: cost } });
    malformed = true;
    const finite = { model, state: 7, questions: { approved: { type: 'boolean' as const, prompt: 'Approved?' } } };
    const failure = await new SpecializedModels(provider).classifyQuestions(finite).catch(error => error);
    expect(failure).toBeInstanceOf(SpecializedModelError); expect(failure.usage).toMatchObject({ totalTokens: 12, costUsd: cost });
    expect(failure.responseId).toBe('gen-private-router-guest'); expect(failure.message).not.toContain(failure.responseId);
    expect(Object.isFrozen(failure.usage)).toBe(true); expect(calls.at(-1)?.body).toMatchObject({ state: { input: 7 } });
    const result = await runCodemode({ code: `store('bad',true); await models.classifyQuestions(${JSON.stringify(finite)})`,
      context: { sessionManager: new SessionManager(), notify() {}, provider }, tools: () => [], execute: async () => { throw new Error('Unexpected tool'); } });
    expect(result.isError).toBe(true); expect(result.details?.store).toBeUndefined();
    expect(result.details).toMatchObject({ usage: { totalTokens: 12, costUsd: cost }, costComplete: true,
      nestedCalls: [{ state: 'failed', usage: { totalTokens: 12 } }] });
    expect(result.details?.nestedCalls).toHaveLength(1); expect(calls).toHaveLength(3);
    expect(JSON.stringify(result)).not.toContain('gen-private-router-guest');
  });

  it('requires explicit safe endpoints and representable keys/headers without ambient authentication', async () => {
    const { baseUrl, calls } = await fixture();
    for (const bad of ['https://user:private@host/v1', 'https://host/v1?private=token', 'https://host/v1#private', 'ftp://host/v1', 'bad']) {
      expect(() => new OpenRouterClassifiersProvider({ type: 'router', apiKey: 'disposable', baseUrl: bad })).toThrow('Invalid OpenRouter classifiers endpoint.');
    }
    for (const apiKey of [undefined, 'bad\0key', 'bad\nkey', 'bad\u{1f4a5}key']) {
      const invalid = new OpenRouterClassifiersProvider({ type: 'router', baseUrl, apiKey });
      expect(invalid.validateConfig()).toBe(false);
      await expect(invalid.classify({ model, input: 'text', labels: ['safe'] })).rejects.toThrow('OpenRouter classifiers API key is required.');
    }
    const invalid = new OpenRouterClassifiersProvider({ type: 'router', baseUrl, apiKey: 'disposable', customHeaders: { 'x-private': 'private\0header' } });
    await expect(invalid.classify({ model, input: 'text', labels: ['safe'] })).rejects.toThrow('Invalid OpenRouter classifiers request headers.');
    expect(calls).toEqual([]);
    let endpoint = '';
    vi.stubGlobal('fetch', async (url: string) => { endpoint = String(url); return new Response(JSON.stringify(output())); });
    expect((await new OpenRouterClassifiersProvider({ type: 'router', apiKey: 'disposable' }).classifyNativeQuestions(request)).stopReason).toBe('stop');
    expect(endpoint).toBe('https://openrouter.ai/api/v1/systemone');
  });

  it('handles full encoded endpoints, unknown prices, private failures, partial usage and held aborts', async () => {
    let body: unknown = output(); let raw: string | undefined;
    const { baseUrl, calls } = await fixture(response => response.end(raw ?? JSON.stringify(body)));
    const unknown = new OpenRouterClassifiersProvider({ type: 'router', apiKey: 'disposable-router', baseUrl: baseUrl + '/systemone/', model: 'future' });
    expect(await unknown.classifyNativeQuestions({ ...request, model: 'future' })).toMatchObject({ stopReason: 'stop', usage: { totalTokens: 12 } });
    expect((await unknown.classifyNativeQuestions({ ...request, model: 'future' })).usage?.costUsd).toBeUndefined();
    expect(calls[0].url).toBe('/proxy/api/v1/systemone');
    body = { answers: request.questions, usage: { input_tokens: 10 } };
    expect(await unknown.classifyNativeQuestions({ ...request, model: 'future' })).toMatchObject({ stopReason: 'error', usage: { inputTokens: 10 } });
    raw = '{private disposable-router';
    const failure = await unknown.classifyNativeQuestions({ ...request, model: 'future' });
    expect(failure.stopReason).toBe('error'); expect(failure.usage).toBeUndefined(); expect(JSON.stringify(failure)).not.toMatch(/private|disposable/);
    const controller = new AbortController();
    const held = await fixture(response => { response.write('{"answers":'); controller.abort(); });
    expect(await held.provider.classifyNativeQuestions(request, { signal: controller.signal })).toMatchObject({ stopReason: 'aborted', answers: {}, errorMessage: 'System One request cancelled.' });
    expect(held.calls).toHaveLength(1);
  });
});
