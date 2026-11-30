import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { start, stop } from '../index.js';
import { createRuntimeServices, type RuntimeServices } from '../runtime/services.js';

it('retires the idle isolated generation and resumes only its admitted factories on a new authorized prompt', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-isolated-idle-'));
  const cwd = path.join(root, 'work'), data = path.join(root, 'data');
  const folder = path.join(cwd, '.ai-harness', 'extensions'), file = path.join(folder, 'isolated.mjs');
  const trace = path.join(root, 'extension.log');
  const credentialProbe = path.join(root, 'credential-command-ran');
  const log = async () => (await readFile(trace, 'utf8')).trim().split('\n');
  const module = (name: string) => `import { appendFileSync } from 'node:fs';
    const mark = text => appendFileSync(${JSON.stringify(trace)}, ${JSON.stringify(name)} + ':' + text + '\\n');
    mark('module');
    export default api => {
      let turns = 0;
      mark('factory');
      api.registerCommand('isolate', { description: 'Isolate this fixture', handler: async (_, ctx) =>
        (await ctx.hostControl.session.apply({kind:'reload'})).status });
      api.before('before:input', event => ({input:{...event.input,content:${JSON.stringify(name)} + ':' + (++turns) + ':' + event.input.content}}));
      api.on('session:activate', ({reason}) => mark('activate:' + reason));
      api.on('session:deactivate', ({reason}) => mark('deactivate:' + reason));
      return () => mark('cleanup');
    };`;
  vi.stubEnv('AI_HARNESS_WEB_SESSION_IDLE_TIMEOUT_MS', '1500');
  vi.stubEnv('AI_HARNESS_AUTH_TOKEN', 'session-idle-user');
  vi.stubEnv('AI_HARNESS_ADMIN_TOKEN', 'session-idle-admin');
  vi.stubEnv('OPENAI_API_KEY', undefined);
  vi.stubEnv('AI_HARNESS_OPENAI_API_KEY_COMMAND', `printf marker > ${JSON.stringify(credentialProbe)}; printf disposable-probe-key`);
  const entered = Promise.withResolvers<void>(), held = Promise.withResolvers<void>();
  let services!: RuntimeServices;
  try {
    await mkdir(folder, { recursive: true });
    await writeFile(file, module('admitted'));
    const server = await start({ host: '127.0.0.1', port: 0, dataDir: data, allowedRoots: [root], defaultCwd: cwd, enableMockProvider: true,
      runtimeServicesFactory: async (proxy, options) => (services = await createRuntimeServices(proxy, options)) });
    const base = `http://127.0.0.1:${server.port}`;
    await services.trustManager.trust(cwd);
    expect((await services.reloadResources({ cwd })).committed).toBe(true);
    const headers = { Authorization: 'Bearer session-idle-admin', Origin: base, 'Content-Type': 'application/json' };
    const post = (route: string, data: object, bearer = headers.Authorization) => fetch(`${base}/api/${route}`, {
      method: 'POST', headers: { ...headers, Authorization: bearer }, body: JSON.stringify(data),
    });
    const passive = await services.sessionManager.create({ cwd });
    expect((await post(`agent/sessions/${passive.id}/lease`, {})).status).toBe(200);
    await expect(readFile(credentialProbe)).rejects.toMatchObject({ code: 'ENOENT' });
    const created = await post('sessions', { cwd });
    expect(await readFile(credentialProbe, 'utf8')).toBe('marker');
    expect(created.status).toBe(201);
    const { id } = await created.json();
    const session = services.sessionManager.get(id)!;
    const route = `agent/sessions/${id}`;
    const command = () => post(`${route}/commands/isolate`, { acceptSessionReload: true });
    const isolated = await command();
    expect(isolated.status).toBe(200);
    expect((await isolated.json()).output).toBe('accepted');
    const first = services.agentRuntime.getSessionExtensionRegistry(id);
    expect(first).not.toBe(services.extensionRegistry);
    await writeFile(file, module('changed'));

    const adapter = services.resolveProvider('mock')!;
    const stream = vi.spyOn(adapter, 'streamChat').mockImplementationOnce(async (_messages, _chunk, complete) => {
      entered.resolve(); await held.promise; complete?.({ content: 'held reply' });
    });
    const prompt = (input: string) => post('agent/runs', { sessionId: id, provider: 'mock', input, toolPreset: 'chat-only' }, 'Bearer session-idle-user');
    const started = await prompt('held');
    expect(started.status).toBe(202);
    await entered.promise;
    await new Promise(resolve => setTimeout(resolve, 1700));
    expect(services.agentRuntime.getSessionExtensionRegistry(id)).toBe(first);
    expect(await log()).not.toContain('admitted:cleanup');
    held.resolve();
    expect((await services.agentRuntime.wait((await started.json()).run.id))?.phase).toBe('completed');
    stream.mockRestore();

    for (let i = 0; i < 3; i++) {
      await new Promise(resolve => setTimeout(resolve, 600));
      expect((await post(`${route}/lease`, {})).status).toBe(200);
    }
    expect(services.agentRuntime.getSessionExtensionRegistry(id)).toBe(first);
    await vi.waitFor(() => {
      expect(services.isSessionExtensionDormant?.(session)).toBe(true);
      expect(services.isSessionExtensionReloading?.(id)).toBe(false);
    }, { timeout: 5_000 });
    expect(await log()).toEqual(expect.arrayContaining(['admitted:deactivate:idle', 'admitted:cleanup']));
    const dormant = services.agentRuntime.getSessionExtensionRegistry(id);
    expect(dormant).not.toBe(first);
    expect(dormant.getCommand('isolate')).toBeUndefined();
    await expect(services.agentRuntime.start({ sessionId: id, cwd, provider: 'mock', input: 'no implicit shared fallback' }))
      .rejects.toMatchObject({ code: 'SESSION_EXTENSIONS_INACTIVE' });
    const before = await log();
    expect((await fetch(`${base}/api/${route}/state`, { headers })).status).toBe(200);
    expect((await post(`${route}/lease`, {})).status).toBe(200);
    expect((await command()).status).toBe(409);
    expect(await log()).toEqual(before);

    await services.trustManager.refuse(cwd);
    expect((await prompt('refused')).status).toBe(409);
    expect(await log()).toEqual(before);
    await services.trustManager.trust(cwd);
    const resumed = await prompt('resumed');
    expect(resumed.status).toBe(202);
    expect((await services.agentRuntime.wait((await resumed.json()).run.id))?.phase).toBe('completed');
    expect(services.agentRuntime.getSessionExtensionRegistry(id)).not.toBe(dormant);
    expect(session.messages.filter(message => message.role === 'user').map(message => message.content))
      .toEqual(['admitted:1:held', 'admitted:1:resumed']);
    expect(await log()).toEqual([...before, 'admitted:factory', 'admitted:activate:resume']);
    await vi.waitFor(() => {
      expect(services.isSessionExtensionDormant?.(session)).toBe(true);
      expect(services.isSessionExtensionReloading?.(id)).toBe(false);
    }, { timeout: 5_000 });
    const secondIdle = await log();
    await rename(cwd, `${cwd}-retired`);
    await mkdir(cwd);
    await services.trustManager.trust(cwd);
    const replacedCwd = await prompt('replacement cwd');
    expect(replacedCwd.status).toBe(409);
    expect(await replacedCwd.json()).toMatchObject({ code: 'SESSION_EXTENSIONS_INACTIVE' });
    expect(await log()).toEqual(secondIdle);
  } finally {
    held.resolve();
    await stop();
    vi.unstubAllEnvs();
    await rm(root, { recursive: true, force: true });
  }
}, 20_000);
