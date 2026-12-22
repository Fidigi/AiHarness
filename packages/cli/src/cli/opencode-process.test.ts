import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { managedSystemOneAuxiliaryPrompt, managedSystemOnePeer, managedSystemOnePeers } from '../../../../tests/fixtures/managed-system-one-peer.js';

const cli = fileURLToPath(new URL('../../dist/index.js', import.meta.url));
const core = fileURLToPath(new URL('../../../core/dist/index.js', import.meta.url));
const profiles = [
  { id: 'claude-haiku-5-5', api: 'anthropic-messages', name: 'Claude Haiku 5.5', contextWindow: 1000000, maxTokens: 128000, input: ['text', 'image'], cost: { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 } },
  { id: 'gemini-3.1-pro', api: 'google-generative-ai', name: 'Gemini 3.1 Pro Preview', contextWindow: 1048576, maxTokens: 65536, input: ['text', 'image'], cost: { input: 2, output: 12, cacheRead: 0.2, cacheWrite: 0 } },
  { id: 'glm-5.3', api: 'openai-completions', name: 'GLM-5.3', contextWindow: 1000000, maxTokens: 131072, input: ['text'], cost: { input: 0.56, output: 1.76, cacheRead: 0.104, cacheWrite: 0 } },
  { id: 'gpt-6-luna', api: 'openai-responses', name: 'GPT-6 Luna', contextWindow: 1050000, maxTokens: 128000, input: ['text', 'image'], cost: { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 } },
];

it.each([...managedSystemOnePeers.map(row => ({ ...row, auxiliary: false })), { ...managedSystemOnePeers[1], auxiliary: true }])(
'emits native $dialect classifier guest requests without changing the configured chat (auxiliary=$auxiliary)', async ({ dialect, chat, decision, cost, auxiliary }) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-system-one-cli-')), cwd = path.join(root, 'work'), agent = path.join(root, 'agent');
  const sessions = path.join(root, 'sessions'), key = `disposable-${dialect}-cli`, prefix = dialect.toUpperCase().replace(/-/g, '_');
  const wire = await managedSystemOnePeer('opencode'), auxKey = 'disposable-opencode-auxiliary-cli';
  try {
    await mkdir(cwd); await mkdir(agent); await writeFile(path.join(agent, 'settings.json'), JSON.stringify({ cacheWarming: 'off', codemode: {} }));
    const run = promisify(execFile)(process.execPath, [cli, '--approve', '--offline', '--no-extensions', '--no-context-files', '-e', 'builtin:codemode', '--tools', 'codemode',
      '--session-dir', sessions, '--session-id', 'managed-decision', '--model', `${dialect}/${chat}`, '--thinking', 'off', '--mode', 'json', auxiliary ? managedSystemOneAuxiliaryPrompt : 'probe'], {
      cwd, timeout: 15_000, env: { PATH: process.env.PATH, HOME: path.join(root, 'home'), AI_HARNESS_AGENT_DIR: agent,
        [`${prefix}_API_KEY`]: key, [`${prefix}_BASE_URL`]: `${wire.origin}/${dialect}/v1`,
        ...(auxiliary ? { OPENCODE_API_KEY: auxKey, OPENCODE_BASE_URL: `${wire.origin}/opencode/v1` } : {}) },
    });
    run.child.stdin?.end();
    const result = await run;
    expect(result.stdout).toContain('managed-system-one-ok');
    const journal = await readFile(path.join(sessions, 'managed-decision.jsonl'), 'utf8');
    const tool = journal.trim().split('\n').map(line => JSON.parse(line)).find(row => row.type === 'message' && row.role === 'tool');
    expect(tool).toMatchObject({ metadata: { codemode: { store: { answer: { value: true } } } },
      usage: { inputTokens: 5, outputTokens: 2, cacheReadTokens: 4, cacheWriteTokens: 1, totalTokens: 12 } });
    const zen = managedSystemOnePeers[0];
    expect(tool.usage.costUsd).toBeCloseTo(auxiliary ? zen.cost : cost, 14);
    expect(wire.failure).toBeUndefined();
    const attribution = dialect === 'baseten' ? {} : { client: 'AiHarness' };
    expect(wire.calls).toEqual([
      { path: `/${dialect}/v1/chat/completions`, model: chat, key: `Bearer ${key}`, ...attribution },
      { path: `/${auxiliary ? zen.dialect : dialect}/v1/systemone`, model: auxiliary ? zen.decision : decision, key: `Bearer ${auxiliary ? auxKey : key}`,
        ...(dialect !== 'baseten' ? { affinity: 'managed-decision' } : {}) },
      { path: `/${dialect}/v1/chat/completions`, model: chat, key: `Bearer ${key}`, ...attribution },
    ]);
    for (const secret of [key, auxKey]) expect(journal + result.stdout + result.stderr).not.toContain(secret);
  } finally { await wire.close(); await rm(root, { recursive: true, force: true }); }
}, 30_000);

