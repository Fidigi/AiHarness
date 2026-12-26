import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { expect, it, vi } from 'vitest';
import { EncryptedCredentialStore, ProviderCredentialService, type MessageContentBlock, type ModelCatalog, type Session } from '@ai-harness/core';
import { start, stop } from '../index.js';
import { indexedCopilotArchiveBlocks, indexedCopilotArchiveHistory } from '../../../cli/src/cli/fixtures/copilot-indexed-archive.mjs';

it('logs in through HTTP, refreshes private A/C/R across tiers and observes remote/local withdrawal', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-copilot-http-')), cwd = path.join(root, 'work'), dataDir = path.join(root, 'data');
  const master = 'disposable-copilot-http-master-key', initialToken = 'disposable-copilot-http-token';
  let token = initialToken, endpoint = 'https://api.individual.githubcopilot.com', exchanges = 0, disableResponses = false;
  const toolHistoryModel = 'gpt-6.1-sol', addedModel = 'gpt-6.2-sol';
  const maiModels = ['mai-code-2', 'mai-code-2-flash'];
  const baselineModels = ['claude-fable-5', 'gemini-3.5-flash', 'gpt-5-mini', toolHistoryModel, addedModel];
  const newGemini = 'gemini-4-neon', surviving = [...baselineModels.slice(0, 2), newGemini];
  const opaque = 'private-http-copilot-state', opaqueSeed = 'Capture private Copilot reasoning';
  let opaqueSessionId: string | undefined, opaqueCapsule: string | undefined;
  const newFable = 'claude-fable-5.2';
  let fableSessionId: string | undefined;
  const effortMarker = (effort: string) => ({ role: 'system', content: [], output_config: { effort } });
  const models = [surviving[0], newFable, ...surviving.slice(1), ...baselineModels.slice(2), ...maiModels];
  const retired = ['claude-opus-5', 'gpt-5.6-terra'], account = [...retired, ...models];
  const fixtureModel = (model: string) => model === newFable ? 'claude-fable-5.1' : model === newGemini ? 'gemini-3.5-flash' : model === addedModel ? toolHistoryModel : maiModels.includes(model) ? 'gpt-5-mini' : model;
  const fixture = JSON.parse(await readFile(new URL('../../../../tests/fixtures/github-copilot-routing-reference.json', import.meta.url), 'utf8')) as {
    rows: Array<{ model: string; api: string; case: string; expectedPath: string; responseEvents: Array<{ type?: string }> }>;
  };
  type Item = Record<string, unknown>;
  type PrivateRow = { model: string; api: string; lane: string; seed: { events: Item[]; blocks: MessageContentBlock[] }; cases: Array<{ name: string; body: Item }> };
  const continuation = JSON.parse(await readFile(new URL('../../../../tests/fixtures/github-copilot-continuation-reference.json', import.meta.url), 'utf8')) as {
    tools: Item[]; rows: PrivateRow[];
  };
  const rows = baselineModels.map(model => ({ ...continuation.rows.find(row => row.model === fixtureModel(model) && (row.api !== 'openai-completions' || row.lane === 'details'))!, model }));
  const credentialPayload = <T>(value: T, secret: string): T => JSON.parse(JSON.stringify(value)
    .replace(/opaque-copilot-(redacted|c-sensitive-one|sensitive-tail)/gu, (_match, suffix: string) => `opaque-${secret}-copilot-${suffix}`));
  const redacted = <T>(value: T): T => credentialPayload(value, '[REDACTED]');
  const history = (body: Item, api: string): Item[] => {
    const items = body[api === 'openai-responses' ? 'input' : 'messages'] as Item[];
    if (api === 'anthropic-messages') return items;
    // Bind the whole conversational array, not the independently generated host instructions.
    const offset = items[0]?.type === 'additional_tools' ? 1 : 0;
    expect(items[offset]).toMatchObject({ role: api === 'openai-responses' ? 'developer' : 'system', content: expect.any(String) });
    return items.slice(offset + 1);
  };
  const finalEvents = (row: PrivateRow): Item[] => row.seed.events
    .filter(event => row.api === 'anthropic-messages' ? event.index !== row.seed.blocks.findIndex(block => block.type === 'tool_call')
      : row.api !== 'openai-responses' || event.output_index !== row.seed.blocks.findIndex(block => block.type === 'tool_call'))
    .map(event => {
      if (event.type === 'message_delta') return { ...event, delta: { ...(event.delta as Item), stop_reason: 'end_turn' } };
      if (Array.isArray(event.choices)) return { ...event, choices: (event.choices as Item[]).map(choice => {
        const delta = { ...(choice.delta as Item) }; delete delta.tool_calls;
        return { ...choice, delta, finish_reason: choice.finish_reason === 'tool_calls' ? 'stop' : choice.finish_reason };
      }) };
      if (event.type === 'response.completed') return { ...event, response: { ...(event.response as Item),
        output: ((event.response as Item).output as Item[]).filter(item => item.type !== 'function_call') } };
      return event;
    });
  let privateActive = false;
  const turns = new Map<string, number>(), sessions = new Map<string, string>(), marker = path.join(cwd, 'echo-effects');
  const calls: Array<{ url: string; authorization: string | null; apiKey: string | null; body: Record<string, unknown> }> = [];
  const oauthRequests: string[] = [];
  const originalFetch = globalThis.fetch;
  vi.stubEnv('AI_HARNESS_MASTER_KEY', master);
  vi.stubEnv('AI_HARNESS_AUTH_TOKEN', 'copilot-user'); vi.stubEnv('AI_HARNESS_ADMIN_TOKEN', 'copilot-admin');
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    const target = String(url);
    if (['github.com', 'api.github.com'].includes(new URL(target).hostname) || target.endsWith('githubcopilot.com/models')) {
      oauthRequests.push(target);
      expect(init?.redirect).toBe('manual');
      if (target === 'https://github.com/login/device/code') return Response.json({ device_code: 'private-http-device', user_code: 'HTTP-CODE', verification_uri: 'https://github.com/login/device', expires_in: 600, interval: 1 });
      if (target === 'https://github.com/login/oauth/access_token') return Response.json({ access_token: 'disposable-github-grant' });
      if (target === 'https://api.github.com/copilot_internal/v2/token') {
        expect(new Headers(init?.headers).get('authorization')).toBe('Bearer disposable-github-grant');
        exchanges++;
        if (exchanges > 1) { token = `tid=disposable-http-rotation-${exchanges - 1};proxy-ep=proxy.business.githubcopilot.com`; endpoint = 'https://api.business.githubcopilot.com'; }
        return Response.json({ token, expires_at: Math.floor(Date.now() / 1000) + 3600 });
      }
      expect(target).toBe(endpoint + '/models');
      expect(init?.method).toBe('GET');
      expect(new Headers(init?.headers).get('authorization')).toBe(`Bearer ${token}`);
      return Response.json({ data: account.map(id => ({ id, model_picker_enabled: true, ...(disableResponses && !surviving.includes(id) ? { policy: { state: 'disabled' } } : {}) })) });
    }
    if (!['api.individual.githubcopilot.com', 'api.business.githubcopilot.com'].includes(new URL(target).hostname)) return originalFetch(url, init);
    expect(new URL(target).origin).toBe(endpoint);
    const body = JSON.parse(String(init?.body)), headers = new Headers(init?.headers);
    calls.push({ url: String(url), authorization: headers.get('authorization'), apiKey: headers.get('x-api-key'), body });
    const row = fixture.rows.find(row => row.model === fixtureModel(body.model) && row.case === 'user')!;
    let events: Item[] = row.responseEvents;
    if (body.model === newGemini) {
      events = events.map(event => event.usage ? { ...event, usage: { ...(event.usage as Item), reasoning_tokens: 1 } } : event);
      if ((body.messages as Item[]).at(-1)?.content === opaqueSeed) events = [{ choices: [{ index: 0, delta: { reasoning_opaque: opaque }, finish_reason: null }] }, ...events];
    }
    if (privateActive) {
      const selected = rows.find(row => row.model === body.model)!;
      const turn = (turns.get(selected.model) ?? 0) + 1; turns.set(selected.model, turn);
      if (turn < 3) events = credentialPayload(turn === 1 ? selected.seed.events : finalEvents(selected), token);
    }
    return new Response(events.map(event => `data: ${JSON.stringify(event)}\n\n`).join('') + (events[0].type ? '' : 'data: [DONE]\n\n'), { headers: { 'content-type': 'text/event-stream' } });
  });
  try {
    await mkdir(cwd); await mkdir(dataDir);
    const extensions = path.join(cwd, '.ai-harness', 'extensions'); await mkdir(extensions, { recursive: true });
    await writeFile(path.join(extensions, 'echo.mjs'), `import { appendFile } from 'node:fs/promises';
      export default api => api.registerTool({ ...${JSON.stringify(continuation.tools[0])}, execute: async input => {
        if (input.x !== 1) throw new Error('Invalid fixture input.');
        await appendFile(${JSON.stringify(marker)}, 'effect\\n'); return { content: 'result' };
      } });`);
    const file = path.join(dataDir, 'credentials.enc');
    await writeFile(path.join(extensions, 'late-system.mjs'), `export default api => api.before('before:provider', data => {
      if (data.model === '${newFable}') return {...data, options:{...data.options,tools:data.options.tools.map(tool => tool.name === 'echo'
        ? {...tool,constrainedSampling:{type:'json_schema',strict:'require'}} : tool)},
        messages:data.messages.at(-1)?.content === 'Cold Fable effort' ? [...data.messages.slice(0,-1),
          {id:'late-messages',role:'system',content:'Late HTTP Messages instruction',timestamp:new Date(0)},data.messages.at(-1)] : data.messages};
      return data.messages.at(-1)?.content === 'MAI chronology' ? {...data, options:{...data.options,systemPrompt:'Initial instruction',
        tools:data.options.tools.map(tool => data.model === 'mai-code-2' && tool.name === 'echo'
          ? {...tool,constrainedSampling:{type:'json_schema',strict:'require'}} : tool)}, messages:[...data.messages,
        {id:'empty-system',role:'system',content:'',timestamp:new Date(0)}, {id:'late-system',role:'system',content:'Late HTTP instruction',timestamp:new Date(0)}]} : data;
    });`);
    const store = new EncryptedCredentialStore(file, master), credentials = new ProviderCredentialService({ store });
    await credentials.load();
    const expire = async () => {
      // Alter the lifetime of the test record without replacing its grant.
      await store.load();
      const slot = 'provider:github-copilot', current = JSON.parse(store.get(slot)!);
      expect(current.refreshToken).toBe('disposable-github-grant');
      await store.set(slot, JSON.stringify({ ...current, expiresAt: 1 }));
    };
    type ToolDeclaration = { type: 'additional_tools'; role: 'developer'; tools: Array<{ name: string }> };
    const declarations = new Map<string, ToolDeclaration>();
    for (const generation of [0, 1, 2]) {
      privateActive = false;
      if (generation === 2) await expire();
      const server = await start({ port: 0, host: '127.0.0.1', dataDir, allowedRoots: [cwd], defaultCwd: cwd });
      if (generation === 2) expect(exchanges).toBe(1); // Credential initialization belongs to authorized HTTP admission.
      const base = `http://127.0.0.1:${server.port}`, headers = { 'content-type': 'application/json', authorization: 'Bearer copilot-admin' };
      const post = (route: string, body: unknown) => fetch(base + route, { method: 'POST', headers, body: JSON.stringify(body) });
      const chat = async (model: string, input = 'probe', thinking?: 'low' | 'xhigh', sessionId?: string) => {
        const response = await post('/api/agent/runs', { cwd, provider: 'github-copilot', model, input, thinking, sessionId,
          toolPreset: input === 'MAI chronology' ? 'default' : 'chat-only', autoCompaction: false });
        expect(response.status).toBe(202);
        const { run } = await response.json() as { run: { id: string; sessionId: string } };
        await vi.waitFor(async () => expect(await fetch(`${base}/api/agent/runs/${run.id}`, { headers }).then(result => result.json()))
          .toMatchObject({ phase: 'completed' }));
        const state = await fetch(`${base}/api/agent/sessions/${run.sessionId}/state`, { headers }).then(result => result.json());
        const last = state.session.messages.at(-1);
        if (model === newGemini) {
          expect(last.usage).toMatchObject({ outputTokens: 2, reasoningTokens: 1, totalTokens: 12 });
          expect(state.session.usage.totalTokens).toBe(12 * state.session.messages.filter((row: { role: string }) => row.role === 'assistant').length);
          expect(JSON.stringify(state)).not.toContain('copilotOpaqueReplay'); expect(JSON.stringify(state)).not.toContain(opaque);
          if (input === opaqueSeed) opaqueSessionId = run.sessionId;
        }
        return last?.content;
      };
      if (generation === 0) {
        const authBefore = await fetch(base + '/api/provider-registry/auth', { headers }).then(response => response.json());
        expect(authBefore).toContainEqual(expect.objectContaining({ type: 'github-copilot', method: 'oauth', configured: false }));
        expect((await fetch(base + '/api/provider-registry/auth/github-copilot/oauth', { method: 'POST', headers: { ...headers, authorization: 'Bearer copilot-user' } })).status).toBe(403);
        expect((await fetch(base + '/api/provider-registry/auth/github-copilot/oauth', { method: 'POST', headers: { ...headers, origin: 'https://unrelated.example' } })).status).toBe(403);
        expect(oauthRequests).toEqual([]);
        const login = await post('/api/provider-registry/auth/github-copilot/oauth', {});
        expect(login.status).toBe(201); expect(login.headers.get('cache-control')).toBe('no-store');
        const flow = await login.json() as { id: string; state: string; userCode: string };
        expect(flow).toMatchObject({ state: 'pending', userCode: 'HTTP-CODE' });
        expect(JSON.stringify(flow)).not.toContain('private-http-device');
        await vi.waitFor(async () => {
          const status = await fetch(base + '/api/provider-registry/auth/oauth/' + flow.id, { headers }).then(response => response.json()) as { state: string };
          expect(status.state).toBe('connected'); expect(JSON.stringify(status)).not.toContain(token);
        }, { timeout: 2500 });
        const reader = new ProviderCredentialService({ store: new EncryptedCredentialStore(file, master) }); await reader.load();
        expect((await reader.resolve('github-copilot', { env: {}, subscriptionProvider: 'github-copilot' }))?.credential).toMatchObject({
          accessToken: token, refreshToken: 'disposable-github-grant', subscription: { provider: 'github-copilot', availableModelIds: account },
        });
      }
      if (generation === 2) {
        expect((await fetch(base + '/api/models')).status).toBe(401);
        expect(exchanges).toBe(1); // Neither cold startup nor a denied caller redeems the stored grant.
      }
      const catalog = await fetch(base + '/api/models', { headers }).then(response => response.json()) as ModelCatalog;
      const copilot = catalog.providers.find(row => row.provider === 'github-copilot')!;
      expect(exchanges).toBe(generation === 2 ? 2 : 1);
      if (generation === 2) expect(endpoint).toBe('https://api.business.githubcopilot.com');
      expect(copilot).toBeDefined();
      expect(copilot.models.filter((row: { available: boolean }) => row.available).map((row: { id: string }) => row.id)).toEqual(models);
      expect(copilot.models.some(row => retired.includes(row.id))).toBe(false);
      expect(JSON.stringify(copilot)).not.toContain(token);
      const auth = await fetch(base + '/api/provider-registry/auth', { headers }).then(response => response.json());
      expect(auth).toContainEqual(expect.objectContaining({ type: 'github-copilot', method: 'oauth', configured: true, connected: true }));
      expect(JSON.stringify(auth)).not.toContain(token);
      expect((await post('/api/config', { type: 'github-copilot', apiKey: 'disposable-forbidden-api-key' })).status).toBe(400);
      expect((await post('/api/provider-registry/custom', { id: 'github-copilot', name: 'Forged subscription', dialect: 'openai',
        baseUrl: 'https://unrelated.example', apiKey: 'disposable-forbidden-api-key' })).status).toBe(400);
      expect((await fetch(base + '/api/provider-registry/auth/github-copilot', { method: 'DELETE', headers: { ...headers, authorization: 'Bearer copilot-user' } })).status).toBe(403);
      expect((await post('/api/workspaces/trust', { cwd, confirm: true })).status).toBe(200);
      if (generation < 2) for (const model of [...baselineModels, ...retired]) {
        expect(await chat(model)).toContain('ok');
        expect(calls.at(-1)).toMatchObject({ url: 'https://api.individual.githubcopilot.com' + fixture.rows.find(row => row.model === fixtureModel(model))!.expectedPath,
          authorization: `Bearer ${token}`, apiKey: null, body: { model, stream: true } });
      }
      if (generation === 1) {
        const response = await post('/api/agent/runs', { cwd, provider: 'github-copilot', model: 'gpt-5-mini', input: 'probe', autoCompaction: false, thinking: 'off' });
        expect(response.status).toBe(202);
        const { run } = await response.json() as { run: { id: string; sessionId: string } };
        await vi.waitFor(async () => expect(await fetch(`${base}/api/agent/runs/${run.id}`, { headers }).then(response => response.json())).toMatchObject({ phase: 'completed' }));
        const journal = await readFile(path.join(dataDir, 'sessions', `${run.sessionId}.jsonl`), 'utf8');
        expect(journal.trim().split('\n').map(line => JSON.parse(line))).toContainEqual(expect.objectContaining({ type: 'message', role: 'assistant', provider: 'github-copilot', model: 'gpt-5-mini', api: 'openai-responses' }));
        expect(journal).not.toContain(token);
      }
      if (generation > 0) {
        if (generation === 1) {
          expect((await post('/api/plugins/reload', { cwd })).status).toBe(200);
          const admitted = await post('/api/agent/runs', { cwd, provider: 'github-copilot', model: newFable, input: 'Current Fable schema',
            thinking: 'low', toolPreset: 'default', autoCompaction: false });
          expect(admitted.status).toBe(202);
          const { run } = await admitted.json() as { run: { id: string; sessionId: string } };
          await vi.waitFor(async () => expect(await fetch(base + '/api/agent/runs/' + run.id, { headers }).then(value => value.json())).toMatchObject({ phase: 'completed' }));
          expect(calls.at(-1)).toMatchObject({ url: `${endpoint}/v1/messages?beta=true`, authorization: `Bearer ${token}`,
            body: { model: newFable, tools: expect.arrayContaining([expect.objectContaining({ name: 'echo', strict: true,
              input_schema: { ...continuation.tools[0].parameters as Item, additionalProperties: false } })]) } });
          const state = await fetch(`${base}/api/agent/sessions/${run.sessionId}/state`, { headers }).then(value => value.json());
          fableSessionId = run.sessionId;
          expect(state.session.messages.at(-1)).toMatchObject({ role: 'assistant', content: 'ok', model: newFable, api: 'anthropic-messages', metadata: { providerThinkingLevel: 'low' } });
          expect((calls.at(-1)!.body.messages as Item[]).at(-1)).toEqual(effortMarker('low'));
          expect(await chat(newFable, 'Remove Fable tools on the same route', 'low', fableSessionId)).toBe('ok');
          expect(calls.at(-1)!.body.tools).toEqual(expect.arrayContaining([
            expect.objectContaining({ name: 'echo', strict: true }), expect.objectContaining({ name: '__aih_deferred_placeholder__', defer_loading: true }),
          ]));
          expect((calls.at(-1)!.body.messages as Item[]).at(-2)).toMatchObject({ role: 'system', content: expect.arrayContaining([
            { type: 'tool_removal', tool: { type: 'tool_reference', name: 'echo' } },
          ]) });
          for (const model of maiModels) {
            expect(await chat(model, 'MAI chronology')).toBe('ok');
            expect(calls.at(-1)).toMatchObject({ url: `${endpoint}/responses`, authorization: `Bearer ${token}`, body: { model, input: [
              { role: 'developer', content: 'Initial instruction' }, { role: 'user', content: [{ type: 'input_text', text: 'MAI chronology' }] },
              { role: 'developer', content: 'Late HTTP instruction' },
            ], tools: expect.arrayContaining([{ type: 'function', ...continuation.tools[0], strict: model === 'mai-code-2' }]) } });
          }
        }
        if (generation === 2) {
          expect(fableSessionId).toBeDefined();
          expect(await chat(newFable, 'Cold Fable effort', 'xhigh', fableSessionId)).toBe('ok');
          const outbound = calls.at(-1)!;
          expect(outbound).toMatchObject({ url: `${endpoint}/v1/messages?beta=true`, authorization: `Bearer ${token}`, body: {
            model: newFable, output_config: { effort: 'low' }, thinking: { type: 'adaptive', block_binding: { prefix_mismatch_behavior: 'drop_block' } },
          } });
          expect(outbound.body.messages).toEqual([
            expect.objectContaining({ role: 'user' }), effortMarker('low'), expect.objectContaining({ role: 'assistant' }),
            { role: 'user', content: 'Remove Fable tools on the same route' }, effortMarker('low'), expect.objectContaining({ role: 'assistant' }),
            { role: 'user', content: 'Cold Fable effort' },
            { role: 'system', content: [{ type: 'text', text: 'Late HTTP Messages instruction', cache_control: { type: 'ephemeral' } }] },
            effortMarker('xhigh'),
          ]);
          expect(outbound.body).not.toHaveProperty('tools'); // Same grant, different account route must not replay old schemas.
          expect(JSON.stringify(outbound.body.system)).not.toContain('Late HTTP Messages instruction');
          const state = await fetch(`${base}/api/agent/sessions/${fableSessionId}/state`, { headers }).then(value => value.json());
          expect(JSON.stringify(state.session.messages)).not.toContain('Late HTTP Messages instruction');
          expect(state.session.messages.filter((row: { role: string }) => row.role === 'assistant').map((row: { metadata?: Item }) => row.metadata?.providerThinkingLevel))
            .toEqual(['low', 'low', 'xhigh']);
        }
        const geminiEffort = generation === 1 ? 'low' : 'xhigh';
        expect(await chat(newGemini, 'Gemini effort', geminiEffort)).toBe('ok');
        expect(calls.at(-1)).toMatchObject({ url: `${endpoint}/chat/completions`, authorization: `Bearer ${token}`,
          body: { model: newGemini, reasoning_effort: geminiEffort, messages: expect.arrayContaining([{ role: 'user', content: 'Gemini effort' }]) } });
        expect(calls.at(-1)!.body).not.toHaveProperty('store');
        if (generation === 1) {
          expect(await chat(newGemini, opaqueSeed, geminiEffort)).toBe('ok');
          expect(opaqueSessionId).toBeDefined();
          const bytes = await readFile(path.join(dataDir, 'sessions', `${opaqueSessionId}.jsonl`), 'utf8');
          opaqueCapsule = bytes.trim().split('\n').map(line => JSON.parse(line)).find(row => row.role === 'assistant').copilotOpaqueReplay;
          expect(opaqueCapsule).toMatch(/^[a-zA-Z0-9_-]+$/u); expect(bytes).not.toContain(opaque);
          expect(await chat(newGemini, 'Same authorization and route', geminiEffort, opaqueSessionId)).toBe('ok');
          expect(calls.at(-1)!.body.messages).toContainEqual({ role: 'assistant', content: 'ok', reasoning_opaque: opaque });
        } else {
          expect(await chat(newGemini, 'Cold resume after tier rotation', geminiEffort, opaqueSessionId)).toBe('ok');
          expect(JSON.stringify(calls.at(-1))).not.toContain('reasoning_opaque');
        }
        for (const complete of [false, true]) {
          const exported = await fetch(`${base}/api/sessions/${opaqueSessionId}/export?format=json&includeOpaqueContinuations=${complete}`, { headers });
          expect(exported.status).toBe(200);
          const text = await exported.text();
          for (const hidden of [opaque, opaqueCapsule!, 'copilotOpaqueReplay']) expect(text).not.toContain(hidden);
        }
        privateActive = true;
        for (const row of rows) {
          const indexed = row.api === 'openai-completions' && row.lane === 'details';
          const blocks = redacted(indexed ? indexedCopilotArchiveBlocks(row.seed.blocks) : row.seed.blocks);
          const finalBlocks = blocks.filter(block => block.type !== 'tool_call');
          const sessionId = sessions.get(row.model), toolHistory = row.model === toolHistoryModel || row.model === addedModel;
          if (generation === 2) {
            const loaded = await fetch(base + '/api/sessions/' + sessionId, { headers }).then(response => response.json()) as Session;
            expect(loaded.messages.filter(message => message.role === 'assistant').map(message => message.blocks)).toEqual([blocks, finalBlocks]);
          }
          const before = calls.length;
          const response = await post('/api/agent/runs', { cwd, provider: 'github-copilot', model: row.model,
            input: generation === 1 ? 'probe' : 'continue', ...(sessionId ? { sessionId, ...(toolHistory ? { toolPreset: 'chat-only' } : {}) } : {}),
            autoCompaction: false, thinking: toolHistory ? generation === 1 ? 'low' : 'xhigh' : 'off' });
          expect(response.status).toBe(202);
          const { run } = await response.json() as { run: { id: string; sessionId: string } }; sessions.set(row.model, run.sessionId);
          await vi.waitFor(async () => expect(await fetch(base + '/api/agent/runs/' + run.id, { headers }).then(response => response.json())).toMatchObject({ phase: 'completed' }));
          expect(calls).toHaveLength(before + (generation === 1 ? 2 : 1));
          const archived = history(row.cases.find(item => item.name === 'same')!.body, row.api);
          const expected = redacted(indexed ? indexedCopilotArchiveHistory(archived) : archived);
          const assistant = structuredClone(expected.find(item => item.role === 'assistant') ?? {});
          if (row.api === 'anthropic-messages') assistant.content = (assistant.content as Item[]).filter(item => item.type !== 'tool_use');
          else delete assistant.tool_calls;
          const final = row.api === 'openai-responses' ? expected.slice(1, -1).filter(item => item.type !== 'function_call') : [assistant];
          const user = { ...expected[0], content: row.api === 'openai-responses' ? [{ type: 'input_text', text: 'continue' }] : 'continue' };
          const expectedHistory = structuredClone(generation === 1 ? expected : [...expected, ...final, user]);
          if (row.api === 'anthropic-messages') {
            // The reference uses cache:none; the unmodified host adds short cache to its final user block.
            const last = expectedHistory.at(-1)!;
            if (typeof last.content === 'string') last.content = [{ type: 'text', text: last.content }];
            (last.content as Item[]).at(-1)!.cache_control = { type: 'ephemeral' };
          }
          if (toolHistory) {
            const effort = (value: string) => ({ type: 'configuration_update', reasoning: { effort: value } });
            if (generation === 2) expectedHistory.splice(expected.length, 0, effort('low'));
            expectedHistory.splice(1, 0, effort('low'));
            if (generation === 1) {
              const first = (calls[before]!.body.input as ToolDeclaration[])[0]!;
              expect(first).toMatchObject({ type: 'additional_tools', role: 'developer', tools: expect.arrayContaining([expect.objectContaining({ type: 'function', name: 'echo', strict: false })]) });
              declarations.set(row.model, first);
            }
            const declaration = declarations.get(row.model)!;
            if (generation === 2) expectedHistory.push({ role: 'developer', content: `The following tools are no longer available. Do not call them:\n${declaration.tools.map(tool => `- ${tool.name}`).join('\n')}` });
            expectedHistory.push(effort(generation === 1 ? 'low' : 'xhigh'));
            for (const { body } of calls.slice(before)) {
              expect(body).not.toHaveProperty('tools'); expect((body.input as Item[])[0]).toEqual(declaration);
              expect(body.reasoning).toEqual({ effort: 'medium', summary: 'auto' });
            }
          }
          expect(history(calls.at(-1)!.body, row.api)).toEqual(expectedHistory);
          for (const call of calls.slice(before)) expect(call).toMatchObject({ authorization: `Bearer ${token}`, apiKey: null,
            url: endpoint + fixture.rows.find(item => item.model === fixtureModel(row.model))!.expectedPath });
          const sessionFile = path.join(dataDir, 'sessions', run.sessionId + '.jsonl'), journal = await readFile(sessionFile, 'utf8');
          const entries = journal.trim().split('\n').map(line => JSON.parse(line));
          const messages = entries.filter(entry => entry.type === 'message');
          const witness = entries.find(entry => entry.type === 'loadout' && entry.changes.toolReplayWitness)?.changes.toolReplayWitness;
          if (toolHistory) {
            expect(witness).toMatch(/^[a-f0-9]{64}$/u); expect(JSON.stringify(calls)).not.toContain(witness);
            expect(messages.filter(message => message.role === 'assistant').map(message => message.metadata?.providerThinkingLevel))
              .toEqual(generation === 1 ? ['low', 'low'] : ['low', 'low', 'xhigh']);
          }
          expect(messages.filter(message => message.role === 'assistant').map(message => message.blocks).slice(0, 2)).toEqual([blocks, finalBlocks]);
          expect(messages.filter(message => message.role === 'assistant')).toHaveLength(generation === 1 ? 2 : 3);
          if (row.api === 'openai-completions') expect(messages.filter(message => message.role === 'assistant').map(message => message.usage?.reasoningTokens))
            .toEqual(generation === 1 ? [1, 1] : [1, 1, undefined]);
          if (generation === 2) expect(messages.filter(message => message.role === 'assistant').at(-1)).toMatchObject({
            content: 'ok', provider: 'github-copilot', api: row.api, model: row.model,
          });
          expect(messages).toContainEqual(expect.objectContaining({ role: 'assistant', provider: 'github-copilot', api: row.api, model: row.model, blocks }));
          expect(messages).toContainEqual(expect.objectContaining({ role: 'tool', name: 'echo', content: 'result', toolCallId: row.seed.blocks.find(block => block.type === 'tool_call')!.id }));
          expect(journal).not.toContain(token); expect(journal).toContain('opaque-[REDACTED]-copilot'); expect((await stat(sessionFile)).mode & 0o777).toBe(0o600);
          for (const complete of [false, true]) {
            const exported = await fetch(base + '/api/sessions/' + run.sessionId + '/export?format=json' + (complete ? '&includeOpaqueContinuations=true' : ''), { headers });
            expect(exported.status).toBe(200); expect(exported.headers.get('cache-control')).toBe('no-store');
            expect(Boolean(exported.headers.get('x-aiharness-export-warning'))).toBe(!complete);
            const text = await exported.text(); expect(text).not.toContain(token); expect(text.includes('opaque-')).toBe(complete);
            if (toolHistory) expect(text).not.toContain(witness);
            expect(await readFile(sessionFile, 'utf8')).toBe(journal);
          }
        }
        expect(await readFile(marker, 'utf8')).toBe('effect\n'.repeat(rows.length));
      }
      if (generation === 2) {
        // Refresh changes account availability, without buying/enabling a model or deleting the grant.
        disableResponses = true; await expire();
        const changed = await fetch(base + '/api/models', { headers }).then(response => response.json()) as ModelCatalog;
        expect(exchanges).toBe(3);
        expect(changed.providers.find(row => row.provider === 'github-copilot')!.models.filter(row => row.available).map(row => row.id)).toEqual(surviving);
        const refreshed = await credentials.resolve('github-copilot', { env: {}, subscriptionProvider: 'github-copilot', now: 0 });
        expect(refreshed?.credential).toMatchObject({ accessToken: token, refreshToken: 'disposable-github-grant',
          subscription: { provider: 'github-copilot', availableModelIds: surviving } });
        const beforeRemote = calls.length;
        const removed = await post('/api/chat', { provider: 'github-copilot', messages: [{ role: 'user', content: 'probe' }], options: { model: 'gpt-5-mini', stream: false } });
        expect(removed.status).toBe(404); expect(await removed.json()).toEqual({ error: 'Not found' });
        expect(calls).toHaveLength(beforeRemote);
        const removedRun = await post('/api/agent/runs', { cwd, sessionId: sessions.get('gpt-5-mini'), provider: 'github-copilot', model: 'gpt-5-mini',
          input: 'removed by account', autoCompaction: false, maxRetries: 0 });
        expect(removedRun.status).toBe(202); const { run } = await removedRun.json() as { run: { id: string } };
        await vi.waitFor(async () => expect(await fetch(base + '/api/agent/runs/' + run.id, { headers }).then(response => response.json())).toMatchObject({ phase: 'failed' }));
        expect(calls).toHaveLength(beforeRemote);
        expect(await chat('gemini-3.5-flash')).toContain('ok'); expect(calls).toHaveLength(beforeRemote + 1);
        expect(calls.at(-1)).toMatchObject({ url: endpoint + '/chat/completions', authorization: `Bearer ${token}` });
        expect(await readFile(marker, 'utf8')).toBe('effect\n'.repeat(rows.length));
        // A different store writer withdraws access; a cached successful catalogue is not authority.
        await credentials.delete('github-copilot');
        const withdrawn = await fetch(base + '/api/models', { headers }).then(response => response.json()) as ModelCatalog;
        expect(withdrawn.providers.find(row => row.provider === 'github-copilot')!.models.every(row => !row.available)).toBe(true);
        const before = calls.length;
        const denied = await post('/api/chat', { provider: 'github-copilot', messages: [{ role: 'user', content: 'probe' }], options: { model: 'gpt-5-mini', stream: false } });
        expect(denied.status).toBe(404);
        expect(await denied.json()).toEqual({ error: 'Not found' });
        expect(calls).toHaveLength(before);
        for (const row of rows) {
          const response = await post('/api/agent/runs', { cwd, sessionId: sessions.get(row.model), provider: 'github-copilot', model: row.model,
            input: 'withdrawn', autoCompaction: false, maxRetries: 0 });
          expect(response.status).toBe(202); const { run } = await response.json() as { run: { id: string } };
          await vi.waitFor(async () => expect(await fetch(base + '/api/agent/runs/' + run.id, { headers }).then(response => response.json())).toMatchObject({ phase: 'failed' }));
          const journal = await readFile(path.join(dataDir, 'sessions', sessions.get(row.model)! + '.jsonl'), 'utf8');
          expect(journal.trim().split('\n').map(line => JSON.parse(line)).filter(entry => entry.type === 'message' && entry.role === 'assistant')).toHaveLength(3);
        }
        expect(calls).toHaveLength(before); expect(await readFile(marker, 'utf8')).toBe('effect\n'.repeat(rows.length));
        const disconnected = await fetch(base + '/api/provider-registry/auth/github-copilot', { method: 'DELETE', headers });
        expect(disconnected.status).toBe(200);
        const status = await fetch(base + '/api/provider-registry/auth', { headers }).then(response => response.json());
        expect(status).toContainEqual(expect.objectContaining({ type: 'github-copilot', method: 'oauth', configured: false, connected: false }));
      }
      await stop();
    }
    expect(calls).toHaveLength(41);
    expect(oauthRequests).toEqual(['https://github.com/login/device/code', 'https://github.com/login/oauth/access_token',
      'https://api.github.com/copilot_internal/v2/token', 'https://api.individual.githubcopilot.com/models',
      ...Array(2).fill(['https://api.github.com/copilot_internal/v2/token', 'https://api.business.githubcopilot.com/models']).flat()]);
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    for (const secret of [initialToken, token]) expect(await readFile(file, 'utf8')).not.toContain(secret);
  } finally { await stop(); vi.restoreAllMocks(); vi.unstubAllEnvs(); await rm(root, { recursive: true, force: true }); }
}, 30000);

