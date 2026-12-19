import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const cli = fileURLToPath(new URL('../../dist/index.js', import.meta.url));
it.each([
  { provider: 'qwen-token-plan-individual', model: 'qwen3.8-flash', mode: 'print', effort: 'xhigh' },
  { provider: 'qwen-token-plan-individual', model: 'deepseek-v4-pro-0813', mode: 'rpc', effort: 'low' },
  { provider: 'qwen-token-plan-cn', model: 'kimi-k2.7-code', mode: 'rpc', effort: undefined },
  { provider: 'qwen-token-plan-individual', model: 'qwen4-max', mode: 'json', effort: 'high' },
  { provider: 'xiaomi-token-plan-cn', model: 'mimo-v2.5', mode: 'json', effort: 'high' },
  { provider: 'zai-coding-cn', model: 'glm-5.3', mode: 'rpc', effort: 'high' },
  { provider: 'zai-coding-cn', model: 'glm-5.4', mode: 'rpc', effort: 'low' },
] as const)('$provider uses native $mode without registration and preserves its physical C policy', async ({ provider, model, mode, effort }) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-plan-cli-'));
  const cwd = path.join(root, 'work'), agent = path.join(root, 'agent'), sessions = path.join(root, 'sessions');
  const key = 'synthetic-native-plan-cli-key', prefix = provider.toUpperCase().replace(/-/g, '_');
  const calls: Array<{ url?: string; auth?: string; body: Record<string, any> }> = [];
  const signatures = [0, 1].map(index => ({ type: 'reasoning.text', index, signature: `private-plan-cli-${index}` }));
  let fixtureError: unknown;
  const wire = createServer(async (request, response) => {
    try {
      let text = ''; for await (const chunk of request) { text += chunk; expect(text.length).toBeLessThan(2_000_000); }
      calls.push({ url: request.url, auth: request.headers.authorization, body: JSON.parse(text) });
      response.writeHead(200, { 'content-type': 'text/event-stream' });
      const usage = { prompt_tokens: 10, completion_tokens: 2, prompt_tokens_details: { cached_tokens: 4 } };
      response.end([...(model === 'qwen4-max' && calls.length === 1 ? signatures.map(detail => ({ choices: [{ delta: { reasoning_details: [detail] } }] })) : []),
        { choices: [{ delta: { content: 'native-plan-cli-ok', reasoning_content: 'plan thought' } }] },
        { choices: [{ delta: {}, finish_reason: 'stop' }], ...(model === 'qwen4-max' ? {} : { usage }) },
        ...(model === 'qwen4-max' ? [{ choices: [], usage }] : []),
      ].map(event => `data: ${JSON.stringify(event)}\n\n`).join('') + 'data: [DONE]\n\n');
    } catch (error) { fixtureError = error; response.statusCode = 500; response.end('Invalid token-plan CLI fixture'); }
  });
  await new Promise<void>(resolve => wire.listen(0, '127.0.0.1', resolve));
  try {
    await mkdir(cwd); await mkdir(agent); await writeFile(path.join(agent, 'settings.json'), JSON.stringify({ cacheWarming: 'off' }));
    const run = (resume = false) => new Promise<{ code: number | null; signal: NodeJS.Signals | null; stdout: string; stderr: string }>((resolve, reject) => {
      const child = spawn(process.execPath, [cli, '--approve', '--offline', '--no-extensions', '--session-dir', sessions,
        ...(model === 'qwen4-max' ? ['--session-id', 'indexed-plan'] : []),
        '--model', `${provider}/${model}`, '--thinking', effort === 'low' ? 'low' : 'high', ...(mode === 'print' ? ['--print'] : ['--mode', mode]), ...(mode === 'rpc' ? [] : ['hello'])], {
        cwd, env: { PATH: process.env.PATH, HOME: path.join(root, 'home'), TMPDIR: root, NO_COLOR: '1', AI_HARNESS_AGENT_DIR: agent,
          [`${prefix}_API_KEY`]: resume ? `${key}-new` : key, [`${prefix}_BASE_URL`]: `http://127.0.0.1:${(wire.address() as { port: number }).port}/${resume ? 'replacement' : 'plan%2Fowned'}/v1` }, stdio: ['pipe', 'pipe', 'pipe'],
      });
      let stdout = '', stderr = ''; const timer = setTimeout(() => child.kill('SIGKILL'), 20_000);
      child.stdout.setEncoding('utf8').on('data', text => { stdout += text; }); child.stderr.setEncoding('utf8').on('data', text => { stderr += text; });
      child.once('error', error => { clearTimeout(timer); reject(error); });
      child.once('close', (code, signal) => { clearTimeout(timer); resolve({ code, signal, stdout, stderr }); });
      child.stdin.end(mode === 'rpc' ? [{ type: 'get_state', id: 'plan-state' }, { type: 'prompt', id: 'plan-prompt', message: 'hello' }].map(record => JSON.stringify(record)).join('\n') + '\n' : '');
    });
    const result = await run();
    expect(result, result.stderr).toMatchObject({ code: 0, signal: null });
    expect(result.stdout).toContain('native-plan-cli-ok'); expect(result.stdout + result.stderr).not.toContain(key);
    if (mode !== 'print') {
      const records = result.stdout.trim().split('\n').map(line => JSON.parse(line));
      if (model === 'kimi-k2.7-code') expect(records.find(record => record.id === 'plan-state')?.data.model)
        .toMatchObject({ id: model, contextWindow: 262144, maxTokens: 16384 });
      expect(records.find(record => record.type === 'message_end' && record.message?.role === 'assistant')?.message)
        .toMatchObject({ provider, model, api: 'openai-completions' });
    }
    expect(fixtureError).toBeUndefined(); expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ url: '/plan%2Fowned/v1/chat/completions', auth: `Bearer ${key}`, body: { model, stream: true } });
    if (effort) expect(calls[0].body.reasoning_effort).toBe(effort);
    else expect(calls[0].body).not.toHaveProperty('reasoning_effort');
    if (provider.startsWith('qwen-')) { expect(calls[0].body.enable_thinking).toBe(true); expect(calls[0].body).not.toHaveProperty('thinking'); expect(calls[0].body).not.toHaveProperty('store'); }
    else if (provider.startsWith('xiaomi-')) expect(calls[0].body).toMatchObject({ thinking: { type: 'enabled' }, store: false });
    else expect(calls[0].body).toMatchObject({ thinking: { type: 'enabled', clear_thinking: false }, tool_stream: true });
    if (model === 'glm-5.4') expect(calls[0].body.max_tokens).toBe(131072);
    else expect(calls[0].body).not.toHaveProperty('max_tokens');
    if (model === 'kimi-k2.7-code') expect(calls[0].body.max_completion_tokens).toBe(16384);
    else expect(calls[0].body).not.toHaveProperty('max_completion_tokens');
    const entries = (await Promise.all((await readdir(sessions)).filter(name => name.endsWith('.jsonl')).map(name => readFile(path.join(sessions, name), 'utf8'))))
      .flatMap(text => text.trim().split('\n').map(line => JSON.parse(line)));
    expect(entries).toContainEqual(expect.objectContaining({ role: 'assistant', provider, model, api: 'openai-completions', usage: expect.objectContaining({ inputTokens: 6, cacheReadTokens: 4, outputTokens: 2, totalTokens: 12 }) }));
    expect(JSON.stringify(entries)).not.toContain(key);
    if (model === 'qwen4-max') {
      const resumed = await run(true);
      expect(resumed, resumed.stderr).toMatchObject({ code: 0, signal: null });
      expect(resumed.stdout).toContain('native-plan-cli-ok'); expect(resumed.stdout + resumed.stderr).not.toContain(key);
      expect(calls).toHaveLength(2); expect(fixtureError).toBeUndefined();
      expect(calls[1]).toMatchObject({ url: '/replacement/v1/chat/completions', auth: `Bearer ${key}-new` });
      const assistant = calls[1].body.messages.find((item: { role: string }) => item.role === 'assistant');
      expect(assistant.reasoning_details).toEqual(signatures.map(detail => ({ ...detail, text: '' })));
      expect(assistant).not.toHaveProperty('reasoning_content');
      for (const { signature } of signatures) expect(JSON.stringify(entries)).toContain(signature);
    }
  } finally { wire.closeAllConnections(); await new Promise<void>(resolve => wire.close(() => resolve())); await rm(root, { recursive: true, force: true }); }
}, 30_000);
