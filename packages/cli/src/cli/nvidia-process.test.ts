import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const cli = fileURLToPath(new URL('../../dist/index.js', import.meta.url));
const core = fileURLToPath(new URL('../../../core/dist/index.js', import.meta.url));

describe('emitted CLI Nvidia composition', () => {
  it.each([
    ...(['print', 'json', 'rpc'] as const).flatMap(mode => (['off', 'high'] as const).flatMap(thinking => [false, true].map(native => ({ mode, thinking, native, model: 'deepseek-ai/deepseek-v4.1-flash' })))),
    { mode: 'rpc', thinking: 'high', native: true, model: 'moonshotai/kimi-k3.1-pro' },
  ])('$model/$mode/$thinking/native=$native conserves physical effort, windows and C provenance', async ({ mode, thinking, native, model }) => {
    const provider = native ? 'nvidia' : 'nvidia-native';
    const root = await mkdtemp(path.join(os.tmpdir(), 'aih-nvidia-cli-'));
    const cwd = path.join(root, 'work'), agent = path.join(root, 'agent'), sessions = path.join(root, 'sessions');
    const key = 'disposable-cli-nvidia-key', kimi = model === 'moonshotai/kimi-k3.1-pro', api = 'openai-completions', effective = thinking;
    const calls: Array<{ url?: string; headers: import('node:http').IncomingHttpHeaders; body: Record<string, unknown> }> = [];
    let fixtureError: unknown;
    const wire = createServer(async (request, response) => {
      try {
        let text = ''; for await (const chunk of request) { text += chunk; expect(text.length).toBeLessThan(2_000_000); }
        calls.push({ url: request.url, headers: request.headers, body: JSON.parse(text) });
        response.writeHead(200, { 'content-type': 'text/event-stream' });
        response.end([{ model, choices: [{ index: 0, delta: { reasoning_content: 'Native thought', content: 'native-nvidia-cli-ok' } }] },
          { choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 2, prompt_tokens_details: { cached_tokens: 4 } } },
        ].map(event => `data: ${JSON.stringify(event)}\n\n`).join('') + 'data: [DONE]\n\n');
      } catch (error) { fixtureError = error; response.statusCode = 500; response.end('Invalid Nvidia CLI fixture'); }
    });
    await new Promise<void>(resolve => wire.listen(0, '127.0.0.1', resolve));
    try {
      await mkdir(cwd); await mkdir(path.join(agent, 'extensions'), { recursive: true });
      await writeFile(path.join(agent, 'settings.json'), JSON.stringify({ cacheWarming: 'off' }));
      if (!native) await writeFile(path.join(agent, 'extensions/nvidia.mjs'), `import { NvidiaProvider } from ${JSON.stringify(core)};
        export default api => api.registerProvider('nvidia-native', { defaultConfig: { model:${JSON.stringify(model)},baseUrl:'http://127.0.0.1:${(wire.address() as { port: number }).port}/owned%2Fnvidia/v1' }, create(config) { return new NvidiaProvider(config); } });`);
      const result = await new Promise<{ code: number | null; signal: NodeJS.Signals | null; stdout: string; stderr: string }>((resolve, reject) => {
        const child = spawn(process.execPath, [cli, '--approve', '--offline', '--session-dir', sessions, ...(native ? ['--no-extensions'] : ['--api-key', key]),
          '--model', `${provider}/${model}`, '--thinking', thinking, ...(mode === 'print' ? ['--print'] : ['--mode', mode]), ...(mode === 'rpc' ? [] : ['hello'])], {
          cwd, env: { PATH: process.env.PATH, HOME: path.join(root, 'home'), TMPDIR: root, NO_COLOR: '1', AI_HARNESS_AGENT_DIR: agent,
            ...(native ? { NVIDIA_API_KEY: key, NVIDIA_BASE_URL: `http://127.0.0.1:${(wire.address() as { port: number }).port}/owned%2Fnvidia/v1` } : {}) }, stdio: ['pipe', 'pipe', 'pipe'],
        });
        let stdout = '', stderr = '';
        const timer = setTimeout(() => child.kill('SIGKILL'), 20_000);
        child.stdout.setEncoding('utf8').on('data', text => { stdout += text; }); child.stderr.setEncoding('utf8').on('data', text => { stderr += text; });
        child.once('error', error => { clearTimeout(timer); reject(error); });
        child.once('close', (code, signal) => { clearTimeout(timer); resolve({ code, signal, stdout, stderr }); });
        child.stdin.end(mode === 'rpc' ? [{ type: 'get_available_models', id: 'nvidia-models' }, { type: 'get_state', id: 'nvidia-state' },
          { type: 'get_available_thinking_levels', id: 'nvidia-levels' }, { type: 'prompt', id: 'nvidia-prompt', message: 'hello' }].map(command => JSON.stringify(command)).join('\n') + '\n' : '');
      });
      expect(result, result.stderr).toMatchObject({ code: 0, signal: null });
      expect(result.stdout).toContain('native-nvidia-cli-ok'); expect(result.stdout + result.stderr).not.toContain(key);
      if (mode !== 'print') {
        const records = result.stdout.trim().split('\n').map(line => JSON.parse(line));
        expect(records.find(record => record.type === 'message_end' && record.message?.role === 'assistant')?.message.api).toBe(api);
        if (mode === 'rpc') {
          const profile = kimi ? { id: model, api, name: 'Kimi K3.1 Pro', reasoning: true, input: ['text', 'image'], contextWindow: 1048576, maxTokens: 65536 }
            : { id: model, api, name: 'DeepSeek V4.1 Flash', reasoning: true, input: ['text', 'image'], contextWindow: 1000000, maxTokens: 384000 };
          expect(records.find(record => record.id === 'nvidia-state')?.data.model).toMatchObject(profile);
          expect(records.find(record => record.id === 'nvidia-state')?.data.thinkingLevel).toBe(effective);
          expect(records.find(record => record.id === 'nvidia-levels')?.data.levels).toEqual(kimi ? ['off', 'minimal', 'low', 'medium', 'high'] : ['off', 'high', 'max']);
          const models = records.find(record => record.id === 'nvidia-models')?.data.models;
          expect(models.filter((entry: { provider: string }) => entry.provider === provider)).toHaveLength(20);
          expect(models).toContainEqual(expect.objectContaining({ provider, ...profile }));
          expect(models).toContainEqual(expect.objectContaining({ provider, id: 'moonshotai/kimi-k3', name: 'Kimi K3', contextWindow: 1048576, maxTokens: 131072 }));
        }
      }
      expect(fixtureError).toBeUndefined(); expect(calls).toHaveLength(1);
      expect(calls[0]).toMatchObject({ url: '/owned%2Fnvidia/v1/chat/completions', body: { model, stream: true, max_tokens: kimi ? 65536 : 384000, ...(kimi ? {} : { thinking: { type: thinking === 'off' ? 'disabled' : 'enabled' } }), stream_options: { include_usage: true } } });
      expect(calls[0].body).not.toHaveProperty('max_completion_tokens'); expect(calls[0].body).not.toHaveProperty('store'); expect(calls[0].body).not.toHaveProperty('reasoning_effort'); expect(calls[0].body).not.toHaveProperty('tool_stream');
      for (const tool of calls[0].body.tools as Array<{ function: object }>) expect(tool.function).not.toHaveProperty('strict');
      if (kimi) expect(calls[0].body).not.toHaveProperty('thinking');
      expect(calls[0].body.messages).toEqual(expect.arrayContaining([expect.objectContaining({ role: 'system' })]));
      expect(calls[0]?.headers.authorization).toBe(`Bearer ${key}`); expect(calls[0]?.headers['nvcf-poll-seconds']).toBe('3600');
      expect(calls[0]?.headers['x-billing-invoke-origin']).toBe(native ? 'AiHarness' : undefined);
      for (const name of ['x-api-key', 'api-key', 'anthropic-version']) expect(calls[0]?.headers[name]).toBeUndefined();
      const entries = (await Promise.all((await readdir(sessions)).filter(name => name.endsWith('.jsonl')).map(name => readFile(path.join(sessions, name), 'utf8'))))
        .flatMap(text => text.trim().split('\n').map(line => JSON.parse(line)));
      expect(entries).toContainEqual(expect.objectContaining({ type: 'message', role: 'assistant', provider, model, api,
        usage: expect.objectContaining({ inputTokens: 6, cacheReadTokens: 4, outputTokens: 2, totalTokens: 12 }) })); expect(JSON.stringify(entries)).not.toContain(key);
    } finally { wire.closeAllConnections(); await new Promise<void>(resolve => wire.close(() => resolve())); await rm(root, { recursive: true, force: true }); }
  }, 30_000);
});