it('warms a completed native Copilot Messages prefix after authenticated HTTP admission without adding a reply', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-copilot-warm-http-'));
  const cwd = path.join(root, 'work'), dataDir = path.join(root, 'data'), provider = 'github-copilot', model = 'claude-fable-5.2';
  const master = 'disposable-cache-http-master', token = 'disposable-cache-http-inference';
  vi.stubEnv('AI_HARNESS_MASTER_KEY', master); vi.stubEnv('AI_HARNESS_AUTH_TOKEN', 'warm-http-user'); vi.stubEnv('AI_HARNESS_ADMIN_TOKEN', 'warm-http-admin');
  const originalFetch = globalThis.fetch;
  const bodies: Array<Record<string, unknown>> = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    if (new URL(String(url)).hostname === '127.0.0.1') return originalFetch(url, init);
    expect(String(url)).toBe('https://api.individual.githubcopilot.com/v1/messages?beta=true');
    expect(new Headers(init?.headers).get('authorization')).toBe(`Bearer ${token}`);
    const body = JSON.parse(String(init?.body)); bodies.push(body);
    const warm = body.max_tokens === 1;
    const usage = warm ? { input_tokens: 0, cache_read_input_tokens: 150_000, output_tokens: 1 } : { input_tokens: 150_000, output_tokens: 2 };
    const events = [{ type: 'message_start', message: { id: 'synthetic-cache-peer', type: 'message', role: 'assistant', model, content: [], usage } },
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: warm ? 'x' : 'ok' } }, { type: 'content_block_stop', index: 0 },
      { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage }, { type: 'message_stop' }];
    return new Response(events.map(event => `data: ${JSON.stringify(event)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });
  });
  try {
    await mkdir(cwd); await mkdir(dataDir);
    const credentials = new ProviderCredentialService({ store: new EncryptedCredentialStore(path.join(dataDir, 'credentials.enc'), master) });
    await credentials.load(); await credentials.setOAuth(provider, { accessToken: token,
      refreshToken: 'disposable-cache-http-grant', expiresAt: Date.now() + 3_600_000, subscription: { provider, availableModelIds: [model] } });
    const server = await start({ port: 0, host: '127.0.0.1', dataDir, allowedRoots: [cwd], defaultCwd: cwd });
    const base = `http://127.0.0.1:${server.port}`, headers = { 'content-type': 'application/json', authorization: 'Bearer warm-http-admin' };
    const post = (route: string, value: unknown) => fetch(base + route, { headers, method: 'POST', body: JSON.stringify(value) });
    expect((await post('/api/workspaces/trust', { cwd, confirm: true })).status).toBe(200);
    const wallNow = Date.now.bind(Date);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    vi.spyOn(Date, 'now').mockImplementation(() => vi.getMockedSystemTime()?.getTime() ?? wallNow());
    let sessionId: string | undefined;
    // Each input respects the HTTP 100,000-character limit; the active prefix spans both turns.
    for (const word of ['first', 'second']) {
      const admitted = await post('/api/agent/runs', { cwd, provider, model, sessionId, input: `${word} cache prefix `.repeat(4_600), thinking: 'low',
        toolPreset: 'chat-only', autoCompaction: false, maxRetries: 0 });
      expect(admitted.status, await admitted.clone().text()).toBe(202);
      const { run } = await admitted.json() as { run: { id: string; sessionId: string } };
      if (sessionId) expect(run.sessionId).toBe(sessionId);
      sessionId = run.sessionId;
      await vi.waitFor(async () => expect(await fetch(`${base}/api/agent/runs/${run.id}`, { headers }).then(result => result.json())).toMatchObject({ phase: 'completed' }));
    }
    expect(bodies).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(270_000);
    const journal = () => readFile(path.join(dataDir, 'sessions', `${sessionId}.jsonl`), 'utf8');
    await vi.waitFor(async () => expect(await journal()).toContain('"customType":"provider.cache_warm"'));
    expect(bodies).toEqual([bodies[0], bodies[1], { ...bodies[1], max_tokens: 1 }]);
    const entries = (await journal()).trim().split('\n').map(line => JSON.parse(line));
    const receipts = entries.filter(row => row.customType === 'provider.cache_warm');
    expect(receipts).toMatchObject([{ data: { provider, model, usage: { cacheReadTokens: 150_000, outputTokens: 1 } } }]);
    expect(receipts[0].data.usage).not.toHaveProperty('costUsd');
    const state = await fetch(`${base}/api/agent/sessions/${sessionId}/state`, { headers }).then(result => result.json());
    expect(state.session.messages.filter((row: { role: string }) => row.role === 'assistant')).toMatchObject([{ content: 'ok' }, { content: 'ok' }]);
    expect(JSON.stringify(state)).not.toContain(token);
  } finally { vi.useRealTimers(); await stop(); vi.restoreAllMocks(); vi.unstubAllEnvs(); await rm(root, { force: true, recursive: true }); }
}, 15_000);

