import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GitHubCopilotProvider } from './index.js';
import { buildProviderModelCatalog, collectProviderModelCatalog, flattenModelCatalog } from './model-catalog.js';
import { getProviderPublishedModels } from './provider-model-metadata.js';
import type { Message } from '../types/index.js';
import type { ProviderOAuthCredential } from './credentials.js';
import { GITHUB_COPILOT_MODELS, githubCopilotAccountModels, githubCopilotHeaders, githubCopilotModel, githubCopilotRoute, type GitHubCopilotModel } from './github-copilot.js';

const fixture = JSON.parse(readFileSync(new URL('../../../../tests/fixtures/github-copilot-routing-reference.json', import.meta.url), 'utf8')) as {
  models: GitHubCopilotModel[];
  rows: { model: string; api: string; case: string; expectedPath: string; expectedHeaders: Record<string, string> }[];
};
const imageUrl = 'data:image/png;base64,cHJvYmU=';
const message = (role: Message['role'], image = false): Message => ({ id: 'probe', role, content: 'probe', timestamp: new Date(0),
  ...(image ? { blocks: [{ type: 'image', mediaType: 'image/png', url: imageUrl }] } : {}) });
const archived = new Set(fixture.models.map(model => model.id));
const added = [['gpt-6.1-terra', 'none'], ['gpt-6.2-astra', null], ['gpt-6.2-sol', null]] as const;
const maiCode = ['mai-code-2', 'mai-code-2-flash'] as const;
const gemini4 = ['gemini-4-argon', 'gemini-4-carbon', 'gemini-4-hydrogen', 'gemini-4-neon'] as const;
const archivedModels = fixture.models.map(model => model.id === 'gemini-3.8-flash' || model.id === 'kimi-k3' ? { ...model,
  compat: { ...model.compat, supportsReasoningEffort: true },
  thinkingLevelMap: { off: null, minimal: null, low: 'low', medium: model.id === 'kimi-k3' ? null : 'medium', high: 'high', xhigh: null,
    max: model.id === 'kimi-k3' ? 'max' : null },
} : model.id === 'claude-sonnet-5.5' ? { ...model, thinkingLevelMap: { ...model.thinkingLevelMap, off: null } } : model);

const releasedMessages = ['claude-fable-5', 'claude-fable-5.1', 'claude-fable-5.2', 'claude-haiku-4.5', 'claude-haiku-5.5',
  'claude-opus-4.8', 'claude-opus-5.5', 'claude-sonnet-4.6', 'claude-sonnet-5', 'claude-sonnet-5.5'];

afterEach(() => vi.restoreAllMocks());

