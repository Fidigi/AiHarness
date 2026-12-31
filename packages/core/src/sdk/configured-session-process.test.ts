import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';

const run = promisify(execFile);
const fixture = fileURLToPath(new URL('./fixtures/configured-session.mjs', import.meta.url));
const entry = new URL('../../dist/index.js', import.meta.url).href;

it('composes the default trusted SDK group from native project and user settings without publishing trust', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-configured-sdk-'));
  const cwd = path.join(root, 'project'), agentDir = path.join(root, 'agent'), config = path.join(cwd, '.ai-harness');
  const observed: { body: string; authorization?: string }[] = [];
  const upstream = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const body = Buffer.concat(chunks).toString();
    observed.push({ body, authorization: request.headers.authorization });
    if (request.method !== 'POST' || request.url !== '/v1/chat/completions') { response.writeHead(404).end(); return; }
    response.writeHead(200, { 'content-type': 'text/event-stream' });
    if (body.includes('held-runtime-replacement')) {
      response.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'partial outgoing' } }] })}\n\n`);
      return;
    }
    response.end(`data: ${JSON.stringify({ choices: [{ delta: { content: JSON.parse(body).model === 'sibling-model' ? 'sibling reply' : 'configured reply' }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`);
  });
  try {
    await Promise.all([mkdir(agentDir), mkdir(path.join(config, 'prompts'), { recursive: true }), mkdir(path.join(config, 'extensions'), { recursive: true }), mkdir(path.join(config, 'themes'), { recursive: true })]);
    await writeFile(path.join(agentDir, 'settings.json'), JSON.stringify({ defaultProvider: 'local', defaultModel: 'global-model', retry: { enabled: false },
      enabledModels: ['local/configured-project-model', 'sdk-alternate/sibling-model'] }));
    await writeFile(path.join(config, 'settings.json'), JSON.stringify({ defaultModel: 'configured-project-model', theme: 'configured-theme',
      images: { blockImages: true, autoResize: false } }));
    await writeFile(path.join(config, 'themes', 'configured-theme.json'), JSON.stringify({ name: 'configured-theme', appearance: 'dark', colors: { accent: '#123456' } }));
    await writeFile(path.join(config, 'prompts', 'project-prompt.md'), 'Configured template $1');
    await writeFile(path.join(cwd, 'AGENTS.md'), 'CONFIGURED_PROJECT_INSTRUCTIONS\n');
    await new Promise<void>(resolve => upstream.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${(upstream.address() as { port: number }).port}/v1`;
    await writeFile(path.join(config, 'extensions', 'configured.mjs'), `import { appendFileSync, existsSync } from 'node:fs';
      import { LocalProvider } from ${JSON.stringify(entry)};
      const log = new URL('../../extension.log', import.meta.url);
      export default api => { appendFileSync(log, 'startup\\n');
        api.registerProvider('sdk-alternate', { defaultConfig: { model: 'sibling-model', baseUrl: ${JSON.stringify(url)}, apiKey: 'other-sdk-disposable-credential' },
          create: config => new LocalProvider({ ...config, type: 'local' }) });
        api.registerCommand('configured-local-command', { description: 'Synthetic configured command',
          handler: args => { appendFileSync(new URL('../../command.log', import.meta.url), args); return 'Handled locally'; } });
        api.before('before:agent', event => ({ input: event.input + ' CONFIGURED_EXTENSION_EFFECT' }));
        api.before('before:session:select', event => { if (event.reason === 'new' && existsSync(new URL('../../veto-new', import.meta.url))) return { cancel: true }; });
        for (const kind of ['activate', 'deactivate']) api.on('session:' + kind, event =>
          appendFileSync(new URL('../../selection.log', import.meta.url), kind + ' ' + event.reason + ' ' + event.sessionId + '\\n'));
        return () => { if (existsSync(log)) appendFileSync(log, 'cleanup\\n'); };
      };`);
    const result = await run(process.execPath, ['--no-maglev', fixture, entry], { cwd, timeout: 20_000, env: {
      PATH: process.env.PATH, HOME: root, USERPROFILE: root, AI_HARNESS_AGENT_DIR: agentDir,
      AI_HARNESS_MASTER_KEY: '4a'.repeat(32), AI_HARNESS_OFFLINE: '1',
      LOCAL_BASE_URL: url,
    } });
    expect(result.stdout).toContain('configured SDK startup witness');
    expect(observed).toHaveLength(3);
    expect(observed[2]?.body).toContain('held-runtime-replacement');
    expect(observed[1]?.authorization).toBe('Bearer other-sdk-disposable-credential');
    expect(JSON.parse(observed[1]!.body).model).toBe('sibling-model');
    expect(observed[1]?.body).toContain('configured reply');
    expect(observed[0]?.authorization).toBe('Bearer configured-sdk-disposable-credential');
    expect(JSON.parse(observed[0]!.body).model).toBe('configured-project-model');
    expect(observed[0]?.body).toContain('CONFIGURED_PROJECT_INSTRUCTIONS');
    expect(observed[0]?.body).toContain('Configured template configured sdk input');
    expect(observed[0]?.body).toContain('CONFIGURED_EXTENSION_EFFECT');
    expect(observed[0]?.body).toContain('Image reading is disabled.');
    expect(observed.every(request => !request.body.includes('data:image/png'))).toBe(true);
  } finally {
    upstream.closeAllConnections(); await new Promise<void>(resolve => upstream.close(() => resolve()));
    await rm(root, { recursive: true, force: true });
  }
}, 25_000);

it('admits native API-key and OAuth providers without startup network and fences refresh publication on workspace retirement', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-configured-auth-'));
  const cwd = path.join(root, 'work'), agent = path.join(root, 'agent');
  const authFixture = fileURLToPath(new URL('./fixtures/configured-provider-auth.mjs', import.meta.url));
  try {
    await Promise.all([mkdir(cwd), mkdir(agent)]);
    const result = await run(process.execPath, ['--no-maglev', authFixture, entry], { cwd, timeout: 20_000,
      env: { HOME: root, PATH: process.env.PATH, AI_HARNESS_AGENT_DIR: agent, AI_HARNESS_MASTER_KEY: '5b'.repeat(32),
        DEEPSEEK_API_KEY: 'sdk-synthetic-deepseek-key', ANTHROPIC_BASE_URL: 'https://sdk-fixture.invalid' } });
    expect(result.stdout).toContain('configured SDK provider auth witness');
  } finally { await rm(root, { recursive: true, force: true }); }
}, 25_000);

it.each(['generic', 'llama-router'] as const)('automatically compacts configured %s history using the selected context window', async kind => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-configured-compaction-'));
  const cwd = path.join(root, 'work'), agent = path.join(root, 'agent');
  const requests: Record<string, unknown>[] = [], paths: string[] = [];
  const upstream = createServer(async (request, response) => {
    paths.push(request.url ?? '');
    if (kind === 'llama-router' && request.url === '/models' && request.method === 'GET') {
      response.end(JSON.stringify({ data: [
        { id: 'default-probe', status: { value: 'loaded' }, meta: { n_ctx: 65536 } },
        { id: 'compact-probe', status: { value: 'unloaded' }, context_length: 32768 },
      ] })); return;
    }
    if (kind === 'llama-router' && request.url === '/props' && request.method === 'GET') {
      response.end('{"models_autoload":true}'); return;
    }
    if (request.url !== '/v1/chat/completions' || request.method !== 'POST') { response.writeHead(404).end(); return; }
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const body = JSON.parse(Buffer.concat(chunks).toString()); requests.push(body);
    if (body.stream === true) {
      response.setHeader('content-type', 'text/event-stream');
      response.end(`data: ${JSON.stringify({ choices: [{ delta: { content: 'ordinary reply' }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`);
    } else {
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify({ choices: [{ message: { content: 'retained summary' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 7, completion_tokens: 3, total_tokens: 10 } }));
    }
  });
  try {
    await Promise.all([mkdir(cwd), mkdir(agent)]);
    await writeFile(path.join(agent, 'settings.json'), JSON.stringify({ defaultProvider: 'local', defaultModel: 'default-probe',
      defaultTools: [], retry: { enabled: false }, compaction: { enabled: true, modelOverrides: {
        'local/compact-probe': { reserveTokens: kind === 'llama-router' ? 32_768 : 128_000, keepRecentTokens: 1 },
      } } }));
    await new Promise<void>(resolve => upstream.listen(0, '127.0.0.1', resolve));
    const script = `import assert from 'node:assert/strict';
      import {createAgentSession} from ${JSON.stringify(entry)};
      const sdk = await createAgentSession();
      try {
        assert.equal(sdk.capabilities.automaticCompaction, true);
        assert.equal((await sdk.promptAndWait('first configured request')).phase, 'completed');
        assert.equal((await sdk.promptAndWait('second configured request', { model: 'compact-probe' })).phase, 'completed');
        const entries = (await sdk.history()).filter(entry=>entry.type==='compaction');
        assert.equal(entries.length, 1);
        assert.equal(entries[0].summary, 'retained summary');
        assert.equal(entries[0].model, 'compact-probe');
        assert.equal(entries[0].usage.totalTokens, 10);
      } finally { await sdk.dispose(); }`;
    await run(process.execPath, ['--no-maglev', '--input-type=module', '--eval', script], { cwd, timeout: 20_000,
      env: { HOME: root, PATH: process.env.PATH, AI_HARNESS_AGENT_DIR: agent, AI_HARNESS_OFFLINE: kind === 'llama-router' ? '0' : '1',
        [kind === 'llama-router' ? 'LLAMA_BASE_URL' : 'LOCAL_BASE_URL']: `http://127.0.0.1:${(upstream.address() as { port: number }).port}/v1` } });
    expect(paths).toEqual([...(kind === 'llama-router' ? ['/models', '/props'] : []), ...Array(3).fill('/v1/chat/completions')]);
    expect(requests.filter(body => body.stream === true).map(body => body.model)).toEqual(['default-probe', 'compact-probe']);
    const summary = requests.filter(body => body.stream !== true);
    expect(summary).toHaveLength(1);
    expect(summary[0]).toMatchObject({ model: 'compact-probe', max_tokens: 4096 });
    expect(summary[0]?.tools ?? []).toEqual([]);
  } finally {
    upstream.closeAllConnections(); await new Promise<void>(resolve => upstream.close(() => resolve()));
    await rm(root, { recursive: true, force: true });
  }
}, 25_000);