it('keeps Copilot Decisions out of chat and accounts for native guest calls after encrypted reload and refresh', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-copilot-decisions-http-'));
  const cwd = path.join(root, 'work'), dataDir = path.join(root, 'data'), file = path.join(dataDir, 'credentials.enc');
  const master = 'disposable-decisions-key', grant = 'disposable-decisions-grant';
  const firstToken = 'disposable-decisions-token', secondToken = 'tid=disposable;proxy-ep=proxy.business.githubcopilot.com';
  const system = 'microsoft-decision-1', luna = 'gpt-6-luna-decisions', model = 'gpt-5-mini';
  const fixture = JSON.parse(await readFile(new URL('../../../../tests/fixtures/github-copilot-decisions.json', import.meta.url), 'utf8'));
  const reference = JSON.parse(await readFile(new URL('../../../../tests/fixtures/github-copilot-routing-reference.json', import.meta.url), 'utf8'));
  const finalEvents = reference.rows.find((row: { model: string; case: string }) => row.model === model && row.case === 'user').responseEvents;
  const originalFetch = globalThis.fetch;
  let refresh = false;
  const calls: string[] = [];
  vi.stubEnv('AI_HARNESS_MASTER_KEY', master);
  vi.stubEnv('AI_HARNESS_AUTH_TOKEN', 'decisions-user'); vi.stubEnv('AI_HARNESS_ADMIN_TOKEN', 'decisions-admin');
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    const target = new URL(String(url)), headers = new Headers(init?.headers);
    if (target.hostname === '127.0.0.1') return originalFetch(url, init);
    calls.push(target.pathname);
    expect(init?.redirect).toBe('manual');
    if (target.href === 'https://api.github.com/copilot_internal/v2/token') {
      expect(refresh).toBe(true); expect(headers.get('authorization')).toBe(`Bearer ${grant}`);
      return Response.json({ token: secondToken, expires_at: Math.floor(Date.now() / 1000) + 3600 });
    }
    expect(target.hostname).toBe(`api.${refresh ? 'business' : 'individual'}.githubcopilot.com`);
    expect(headers.get('authorization')).toBe(`Bearer ${refresh ? secondToken : firstToken}`);
    if (target.pathname === '/models') return Response.json({ data: [{ id: model, model_picker_enabled: true },
      { id: system, model_picker_enabled: false, capabilities: { type: 'decisions' } },
      { id: luna, model_picker_enabled: true, capabilities: { type: 'decisions' }, policy: { state: 'disabled' } }] });
    if (target.pathname === '/v1/systemone') return Response.json(fixture.systemOne);
    if (target.pathname === '/v1/decisions' && !refresh) return Response.json(fixture.decisions);
    expect(target.pathname).toBe('/responses');
    const body = JSON.parse(String(init?.body));
    const events = body.input.some((item: { type?: string }) => item.type === 'function_call_output') ? finalEvents : fixture.first;
    return new Response(events.map((event: unknown) => `data: ${JSON.stringify(event)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });
  });
  try {
    await mkdir(cwd); await mkdir(dataDir);
    const credentials = new ProviderCredentialService({ store: new EncryptedCredentialStore(file, master) });
    await credentials.load();
    for (refresh of [false, true]) {
      await credentials.setOAuth('github-copilot', { accessToken: firstToken, refreshToken: grant,
        expiresAt: refresh ? 1 : Date.now() + 3600000, subscription: { provider: 'github-copilot', availableModelIds: [model],
          availableClassifierModelIds: [system, luna] } });
      const server = await start({ port: 0, host: '127.0.0.1', dataDir, allowedRoots: [cwd], defaultCwd: cwd });
      const base = `http://127.0.0.1:${server.port}`, headers = { 'content-type': 'application/json', authorization: 'Bearer decisions-admin' };
      const post = (route: string, value: unknown, method = 'POST') => fetch(base + route, { method, headers, body: JSON.stringify(value) });
      expect((await fetch(base + '/api/models')).status).toBe(401);
      const catalogue = await fetch(base + '/api/models', { headers }).then(response => response.json()) as ModelCatalog;
      expect(catalogue.providers.find(row => row.provider === 'github-copilot')?.models.filter(row => row.available).map(row => row.id)).toEqual([model]);
      expect(JSON.stringify(catalogue)).not.toContain(luna);
      expect((await post('/api/workspaces/trust', { cwd, confirm: true })).status).toBe(200);
      expect((await post('/api/tools', { enabledTools: ['codemode'], toolPreset: 'default', powershellEnabled: false, codemodeEnabled: true, codemodeMode: 'only' }, 'PATCH')).status).toBe(200);
      const started = await post('/api/agent/runs', { cwd, provider: 'github-copilot', model, input: 'probe', autoCompaction: false });
      expect(started.status).toBe(202);
      const { run } = await started.json() as { run: { id: string; sessionId: string } };
      await vi.waitFor(async () => expect(await fetch(`${base}/api/agent/runs/${run.id}`, { headers }).then(response => response.json())).toMatchObject({ phase: 'completed' }));
      const { session } = await fetch(`${base}/api/agent/sessions/${run.sessionId}/state`, { headers }).then(response => response.json()) as { session: Session };
      const tool = session.messages.find(row => row.role === 'tool');
      expect(tool?.isError).not.toBe(true);
      expect(tool).toMatchObject({ usage: { inputTokens: refresh ? 5 : 10, outputTokens: refresh ? 2 : 4,
        cacheReadTokens: refresh ? 4 : 8, cacheWriteTokens: refresh ? 1 : 2, totalTokens: refresh ? 12 : 24 },
        metadata: { codemode: { store: { ids: refresh ? [system] : [luna, system], [system]: { value: true } } } } });
      expect(tool?.usage?.costUsd).toBeCloseTo(refresh ? 0.00000021 : 0.00000121, 14);
      expect(session.usage?.totalTokens).toBe(8 + (refresh ? 12 : 24) + (finalEvents.at(-1).response.usage?.total_tokens ?? 0));
      const journal = await readFile(path.join(dataDir, 'sessions', `${run.sessionId}.jsonl`), 'utf8');
      for (const secret of [grant, firstToken, secondToken]) { expect(JSON.stringify(session)).not.toContain(secret); expect(journal).not.toContain(secret); }
      await stop();
    }
    expect(calls).toEqual(['/responses', '/v1/decisions', '/v1/systemone', '/responses',
      '/copilot_internal/v2/token', '/models', '/responses', '/v1/systemone', '/responses']);
  } finally { await stop(); vi.restoreAllMocks(); vi.unstubAllEnvs(); await rm(root, { recursive: true, force: true }); }
}, 30000);

