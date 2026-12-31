import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const cli = fileURLToPath(new URL('../../dist/index.js', import.meta.url));
const core = fileURLToPath(new URL('../../../core/dist/index.js', import.meta.url));

describe('emitted CLI explicit native OpenAI composition', () => {
  it.each([['print', 'gpt-6-luna'], ['json', 'gpt-6-luna'], ['rpc', 'gpt-6-luna'], ['rpc', 'gpt-6.2-sol-healthcare'], ['rpc', 'chat-latest']] as const)(
    '%s preserves native R provenance for %s with trusted registration', async (mode, model) => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'aih-oa-cli-'));
    const cwd = path.join(root, 'work'), agent = path.join(root, 'agent'), sessions = path.join(root, 'sessions');
    const key = 'disposable-cli-oa-key', api = 'openai-responses';
    const { name, contextWindow, cost, costUsd, thinking } = model === 'chat-latest' ? {
      name: 'Chat Latest', contextWindow: 400_000, cost: { input: 5, output: 30, cacheRead: 0.5, cacheWrite: 0 }, costUsd: 0.000087, thinking: 'low',
    } : model === 'gpt-6.2-sol-healthcare' ? {
      name: 'GPT-6.2 Sol Healthcare', contextWindow: 1_050_000, cost: { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 }, costUsd: 0.0000329, thinking: 'max',
    } : { name: 'GPT-6 Luna', contextWindow: 272_000, cost: { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 }, costUsd: 0.000001665, thinking: 'off' };
    const calls: Array<{ url?: string; headers: import('node:http').IncomingHttpHeaders; body: Record<string, unknown> }> = [];
    let fixtureError: unknown;
    const wire = createServer(async (request, response) => {
      try {
        expect(request.method).toBe('POST');
        let text = ''; for await (const chunk of request) { text += chunk; expect(text.length).toBeLessThan(2_000_000); }
        calls.push({ url: request.url, headers: request.headers, body: JSON.parse(text) });
        response.writeHead(200, { 'content-type': 'text/event-stream' });
        response.end([{ type: 'response.output_text.delta', delta: 'native-oa-cli-ok' },
          { type: 'response.completed', response: { id: 'native-oa-cli-response', model, usage: { input_tokens: 10, output_tokens: 2, total_tokens: 12, input_tokens_details: { cached_tokens: 4, cache_write_tokens: 1 } } } },
        ].map(event => `data: ${JSON.stringify(event)}\n\n`).join(''));
      } catch (error) { fixtureError = error; response.statusCode = 500; response.end('Invalid OpenAI CLI fixture'); }
    });
    // Runtime network selection can attempt WebSocket before falling back to native SSE.
    wire.on('upgrade', (_request, socket) => socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n'));
    await new Promise<void>(resolve => wire.listen(0, '127.0.0.1', resolve));
    try {
      await mkdir(cwd); await mkdir(path.join(agent, 'extensions'), { recursive: true });
      await writeFile(path.join(agent, 'settings.json'), JSON.stringify({ cacheWarming: 'off' }));
      await writeFile(path.join(agent, 'extensions/openai.mjs'), `import { OpenAiMixedProvider } from ${JSON.stringify(core)};
        export default api => api.registerProvider('oa-native', { defaultConfig: { transport:'sse',model:${JSON.stringify(model)},baseUrl:'http://127.0.0.1:${(wire.address() as { port: number }).port}/proxy%2Fowned/v1/decisions' }, create(config) { return new OpenAiMixedProvider(config); } });`);
      const result = await new Promise<{ code: number | null; signal: NodeJS.Signals | null; stdout: string; stderr: string }>((resolve, reject) => {
        const child = spawn(process.execPath, [cli, '--approve', '--offline', '--session-dir', sessions, '--api-key', key,
          '--model', `oa-native/${model}`, '--thinking', thinking, ...(mode === 'print' ? ['--print'] : ['--mode', mode]), ...(mode === 'rpc' ? [] : ['hello'])], {
          cwd, env: { PATH: process.env.PATH, HOME: path.join(root, 'home'), TMPDIR: root, NO_COLOR: '1', AI_HARNESS_AGENT_DIR: agent }, stdio: ['pipe', 'pipe', 'pipe'],
        });
        let stdout = '', stderr = '';
        const timer = setTimeout(() => child.kill('SIGKILL'), 20_000);
        child.stdout.setEncoding('utf8').on('data', text => { stdout += text; }); child.stderr.setEncoding('utf8').on('data', text => { stderr += text; });
        child.once('error', error => { clearTimeout(timer); reject(error); });
        child.once('close', (code, signal) => { clearTimeout(timer); resolve({ code, signal, stdout, stderr }); });
        child.stdin.end(mode === 'rpc' ? [{ type: 'get_available_models', id: 'oa-models' }, { type: 'get_state', id: 'oa-state' },
          { type: 'prompt', id: 'oa-prompt', message: 'hello' }].map(command => JSON.stringify(command)).join('\n') + '\n' : '');
      });
      expect(result, result.stderr).toMatchObject({ code: 0, signal: null }); expect(result.stdout).toContain('native-oa-cli-ok'); expect(result.stdout + result.stderr).not.toContain(key);
      if (mode !== 'print') {
        const records = result.stdout.trim().split('\n').map(line => JSON.parse(line));
        expect(records.find(record => record.type === 'message_end' && record.message?.role === 'assistant')?.message.api).toBe(api);
        if (mode === 'rpc') {
          const profile = { id: model, api, name, reasoning: true, input: ['text', 'image'], contextWindow, maxTokens: 128_000, cost };
          expect(records.find(record => record.id === 'oa-state')?.data.model).toMatchObject(profile);
          const models = records.find(record => record.id === 'oa-models')?.data.models;
          expect(models.filter((entry: { provider: string }) => entry.provider === 'oa-native')).toHaveLength(44);
          expect(models).toContainEqual(expect.objectContaining({ provider: 'oa-native', ...profile }));
        }
      }
      expect(fixtureError).toBeUndefined(); expect(calls).toHaveLength(1);
      expect(calls[0]).toMatchObject({ url: '/proxy%2Fowned/v1/responses', body: { model, stream: true } }); expect(calls[0]?.headers.authorization).toBe(`Bearer ${key}`);
      if (thinking !== 'off') expect(calls[0].body).toMatchObject({ store: false, reasoning: { effort: thinking } });
      for (const name of ['x-api-key', 'api-key', 'anthropic-version', 'cf-aig-authorization']) expect(calls[0]?.headers[name]).toBeUndefined();
      const entries = (await Promise.all((await readdir(sessions)).filter(name => name.endsWith('.jsonl')).map(name => readFile(path.join(sessions, name), 'utf8')))).flatMap(text => text.trim().split('\n').map(line => JSON.parse(line)));
      expect(entries).toContainEqual(expect.objectContaining({ type: 'message', role: 'assistant', provider: 'oa-native', model, api,
        usage: expect.objectContaining({ inputTokens: 5, cacheReadTokens: 4, cacheWriteTokens: 1, outputTokens: 2, totalTokens: 12,
          costUsd: expect.closeTo(costUsd, 12) }) }));
      expect(JSON.stringify(entries)).not.toContain(key);
    } finally { wire.closeAllConnections(); await new Promise<void>(resolve => wire.close(() => resolve())); await rm(root, { recursive: true, force: true }); }
  }, 30_000);
});
