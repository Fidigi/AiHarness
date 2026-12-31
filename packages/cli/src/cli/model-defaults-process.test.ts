import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';
import { piDefaultModelDelta } from '../../../../tests/fixtures/pi-default-model-delta.js';

const cli = fileURLToPath(new URL('../../dist/index.js', import.meta.url));
const core = fileURLToPath(new URL('../../../core/dist/index.js', import.meta.url));

it.each(piDefaultModelDelta)('emitted JSON selects the native $dialect default without a model flag', async row => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-model-default-'));
  const cwd = path.join(root, 'work'), agent = path.join(root, 'agent'), sessions = path.join(root, 'sessions');
  const key = 'synthetic-cli-model-default';
  const provider = row.dialect === 'mistral-conversations' ? row.dialect : `fixture-${row.dialect}`;
  const calls: Array<{ url?: string; auth?: string; body: Record<string, unknown> }> = [];
  const upstream = createServer(async (request, response) => {
    try {
      let raw = ''; for await (const chunk of request) { raw += chunk; if (raw.length > 200_000) throw new Error('fixture body limit'); }
      const body = JSON.parse(raw);
      calls.push({ url: request.url, auth: request.headers[row.dialect === 'cloudflare-ai-gateway' ? 'cf-aig-authorization' : 'authorization'] as string, body });
      response.writeHead(200, { 'content-type': 'text/event-stream' });
      response.end(`data: ${JSON.stringify({ model: body.model, choices: [{ index: 0, delta: { content: 'Selected native model' }, finish_reason: 'stop' }], usage: { prompt_tokens: 2, completion_tokens: 1 } })}\n\ndata: [DONE]\n\n`);
    } catch { response.statusCode = 500; response.end('Invalid synthetic fixture'); }
  });
  await new Promise<void>(resolve => upstream.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${(upstream.address() as { port: number }).port}/proxy%2Fowned`;
  try {
    await mkdir(cwd); await mkdir(path.join(agent, 'extensions'), { recursive: true });
    await writeFile(path.join(agent, 'settings.json'), JSON.stringify({ cacheWarming: 'off', retry: { enabled: false } }));
    if (provider !== 'mistral-conversations') await writeFile(path.join(agent, 'extensions', 'candidate.mjs'), `
      import { ${row.adapter} } from ${JSON.stringify(core)};
      export default api => api.registerProvider(${JSON.stringify(provider)}, { defaultConfig:{ baseUrl:${JSON.stringify(baseUrl)},apiKey:process.env.FIXTURE_API_KEY }, create: config => new ${row.adapter}(config) });`);
    const invoking = promisify(execFile)(process.execPath, [cli, '--offline', '--approve', '--no-tools', '--session-dir', sessions, '--thinking', 'high', '--mode', 'json', 'select default'], {
      cwd, timeout: 15_000, maxBuffer: 1_000_000,
      env: { PATH: process.env.PATH, HOME: path.join(root, 'home'), AI_HARNESS_AGENT_DIR: agent, AI_HARNESS_DEFAULT_PROVIDER: provider,
        NO_COLOR: '1', ...(provider === 'mistral-conversations' ? { MISTRAL_BASE_URL: baseUrl, MISTRAL_API_KEY: key } : { FIXTURE_API_KEY: key }) },
    });
    invoking.child.stdin?.end();
    const outcome = await invoking.then(output => ({ output }), error => ({ error }));
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ url: `/proxy%2Fowned${row.path}`, auth: `Bearer ${key}`, body: { model: row.model, stream: true } });
    if ('error' in outcome) throw outcome.error;
    const { stdout, stderr } = outcome.output;
    if ('effort' in row) expect(calls[0]?.body.reasoning_effort).toBe(row.effort);
    else expect(calls[0]?.body).not.toHaveProperty('reasoning_effort');
    if (row.dialect === 'ant-ling') expect(calls[0]?.body).toMatchObject({ thinking: { type: 'enabled' } });
    if (row.dialect === 'groq') expect(calls[0]?.body.messages).toEqual([expect.objectContaining({ role: 'system' }), expect.objectContaining({ role: 'user' })]);
    const records = stdout.trim().split('\n').map(line => JSON.parse(line));
    expect(records).toContainEqual(expect.objectContaining({ type: 'message_end', message: expect.objectContaining({ role: 'assistant', model: row.model, api: row.api }) }));
    const name = (await readdir(sessions)).find(file => file.endsWith('.jsonl'))!;
    const journal = await readFile(path.join(sessions, name), 'utf8');
    expect(journal.trim().split('\n').map(line => JSON.parse(line))).toContainEqual(expect.objectContaining({ type: 'message', role: 'assistant', provider, model: row.model, api: row.api,
      content: 'Selected native model', usage: expect.objectContaining({ totalTokens: 3 }) }));
    expect(stdout + stderr + journal).not.toContain(key);
  } finally { upstream.closeAllConnections(); await new Promise<void>(resolve => upstream.close(() => resolve())); await rm(root, { force: true, recursive: true }); }
}, 22_000);