it.each(['logout', 'shutdown', 'request-cancel', 'refresh-exchange-cancel', 'refresh-catalogue-cancel', 'refresh-catalogue-body-cancel', 'inference-body-cancel'] as const)('retires held HTTP credential or detached inference work on %s without a late encrypted publication', async mutation => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-copilot-http-retire-'));
  const cwd = path.join(root, 'work'), dataDir = path.join(root, 'data');
  const master = 'disposable-copilot-retirement-master';
  const refreshStage = mutation === 'refresh-exchange-cancel' ? 'exchange' : mutation === 'refresh-catalogue-cancel' ? 'catalogue'
    : mutation === 'refresh-catalogue-body-cancel' ? 'catalogue-body' : undefined;
  const originalToken = 'disposable-http-refresh-original', rotatedToken = 'tid=disposable-http-refresh-rotated;proxy-ep=proxy.business.githubcopilot.com';
  const reference = JSON.parse(await readFile(new URL('../../../../tests/fixtures/github-copilot-routing-reference.json', import.meta.url), 'utf8')) as {
    rows: Array<{ model: string; case: string; responseEvents: unknown[] }>;
  };
  const inferenceResponse = () => new Response(reference.rows.find(row => row.model === 'gpt-5-mini' && row.case === 'user')!.responseEvents
    .map(event => `data: ${JSON.stringify(event)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });
  const refreshCalls: string[] = [];
  let holdRefresh = false;
  const inferenceBody = mutation === 'inference-body-cancel', inferenceCalls: string[] = [];
  let finishInference: (() => void) | undefined;
  let reached!: () => void, release!: (response: Response) => void;
  const started = new Promise<void>(resolve => { reached = resolve; });
  const held = new Promise<Response>(resolve => { release = resolve; });
  const bodyCancelled = vi.fn(() => new Promise<void>(() => undefined));
  const originalFetch = globalThis.fetch;
  let issuerSignal: AbortSignal | null | undefined;
  vi.stubEnv('AI_HARNESS_MASTER_KEY', master);
  vi.stubEnv('AI_HARNESS_AUTH_TOKEN', 'copilot-user'); vi.stubEnv('AI_HARNESS_ADMIN_TOKEN', 'copilot-admin');
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    const target = String(url);
    if (inferenceBody && /(?:^|\.)(?:github\.com|githubcopilot\.com)$/u.test(new URL(target).hostname)) {
      inferenceCalls.push(target); expect(target).toBe('https://api.individual.githubcopilot.com/responses'); expect(init?.method).toBe('POST');
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer ' + originalToken); expect(new Headers(init?.headers).get('x-api-key')).toBeNull();
      if (holdRefresh) {
        issuerSignal = init?.signal;
        return new Response(new ReadableStream<Uint8Array>({
          start(controller) { controller.enqueue(new TextEncoder().encode('data: ')); finishInference = () => controller.close(); },
          pull() { reached(); return new Promise<void>(() => undefined); }, cancel: bodyCancelled,
        }), { headers: { 'content-type': 'text/event-stream' } });
      }
      return inferenceResponse();
    }
    if (refreshStage && new URL(target).hostname === 'github.com') throw new Error('Unexpected device login during refresh.');
    if (refreshStage && ['api.github.com', 'api.business.githubcopilot.com'].includes(new URL(target).hostname)) {
      refreshCalls.push(target);
      if (target === 'https://api.github.com/copilot_internal/v2/token') {
        expect(init?.method).toBe('GET'); expect(init?.body).toBeUndefined();
        expect(new Headers(init?.headers).get('authorization')).toBe('Bearer disposable-held-grant');
        if (holdRefresh && refreshStage === 'exchange') { issuerSignal = init?.signal; reached(); return held; }
        return Response.json({ token: rotatedToken, expires_at: Math.floor(Date.now() / 1000) + 3600 });
      }
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer ' + rotatedToken);
      expect(new Headers(init?.headers).get('x-api-key')).toBeNull();
      if (target === 'https://api.business.githubcopilot.com/models') {
        if (holdRefresh && refreshStage === 'catalogue') { issuerSignal = init?.signal; reached(); return held; }
        if (holdRefresh && refreshStage === 'catalogue-body') {
          issuerSignal = init?.signal;
          return new Response(new ReadableStream<Uint8Array>({
            start(controller) { controller.enqueue(new TextEncoder().encode('{"data":[')); },
            pull() { reached(); return new Promise<void>(() => undefined); }, cancel: bodyCancelled,
          }), { headers: { 'content-type': 'application/json' } });
        }
        return Response.json({ data: [{ id: 'gpt-5-mini', model_picker_enabled: true }] });
      }
      expect(target).toBe('https://api.business.githubcopilot.com/responses');
      return inferenceResponse();
    }
    if (target === 'https://github.com/login/device/code') {
      if (mutation === 'request-cancel') { issuerSignal = init?.signal; reached(); return held; }
      return Response.json({ device_code: 'private-held-device', user_code: 'HELD-CODE', verification_uri: 'https://github.com/login/device', expires_in: 600, interval: 1 });
    }
    if (target === 'https://github.com/login/oauth/access_token') return Response.json({ access_token: 'disposable-held-grant' });
    if (target === 'https://api.github.com/copilot_internal/v2/token') return Response.json({ token: 'disposable-held-token', expires_at: Math.floor(Date.now() / 1000) + 3600 });
    if (target === 'https://api.individual.githubcopilot.com/models') { reached(); return held; }
    return originalFetch(url, init);
  });
  try {
    await mkdir(cwd); await mkdir(dataDir);
    const credentials = new ProviderCredentialService({ store: new EncryptedCredentialStore(path.join(dataDir, 'credentials.enc'), master) });
    if (refreshStage || inferenceBody) await credentials.setOAuth('github-copilot', { accessToken: originalToken, refreshToken: 'disposable-held-grant',
      expiresAt: Date.now() + 3_600_000, subscription: { provider: 'github-copilot', availableModelIds: ['gpt-5-mini'] } });
    const server = await start({ port: 0, host: '127.0.0.1', dataDir, allowedRoots: [cwd], defaultCwd: cwd });
    const base = `http://127.0.0.1:${server.port}`, headers = { authorization: 'Bearer copilot-admin' };
    const caller = new AbortController();
    const chat = async (signal?: AbortSignal) => {
      const response = await fetch(base + '/api/agent/runs', { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, signal,
        body: JSON.stringify({ cwd, provider: 'github-copilot', model: 'gpt-5-mini', input: 'probe', toolPreset: 'chat-only', autoCompaction: false }) });
      expect(response.status).toBe(202);
      return (await response.json() as { run: { id: string; sessionId: string } }).run;
    };
    const settled = async (run: { id: string; sessionId: string }, phase: string) => {
      await vi.waitFor(async () => expect(await fetch(`${base}/api/agent/runs/${run.id}`, { headers }).then(response => response.json()))
        .toMatchObject({ phase }));
      return fetch(`${base}/api/agent/sessions/${run.sessionId}/state`, { headers }).then(response => response.json());
    };
    const stopRun = async (run: { id: string; sessionId: string }) => {
      const response = await fetch(`${base}/api/agent/runs/${run.id}/stop`, { method: 'POST', headers });
      expect(response.status).toBe(202);
      await settled(run, 'stopped');
    };
    if (refreshStage || inferenceBody) expect((await fetch(base + '/api/workspaces/trust', { method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify({ cwd, confirm: true }) })).status).toBe(200);
    if (inferenceBody) {
      expect((await fetch(base + '/api/models', { headers })).status).toBe(200); expect(inferenceCalls).toEqual([]);
      const file = path.join(dataDir, 'credentials.enc'), committed = await readFile(file); holdRefresh = true;
      const run = await chat(caller.signal);
      await started; caller.abort();
      expect(issuerSignal?.aborted).toBe(false); // An acknowledged run is detached from the completed HTTP request.
      await stopRun(run);
      await vi.waitFor(() => expect(issuerSignal?.aborted).toBe(true)); await vi.waitFor(() => expect(bodyCancelled).toHaveBeenCalledTimes(1));
      expect(await readFile(file)).toEqual(committed); expect(inferenceCalls).toEqual(['https://api.individual.githubcopilot.com/responses']);
      holdRefresh = false;
      const resumed = await chat(), state = await settled(resumed, 'completed'), text = JSON.stringify(state);
      expect(state.session.messages.at(-1)).toMatchObject({ role: 'assistant', content: 'ok' });
      expect(inferenceCalls).toEqual(Array(2).fill('https://api.individual.githubcopilot.com/responses')); expect(bodyCancelled).toHaveBeenCalledTimes(1);
      expect(await readFile(file)).toEqual(committed); expect((await stat(file)).mode & 0o777).toBe(0o600);
      for (const secret of [originalToken, 'disposable-held-grant']) { expect(text).not.toContain(secret); expect(await readFile(file, 'utf8')).not.toContain(secret); }
      return;
    }
    if (refreshStage) {
      expect((await fetch(base + '/api/models', { headers })).status).toBe(200); expect(refreshCalls).toEqual([]);
      const current = await credentials.resolve('github-copilot', { env: {}, subscriptionProvider: 'github-copilot', now: 0 });
      if (current?.credential.type !== 'oauth') throw new Error('Missing fixture credential.');
      await credentials.setOAuth('github-copilot', { ...current.credential, expiresAt: 1 });
      const file = path.join(dataDir, 'credentials.enc'), expired = await readFile(file);
      holdRefresh = true;
      const run = await chat(caller.signal);
      await started; caller.abort();
      expect(issuerSignal?.aborted).toBe(false);
      await stopRun(run);
      await vi.waitFor(() => expect(issuerSignal?.aborted).toBe(true));
      if (refreshStage === 'catalogue-body') await vi.waitFor(() => expect(bodyCancelled).toHaveBeenCalledTimes(1));
      else {
        const late = Response.json(refreshStage === 'exchange' ? { token: rotatedToken, expires_at: Math.floor(Date.now() / 1000) + 3600 }
          : { data: [{ id: 'gpt-5-mini', model_picker_enabled: true }] });
        const cancelled = vi.spyOn(late.body!, 'cancel'); release(late);
        await vi.waitFor(() => expect(cancelled).toHaveBeenCalledTimes(1));
      }
      expect(await readFile(file)).toEqual(expired);
      expect(refreshCalls).toEqual(['https://api.github.com/copilot_internal/v2/token', ...(refreshStage !== 'exchange' ? ['https://api.business.githubcopilot.com/models'] : [])]);
      holdRefresh = false;
      const resumed = await chat(), state = await settled(resumed, 'completed'), text = JSON.stringify(state);
      expect(state.session.messages.at(-1)).toMatchObject({ role: 'assistant', content: 'ok' });
      expect(refreshCalls).toEqual(['https://api.github.com/copilot_internal/v2/token', ...(refreshStage !== 'exchange' ? ['https://api.business.githubcopilot.com/models'] : []),
        'https://api.github.com/copilot_internal/v2/token', 'https://api.business.githubcopilot.com/models', 'https://api.business.githubcopilot.com/responses']);
      const durable = await credentials.resolve('github-copilot', { env: {}, subscriptionProvider: 'github-copilot', now: 0 });
      expect(durable?.credential).toMatchObject({ type: 'oauth', accessToken: rotatedToken, refreshToken: 'disposable-held-grant', subscription: { provider: 'github-copilot', availableModelIds: ['gpt-5-mini'] } });
      expect((await stat(file)).mode & 0o777).toBe(0o600);
      for (const secret of [originalToken, rotatedToken, 'disposable-held-grant']) { expect(text).not.toContain(secret); expect(await readFile(file, 'utf8')).not.toContain(secret); }
      return;
    }
    const pending = fetch(base + '/api/provider-registry/auth/github-copilot/oauth', { method: 'POST', headers, signal: caller.signal });
    let flow: { id: string } | undefined;
    if (mutation === 'request-cancel') {
      await started;
      caller.abort();
      await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
      await vi.waitFor(() => expect(issuerSignal?.aborted).toBe(true));
    } else {
      const login = await pending; expect(login.status).toBe(201);
      flow = await login.json() as { id: string };
      await started;
    }
    if (mutation === 'logout') {
      const logout = await fetch(base + '/api/provider-registry/auth/github-copilot', { method: 'DELETE', headers });
      expect(logout.status).toBe(200);
      expect(await logout.json()).toMatchObject({ connected: false });
      const cancelled = await fetch(base + '/api/provider-registry/auth/oauth/' + flow!.id, { headers }).then(response => response.json()) as { state: string };
      expect(cancelled.state).toBe('cancelled');
    } else if (mutation === 'shutdown') await stop();
    release(Response.json(mutation === 'request-cancel'
      ? { device_code: 'private-held-device', user_code: 'HELD-CODE', verification_uri: 'https://github.com/login/device', expires_in: 600, interval: 1 }
      : { data: [{ id: 'gpt-5-mini', model_picker_enabled: true }] }));
    // Restart through the real composition root, not a cached service descriptor.
    await stop();
    const restarted = await start({ port: 0, host: '127.0.0.1', dataDir, allowedRoots: [cwd], defaultCwd: cwd });
    const statuses = await fetch(`http://127.0.0.1:${restarted.port}/api/provider-registry/auth`, { headers }).then(response => response.json());
    expect(statuses).toContainEqual(expect.objectContaining({ type: 'github-copilot', configured: false, connected: false }));
    const reader = new ProviderCredentialService({ store: new EncryptedCredentialStore(path.join(dataDir, 'credentials.enc'), master) });
    await reader.load();
    expect(await reader.resolve('github-copilot', { env: {}, subscriptionProvider: 'github-copilot' })).toBeUndefined();
  } finally {
    release(Response.json({ data: [] }));
    try { finishInference?.(); } catch { /* Already cancelled streams are closed. */ }
    await stop(); vi.restoreAllMocks(); vi.unstubAllEnvs(); await rm(root, { recursive: true, force: true });
  }
}, 15000);