describe('GitHub Copilot catalogue and request intent', () => {
  it('publishes owned context/capability metadata without interpreting API list prices as subscription billing', () => {
    const provider = new GitHubCopilotProvider({ type: 'operator-alias', model: 'gpt-5-mini' }, async () => undefined);
    const expected = archivedModels.map(model => ({ id: model.id, name: model.name, api: model.api,
      contextWindow: model.contextWindow, maxOutputTokens: model.maxTokens,
      capabilities: { reasoning: model.reasoning, imageInput: model.input.includes('image'), toolCalls: true },
      ...(releasedMessages.includes(model.id) ? { promptCache: { short: 300, long: 3600 } } : {}),
      ...(model.reasoning ? model.thinkingLevelMap ? { thinkingLevelMap: model.thinkingLevelMap } : {} : { thinkingLevelMap: null }),
    }));
    const actual = getProviderPublishedModels(provider);
    const passive = expected.filter(row => !['claude-opus-5', 'gpt-5.6-terra'].includes(row.id));
    expect(provider.getPublishedModels().filter(model => archived.has(model.id))).toEqual(expected);
    expect(actual!.filter(model => archived.has(model.id))).toEqual(passive);
    actual![0].capabilities.imageInput = false;
    actual![0].contextWindow = 1;
    if (actual![0].thinkingLevelMap) actual![0].thinkingLevelMap.off = 'forged';
    expect(getProviderPublishedModels(provider)!.filter(model => archived.has(model.id))).toEqual(passive);
    expect(actual!.every(model => model.pricing === undefined)).toBe(true);
    expect(actual!.filter(model => model.promptCache).map(model => model.id)).toEqual(releasedMessages);
    expect(actual!.filter(model => model.promptCache).every(model => model.promptCache!.short === 300 && model.promptCache!.long === 3600)).toBe(true);
    const raw = provider.getPublishedModels();
    const cache = raw.find(model => model.id === 'claude-fable-5.2')!.promptCache;
    if (cache) cache.short = 10;
    expect(provider.getPublishedModels().find(model => model.id === 'claude-fable-5.2')?.promptCache).toEqual({ short: 300, long: 3600 });
    class Derived extends GitHubCopilotProvider {}
    expect(new Derived({ type: 'github-copilot', model: 'claude-fable-5.2' }, async () => undefined).getPublishedModels()
      .every(model => model.promptCache === undefined)).toBe(true);
  });

  it.each([['claude-opus-5', 'claude-opus-5.5'], ['gpt-5.6-terra', 'gpt-6.1-terra']])(
    'does not promote account-listed %s into automatic discovery even when explicitly configured', async (prior, next) => {
      const credential: ProviderOAuthCredential = { version: 1, type: 'oauth', accessToken: 'disposable-copilot', expiresAt: Date.now() + 60000,
        subscription: { provider: 'github-copilot', availableModelIds: [prior, next] } };
      const provider = new GitHubCopilotProvider({ type: 'github-copilot', model: prior }, async () => credential);
      expect(await provider.getAvailableModels()).toEqual([next]);
      const rows = flattenModelCatalog(await collectProviderModelCatalog(new Map([['github-copilot', provider]])));
      expect(rows.map(row => row.id)).not.toContain(prior);
      expect(rows.filter(row => row.available).map(row => row.id)).toEqual([next]);
      expect(githubCopilotRoute(credential, prior).model.id).toBe(prior);
    });

  it('requires fresh account discovery for availability and fails closed offline, after logout, or on discovery failure', async () => {
    let current: ProviderOAuthCredential | undefined = { version: 1, type: 'oauth', accessToken: 'disposable-copilot', expiresAt: Date.now() + 60000,
      subscription: { provider: 'github-copilot', availableModelIds: ['gpt-5-mini', 'unknown'] } };
    const source = vi.fn(async () => current), provider = new GitHubCopilotProvider({ type: 'github-copilot', model: 'gpt-5-mini' }, source);
    const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Unexpected network'));
    const collect = async (discover: boolean) => flattenModelCatalog(await collectProviderModelCatalog(new Map([['operator-alias', provider]]), { discover }));
    const offline = await collect(false);
    expect(offline).toHaveLength(43);
    expect(offline.every(model => !model.available)).toBe(true);
    expect(source).not.toHaveBeenCalled();
    expect((await collect(true)).filter(model => model.available).map(model => model.id)).toEqual(['gpt-5-mini']);
    expect((await collect(false)).every(model => !model.available)).toBe(true);
    current = undefined;
    expect((await collect(true)).every(model => !model.available)).toBe(true);
    source.mockRejectedValueOnce(new Error('private-credential-failure'));
    const failed = await collect(true);
    expect(failed.every(model => !model.available)).toBe(true);
    expect(source).toHaveBeenCalledTimes(3);
    expect(JSON.stringify(failed)).not.toMatch(/private-credential-failure|disposable-copilot/u);
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each(added)(
    'publishes %s without asserting account entitlement or subscription prices', async (model, off) => {
      let availableModelIds = ['gpt-5-mini'];
      const provider = new GitHubCopilotProvider({ type: 'github-copilot', model }, async () => ({ version: 1, type: 'oauth',
        accessToken: 'disposable-copilot-profile', expiresAt: Date.now() + 3_600_000, subscription: { provider: 'github-copilot', availableModelIds } }));
      const catalogue = (discover: boolean) => collectProviderModelCatalog(new Map([['github-copilot', provider]]), { discover }).then(flattenModelCatalog);
      const passive = (await catalogue(false)).find(row => row.id === model);
      expect(passive).toMatchObject({ api: 'openai-responses', contextWindow: 1_050_000, maxOutputTokens: 128_000,
        available: false, capabilities: { reasoning: true, imageInput: true, toolCalls: true } });
      const published = provider.getPublishedModels().find(row => row.id === model);
      expect(published?.thinkingLevelMap).toEqual({ off, minimal: null, low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'max' });
      expect(published?.pricing).toBeUndefined();
      const peer = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Unexpected request'));
      expect((await catalogue(true)).find(row => row.id === model)?.available).toBe(false);
      const messages = [message('user', true)];
      await expect(provider.chat(messages)).rejects.toThrow('GitHub Copilot request failed.');
      expect(peer).not.toHaveBeenCalled();
      availableModelIds = [model];
      expect((await catalogue(true)).filter(row => row.available).map(row => row.id)).toEqual([model]);
      peer.mockResolvedValueOnce(new Response('data: {"type":"response.completed","response":{"status":"completed","output":[{"type":"message","id":"msg_profile","role":"assistant","content":[{"type":"output_text","text":"ok"}]}]}}\n\n',
        { headers: { 'content-type': 'text/event-stream' } }));
      expect(await provider.chat(messages, { thinking: 'xhigh', maxTokens: 128_000 })).toMatchObject({ model, api: 'openai-responses', providerThinkingLevel: 'xhigh' });
      const [url, init] = peer.mock.calls[0]!;
      expect(url).toBe('https://api.individual.githubcopilot.com/responses');
      expect(JSON.parse(String(init?.body))).toMatchObject({ model, max_output_tokens: 128_000, reasoning: { effort: 'medium', summary: 'auto' }, input: [
        { role: 'user', content: [{ type: 'input_text', text: 'probe' }, { type: 'input_image', image_url: imageUrl }] },
        { type: 'configuration_update', reasoning: { effort: 'xhigh' } },
      ] });
    });

  it.each(maiCode)('keeps %s on the account-filtered Responses route without granting managed effort', async model => {
    const base: ProviderOAuthCredential = { version: 1, type: 'oauth', accessToken: 'disposable-mai-token', expiresAt: 1_000,
      subscription: { provider: 'github-copilot', availableModelIds: ['gpt-5-mini'] } };
    expect(() => githubCopilotRoute(base, model, 0)).toThrow('GitHub Copilot subscription or model is unavailable.');
    const selected = githubCopilotRoute({ ...base, subscription: { provider: 'github-copilot', availableModelIds: [model] } }, model, 0);
    expect(selected).toMatchObject({ url: 'https://api.individual.githubcopilot.com/responses', model: { id: model, contextWindow: 1_050_000,
      maxTokens: 128_000, input: ['text', 'image'], compat: { supportsMidConvoSystemMessages: true } } });
    expect(selected.model.compat).not.toHaveProperty('supportsMidConvoEffort');
    expect(selected.model.compat).not.toHaveProperty('supportsAdditionalTools');
  });

  it('admits Claude Fable 5.2 only on the account-listed Messages route', async () => {
    const model = 'claude-fable-5.2';
    const credential: ProviderOAuthCredential = { version: 1, type: 'oauth', accessToken: 'disposable-fable-copilot', expiresAt: Date.now() + 60_000,
      subscription: { provider: 'github-copilot', availableModelIds: ['claude-fable-5.1'] } };
    const provider = new GitHubCopilotProvider({ type: 'github-copilot', model }, async () => credential);
    expect(provider.getPublishedModels().find(row => row.id === model)).toEqual({ id: model, name: 'Claude Fable 5.2', api: 'anthropic-messages',
      contextWindow: 1_000_000, maxOutputTokens: 128_000, capabilities: { reasoning: true, imageInput: true, toolCalls: true },
      thinkingLevelMap: { off: null, xhigh: 'xhigh', max: 'max' }, promptCache: { short: 300, long: 3600 } });
    const peer = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Unexpected request'));
    expect(await provider.getAvailableModels()).toEqual(['claude-fable-5.1']);
    await expect(provider.chat([message('user')])).rejects.toThrow('GitHub Copilot request failed.');
    expect(peer).not.toHaveBeenCalled();
    credential.subscription = { provider: 'github-copilot', availableModelIds: [model] };
    expect(await provider.getAvailableModels()).toEqual([model]);
    expect(githubCopilotRoute(credential, model)).toMatchObject({ url: 'https://api.individual.githubcopilot.com/v1/messages?beta=true', model: {
      id: model, input: ['text', 'image'], cost: { input: 8, output: 40, cacheRead: 0.2, cacheWrite: 10 },
    } });
  });

  it.each(gemini4)('admits %s only on an account-listed Completions route', model => {
    const base: ProviderOAuthCredential = { version: 1, type: 'oauth', accessToken: 'disposable-gemini-token', expiresAt: 1_000,
      subscription: { provider: 'github-copilot', availableModelIds: ['gemini-3.8-flash'] } };
    expect(() => githubCopilotRoute(base, model, 0)).toThrow('GitHub Copilot subscription or model is unavailable.');
    const selected = githubCopilotRoute({ ...base, subscription: { provider: 'github-copilot', availableModelIds: [model] } }, model, 0);
    expect(selected).toMatchObject({ url: 'https://api.individual.githubcopilot.com/chat/completions', model: { id: model,
      contextWindow: 1_048_576, maxTokens: 65_536, input: ['text', 'image'], compat: { supportsReasoningEffort: true } } });
  });

  it('does not expose expired subscription models as available even if the credential source returns a stale value', async () => {
    const provider = new GitHubCopilotProvider({ type: 'github-copilot', model: 'gpt-5-mini' }, async () => ({
      version: 1, type: 'oauth', accessToken: 'disposable-expired', expiresAt: Date.now() - 1,
      subscription: { provider: 'github-copilot', availableModelIds: ['gpt-5-mini'] },
    }));
    const catalog = flattenModelCatalog(await collectProviderModelCatalog(new Map([['github-copilot', provider]])));
    expect(catalog.every(model => !model.available)).toBe(true);
  });

  it('does not let configured/custom entries bypass authoritative discovery, while retaining ordinary catalogue behavior', () => {
    const state = { provider: 'subscription', configured: true, configuredModel: 'hidden', discoveryAuthoritative: true, discoveredModels: ['visible'] };
    const custom = [{ key: 'subscription:custom', provider: 'subscription', id: 'custom', name: 'Custom', createdAt: '2026-01-01', updatedAt: '2026-01-01', capabilities: { reasoning: false, imageInput: false, toolCalls: true } }];
    const rows = flattenModelCatalog(buildProviderModelCatalog([state], custom));
    expect(rows.filter(model => model.available).map(model => model.id)).toEqual(['visible']);
    const ordinary = { ...state, discoveryAuthoritative: false };
    expect(flattenModelCatalog(buildProviderModelCatalog([ordinary], custom)).every(model => model.available)).toBe(true);
  });
  it('binds all 35 declarations and their A/C/R identities to the independently executed Copilot SDK', () => {
    expect(GITHUB_COPILOT_MODELS.filter(model => archived.has(model.id))).toEqual(archivedModels);
    expect(GITHUB_COPILOT_MODELS.filter(model => !archived.has(model.id)).map(model => model.id)).toEqual(['claude-fable-5.2', ...gemini4, ...added.map(([id]) => id), ...maiCode]);
    expect(fixture.rows).toHaveLength(210);
    for (const row of fixture.rows) expect(githubCopilotModel(row.model).api).toBe(row.api);
    expect(() => githubCopilotModel('gpt-4o')).toThrow('GitHub Copilot model is not supported.');
    expect(() => githubCopilotModel('__proto__')).toThrow('GitHub Copilot model is not supported.');
  });

  it('intersects account visibility with the pinned catalogue without changing API identity or adding aliases', () => {
    expect(githubCopilotAccountModels([])).toEqual([]);
    const result = githubCopilotAccountModels(['gpt-5-mini', 'claude-fable-5', 'gpt-5-mini', 'unknown', '__proto__']);
    expect(result.map(model => [model.id, model.api])).toEqual([
      ['claude-fable-5', 'anthropic-messages'], ['gpt-5-mini', 'openai-responses'],
    ]);
    expect(GITHUB_COPILOT_MODELS).toHaveLength(45);
  });

  it('routes every admitted account model to its captured protocol on the credential-selected Copilot tier', () => {
    const credential: ProviderOAuthCredential = { version: 1, type: 'oauth', accessToken: 'tid=probe;proxy-ep=proxy.business.githubcopilot.com', expiresAt: 1000,
      subscription: { provider: 'github-copilot', availableModelIds: GITHUB_COPILOT_MODELS.map(model => model.id) } };
    const before = structuredClone(credential);
    for (const row of fixture.rows) {
      const route = githubCopilotRoute(credential, row.model, 0);
      expect(route.url).toBe('https://api.business.githubcopilot.com' + row.expectedPath);
      expect(route.model.id).toBe(row.model); expect(route.model.api).toBe(row.api);
    }
    expect(credential).toEqual(before);
  });

  it('refuses expired, non-subscription and unavailable models rather than inferring access from a label', () => {
    const credential: ProviderOAuthCredential = { version: 1, type: 'oauth', accessToken: 'disposable-token', expiresAt: 1000,
      subscription: { provider: 'github-copilot', availableModelIds: ['gpt-5-mini', 'unknown'] } };
    expect(() => githubCopilotRoute(credential, 'gpt-5-mini', 1000)).toThrow('GitHub Copilot subscription or model is unavailable.');
    expect(() => githubCopilotRoute({ ...credential, subscription: undefined }, 'gpt-5-mini', 0)).toThrow('GitHub Copilot subscription or model is unavailable.');
    expect(() => githubCopilotRoute(credential, 'claude-fable-5', 0)).toThrow('GitHub Copilot subscription or model is unavailable.');
    expect(() => githubCopilotRoute(credential, 'unknown', 0)).toThrow('GitHub Copilot model is not supported.');
    expect(() => githubCopilotRoute({ ...credential, accessToken: 'proxy-ep=evil.example' }, 'gpt-5-mini', 0)).toThrow('Invalid GitHub Copilot token endpoint.');
  });

  it('does not expose mutable route, pricing, compatibility or image-limit declarations', () => {
    const model = githubCopilotModel('claude-fable-5');
    for (const [object, key, value] of [[model, 'api', 'openai-responses'], [model.input, '0', 'foreign'],
      [model.cost, 'input', 0], [model.compat!, 'forceAdaptiveThinking', false], [model.thinkingLevelMap!, 'off', 'none'],
      [model.inputLimits!.images.resize, 'maxBytes', 1], [model.headers, 'User-Agent', 'foreign']] as const) {
      expect(Reflect.set(object, key, value)).toBe(false);
    }
    expect(model).toEqual(fixture.models[0]);
  });

  it.each(['anthropic-messages', 'openai-completions', 'openai-responses'])('matches captured Copilot identity and logical-message intent for %s', api => {
    for (const row of fixture.rows.filter(row => row.api === api)) {
      const messages = [message('user', row.case === 'user-image')];
      if (row.case === 'agent' || row.case === 'tool-image') messages.push(message('assistant'), message('tool', row.case === 'tool-image'));
      const before = structuredClone(messages);
      const headers = githubCopilotHeaders('disposable-copilot-routing-reference', messages);
      const actual = Object.fromEntries(Object.entries(headers).filter(([name]) => name !== 'Content-Type').map(([name, value]) => [name.toLowerCase(), value]));
      const expected = Object.fromEntries(Object.entries(row.expectedHeaders).filter(([name]) => !name.startsWith('anthropic-')));
      expect(actual).toEqual(expected);
      expect(headers['Content-Type']).toBe('application/json');
      expect(messages).toEqual(before);
    }
  });

  it('does not mistake assistant/system image blocks for vision input or let earlier turns determine initiator', () => {
    const headers = githubCopilotHeaders('disposable-token', [message('system', true), message('assistant', true), message('user')]);
    expect(headers['X-Initiator']).toBe('user');
    expect(headers['Copilot-Vision-Request']).toBeUndefined();
    expect(githubCopilotHeaders('disposable-token', [])['X-Initiator']).toBe('user');
  });

  it.each(['', 'bad\nheader', 'bad token'])('refuses invalid bearer tokens before constructing request headers (%j)', token => {
    expect(() => githubCopilotHeaders(token, [])).toThrow('Invalid GitHub Copilot token.');
  });
});