describe('emitted CLI mixed OpenCode Zen composition', () => {
  it.each([
    ...(['print', 'json', 'rpc'] as const).flatMap(mode => (['off', 'high'] as const).flatMap(thinking => profiles.map(profile => ({ mode, thinking, profile, native: false })))),
    ...profiles.map(profile => ({ mode: 'rpc' as const, thinking: 'high' as const, profile, native: true })),
    { mode: 'rpc' as const, thinking: 'max' as const, native: true, profile: { id: 'seaglass-alpha-free', api: 'openai-completions',
      name: 'Seaglass Alpha Free', contextWindow: 1048576, maxTokens: 131072, input: ['text'] } },
    { mode: 'rpc' as const, thinking: 'xhigh' as const, native: true, profile: { ...profiles[1], id: 'gemini-4-neon', name: 'Gemini 4 Neon',
      cost: { input: 3, output: 15, cacheRead: 0.15, cacheWrite: 0 } } },
  ])('$profile.api/$mode/$thinking/native=$native owns native API,physical clamp and durable provenance', async ({ mode, thinking, profile, native }) => {
    const provider = native ? 'opencode' : 'opencode-native';
    const root = await mkdtemp(path.join(os.tmpdir(), 'aih-opencode-cli-')), cwd = path.join(root, 'work'), agent = path.join(root, 'agent'), sessions = path.join(root, 'sessions'), key = 'disposable-cli-opencode-key', { id: model, api } = profile, a = api === 'anthropic-messages', g = api === 'google-generative-ai', r = api === 'openai-responses', selected = !a && !r && thinking === 'off' ? 'low' : thinking;
    const calls: Array<{ url?: string; headers: import('node:http').IncomingHttpHeaders; body: Record<string, any> }> = [];
    let fixtureError: unknown;
    const wire = createServer(async (request, response) => {
      try {
        let text = ''; for await (const chunk of request) { text += chunk; expect(text.length).toBeLessThan(2_000_000); }
        calls.push({ url: request.url, headers: request.headers, body: JSON.parse(text) }); response.writeHead(200, { 'content-type': 'text/event-stream' });
        const values = a ? [{ type: 'message_start', message: { id: 'answer', model, usage: { input_tokens: 5, cache_read_input_tokens: 4, cache_creation_input_tokens: 1 } } }, { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }, { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'native-opencode-cli-ok' } }, { type: 'content_block_stop', index: 0 }, { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 2 } }, { type: 'message_stop' }]
          : g ? [{ candidates: [{ content: { role: 'model', parts: [{ text: 'native-opencode-cli-ok' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 2, thoughtsTokenCount: 3, cachedContentTokenCount: 4, totalTokenCount: 15 } }]
            : r ? [{ type: 'response.output_text.delta', delta: 'native-opencode-cli-ok' }, { type: 'response.completed', response: { id: 'answer', model, usage: { input_tokens: 10, output_tokens: 2, input_tokens_details: { cached_tokens: 4, cache_write_tokens: 1 } } } }]
              : [{ model, choices: [{ delta: { content: 'native-opencode-cli-ok' }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 2, prompt_tokens_details: { cached_tokens: 4, cache_write_tokens: 1 } } }];
        response.end(values.map(value => `data: ${JSON.stringify(value)}\n\n`).join('') + (!a && !g && !r ? 'data: [DONE]\n\n' : ''));
      } catch (error) { fixtureError = error; response.statusCode = 500; response.end('Invalid OpenCode CLI fixture'); }
    });
    await new Promise<void>(resolve => wire.listen(0, '127.0.0.1', resolve));
    try {
      await mkdir(cwd); await mkdir(path.join(agent, 'extensions'), { recursive: true }); await writeFile(path.join(agent, 'settings.json'), JSON.stringify({ cacheWarming: 'off' }));
      if (!native) await writeFile(path.join(agent, 'extensions/opencode.mjs'), `import { OpenCodeProvider } from ${JSON.stringify(core)}; export default api => api.registerProvider('opencode-native', { defaultConfig: { model:${JSON.stringify(model)},baseUrl:'http://127.0.0.1:${(wire.address() as { port: number }).port}/owned%2Fzen' }, create(config) { return new OpenCodeProvider(config); } });`);
      const result = await new Promise<{ code: number | null; signal: NodeJS.Signals | null; stdout: string; stderr: string }>((resolve, reject) => {
        const child = spawn(process.execPath, [cli, '--approve', '--offline', '--session-dir', sessions, ...(native ? ['--no-extensions'] : ['--api-key', key]), '--model', `${provider}/${model}`, '--thinking', thinking, ...(mode === 'print' ? ['--print'] : ['--mode', mode]), ...(mode === 'rpc' ? [] : ['hello'])], { cwd, env: { PATH: process.env.PATH, HOME: path.join(root, 'home'), TMPDIR: root, NO_COLOR: '1', AI_HARNESS_AGENT_DIR: agent, ...(native ? { OPENCODE_API_KEY: key, OPENCODE_BASE_URL: `http://127.0.0.1:${(wire.address() as { port: number }).port}/owned%2Fzen` } : {}) }, stdio: ['pipe', 'pipe', 'pipe'] });
        let stdout = '', stderr = ''; const timer = setTimeout(() => child.kill('SIGKILL'), 20_000);
        child.stdout.setEncoding('utf8').on('data', text => { stdout += text; }); child.stderr.setEncoding('utf8').on('data', text => { stderr += text; }); child.once('error', error => { clearTimeout(timer); reject(error); }); child.once('close', (code, signal) => { clearTimeout(timer); resolve({ code, signal, stdout, stderr }); });
        child.stdin.end(mode === 'rpc' ? [{ type: 'get_available_models', id: 'zen-models' }, { type: 'get_state', id: 'zen-state' }, { type: 'get_available_thinking_levels', id: 'zen-levels' }, { type: 'prompt', id: 'zen-prompt', message: 'hello' }].map(command => JSON.stringify(command)).join('\n') + '\n' : '');
      });
      expect(result, result.stderr).toMatchObject({ code: 0, signal: null }); expect(result.stdout).toContain('native-opencode-cli-ok'); expect(result.stdout + result.stderr).not.toContain(key);
      if (mode !== 'print') { const records = result.stdout.trim().split('\n').map(line => JSON.parse(line)); expect(records.find(record => record.type === 'message_end' && record.message?.role === 'assistant')?.message.api).toBe(api); if (mode === 'rpc') { expect(records.find(record => record.id === 'zen-state')?.data.model).toMatchObject({ ...profile, reasoning: true }); expect(records.find(record => record.id === 'zen-state')?.data.thinkingLevel).toBe(selected); expect(records.find(record => record.id === 'zen-levels')?.data.levels).toEqual(a ? ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] : g ? model === 'gemini-4-neon' ? ['low', 'medium', 'high', 'xhigh'] : ['low', 'medium', 'high'] : r ? ['off', 'low', 'medium', 'high', 'xhigh', 'max'] : model === 'seaglass-alpha-free' ? ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'] : ['low', 'high', 'max']); expect(records.find(record => record.id === 'zen-models')?.data.models.filter((entry: { provider: string }) => entry.provider === provider)).toHaveLength(86); } }
      expect(calls[0]?.headers['x-opencode-client']).toBe(native ? 'AiHarness' : undefined);
      expect(fixtureError).toBeUndefined(); expect(calls).toHaveLength(1); expect(calls[0].url).toBe((model === 'gemini-4-neon' ? '/owned%2Fzen/' : '/owned%2Fzen/v1/') + (a ? 'messages' : g ? 'models/' + encodeURIComponent(model) + ':streamGenerateContent?alt=sse' : r ? 'responses' : 'chat/completions')); if (!g) expect(calls[0].body).toMatchObject({ model, stream: true }); expect(calls[0].headers['x-opencode-session']).toEqual(expect.any(String)); expect(calls[0].headers['session-id']).toBeUndefined();
      if (a) { expect(calls[0].headers['x-api-key']).toBe(key); expect(calls[0].body).toMatchObject({ max_tokens: 128000, thinking: thinking === 'off' ? { type: 'disabled' } : { type: 'adaptive', display: 'summarized' } }); expect(calls[0].body.output_config).toEqual(thinking === 'off' ? undefined : { effort: 'high' }); }
      else if (g) { expect(calls[0].headers['x-goog-api-key']).toBe(key); expect(calls[0].headers.authorization).toBeUndefined(); expect(calls[0].body.generationConfig.thinkingConfig).toEqual({ includeThoughts: true, thinkingLevel: selected.toUpperCase() }); if (model === 'gemini-4-neon') expect(calls[0].body.generationConfig.maxOutputTokens).toBe(65536); else expect(calls[0].body.generationConfig).not.toHaveProperty('maxOutputTokens'); }
      else { expect(calls[0].headers.authorization).toBe(`Bearer ${key}`); if (r) { expect(calls[0].body.reasoning).toEqual(thinking === 'off' ? { effort: 'none' } : { effort: 'high', summary: 'auto' }); expect(calls[0].body.include).toEqual(thinking === 'off' ? undefined : ['reasoning.encrypted_content']); expect(calls[0].headers['x-client-request-id']).toBe(calls[0].headers['x-opencode-session']); } else { expect(calls[0].body.reasoning_effort).toBe(selected); expect(calls[0].body).not.toHaveProperty('thinking'); } expect(calls[0].body).not.toHaveProperty('max_tokens'); }
      const entries = (await Promise.all((await readdir(sessions)).filter(name => name.endsWith('.jsonl')).map(name => readFile(path.join(sessions, name), 'utf8')))).flatMap(text => text.trim().split('\n').map(line => JSON.parse(line)));
      if (model === 'seaglass-alpha-free') expect(entries.find(row => row.role === 'assistant')?.usage).not.toHaveProperty('costUsd');
      if (model === 'glm-5.3') expect(entries.find(row => row.role === 'assistant')?.usage.costUsd).toBeCloseTo(0.000006736, 12);
      expect(entries).toContainEqual(expect.objectContaining({ type: 'message', role: 'assistant', provider, model, api, usage: expect.objectContaining({ inputTokens: g ? 6 : 5, outputTokens: g ? 5 : 2, cacheReadTokens: 4, cacheWriteTokens: g ? 0 : 1, totalTokens: g ? 15 : 12, ...(model === 'gemini-4-neon' ? { costUsd: expect.closeTo(0.0000936, 12) } : {}) }) })); expect(JSON.stringify(entries)).not.toContain(key);
    } finally { wire.closeAllConnections(); await new Promise<void>(resolve => wire.close(() => resolve())); await rm(root, { recursive: true, force: true }); }
  }, 30_000);
});
