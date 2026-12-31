import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { MockProvider, readSideChat } from '@ai-harness/core';
import { start, stop } from '../index.js';
import { createRuntimeServices, type RuntimeServices } from '../runtime/services.js';

let root: string, base: string, services: RuntimeServices;
const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer side-chat-admin-fixture' };
const get = (route: string) => fetch(`${base}${route}`, { headers });
const post = (route: string, body: unknown = {}) => fetch(`${base}${route}`, { method: 'POST', headers, body: JSON.stringify(body) });
const remove = (route: string) => fetch(`${base}${route}`, { method: 'DELETE', headers });
const sides = (id: string) => `/api/sessions/${id}/side-chats`;

async function boot(): Promise<void> {
  const result = await start({ port: 0, host: '127.0.0.1', dataDir: path.join(root, '.data'), allowedRoots: [root], defaultCwd: root,
    enableMockProvider: true, runtimeServicesFactory: async (proxy, options) => { services = await createRuntimeServices(proxy, options); return services; } });
  base = `http://127.0.0.1:${result.port}`;
}
beforeAll(async () => {
  vi.stubEnv('AI_HARNESS_ADMIN_TOKEN', 'side-chat-admin-fixture');
  vi.stubEnv('AI_HARNESS_AUTH_TOKEN', 'side-chat-user-fixture');
  root = await mkdtemp(path.join(os.tmpdir(), 'aih-side-http-'));
  await boot();
  expect((await post('/api/workspaces/trust', { cwd: root, confirm: true })).status).toBe(200);
});
afterAll(async () => { await stop(); vi.unstubAllEnvs(); await rm(root, { recursive: true, force: true }); });

it('opens a durable side chat during a parent run and executes only its inherited native shell', async () => {
  const manager = services.sessionManager, parent = await manager.create({ title: 'Main side-chat witness', cwd: root, toolPreset: 'default' });
  await manager.addMessage(parent.id, { role: 'user', content: 'Parent original unique' });
  await manager.addMessage(parent.id, { role: 'assistant', content: 'Parent history', usage: { totalTokens: 88 } });
  let release!: () => void;
  const paused = new Promise<void>(resolve => { release = resolve; });
  const declarations: string[][] = [];
  const stream = vi.spyOn(MockProvider.prototype, 'streamChat').mockImplementation(async (messages, _chunk, done, _error, options) => {
    if (messages.at(-1)?.content === 'Keep parent running') {
      await paused; done?.({ content: 'Parent eventually completes' }); return;
    }
    expect(JSON.stringify(messages)).toContain('This side chat starts here.');
    if (messages.at(-1)?.content === 'Stop side proof') {
      await new Promise<void>(resolve => {
        if (options?.signal?.aborted) resolve(); else options?.signal?.addEventListener('abort', () => resolve(), { once: true });
      });
      return;
    }
    declarations.push(options?.tools?.map(tool => tool.name) ?? []);
    if (messages.at(-1)?.role !== 'tool') {
      done?.({ content: '', toolCalls: [{ id: 'side-write', name: 'bash', input: { command: 'printf side > side-marker.txt' } }] });
    } else done?.({ content: 'Side-only proof finished', usage: { promptTokens: 5, completionTokens: 2, totalTokens: 7 } });
  });
  let parentRun: string | undefined;
  try {
    const started = await post('/api/agent/runs', { sessionId: parent.id, provider: 'mock', input: 'Keep parent running' });
    expect(started.status).toBe(202); parentRun = (await started.json()).run.id;
    await vi.waitFor(() => expect(stream).toHaveBeenCalledOnce());
    const parentPath = services.sessionStore.getSessionFilePath(parent.id)!;
    const before = await readFile(parentPath);
    expect((await fetch(`${base}${sides(parent.id)}`)).status).toBe(401);
    expect((await post(sides(parent.id), { tools: ['edit'] })).status).toBe(400);
    const created = await post(sides(parent.id)); expect(created.status).toBe(201);
    const side = await created.json();
    expect(side.sideChat.parentSessionId).toBe(parent.id);
    expect(side.metadata).toBeUndefined();
    expect(readSideChat(manager.get(side.id)!)).toMatchObject({ tools: expect.arrayContaining(['bash', 'read']) });
    expect((await readFile(parentPath)).equals(before)).toBe(true);
    expect(stream).toHaveBeenCalledOnce();
    expect((await post(sides(side.id))).status).toBe(409);
    expect((await post(`/api/sessions/${side.id}/clone`)).status).toBe(409);
    expect((await post('/api/agent/commands', { sessionId: side.id, command: 'echo not-authorized' })).status).toBe(409);
    expect((await (await get('/api/sessions?messageLimit=0')).json()).map((row: { id: string }) => row.id)).not.toContain(side.id);
    expect(await (await get(sides(parent.id))).json()).toEqual([expect.objectContaining({ id: side.id })]);
    const journal = (id: string, dir?: string, owner = parent.id) => get(`/api/sessions/${id}/messages?${new URLSearchParams({
      expectedSideParentId: owner, ...(dir ? { expectedCwd: dir } : {}),
    })}`);
    const read = await journal(side.id, root);
    expect(read.status).toBe(200); expect(read.headers.get('cache-control')).toBe('no-store');
    expect(await read.json()).toMatchObject({ source: { id: side.id, cwd: root }, messages: expect.arrayContaining([expect.objectContaining({ content: 'Parent history' })]) });
    for (const response of [await journal(side.id, root, 'other-parent'), await journal(parent.id, root)]) {
      expect(response.status).toBe(409); expect(await response.json()).toEqual({ code: 'SESSION_FAMILY_CHANGED', error: 'Not a side conversation of this parent.' });
    }
    expect(await (await journal(side.id, path.join(root, 'other'))).json()).toMatchObject({ code: 'SESSION_CHECKOUT_CHANGED' });
    expect((await journal(side.id)).status).toBe(400);
    const sideStart = await post('/api/agent/runs', { sessionId: side.id, input: 'Side-only proof' });
    expect(sideStart.status).toBe(202); const sideRun = (await sideStart.json()).run.id;
    await services.agentRuntime.wait(sideRun);
    expect(services.agentRuntime.getRun(sideRun)?.phase).toBe('completed');
    expect(services.agentRuntime.getRun(parentRun!)?.phase).toBe('streaming');
    expect(await readFile(path.join(root, 'side-marker.txt'), 'utf8')).toBe('side');
    expect(declarations.length).toBe(2);
    for (const names of declarations) { expect(names).toContain('bash'); expect(names).not.toEqual(expect.arrayContaining(['edit', 'write'])); expect(names.every(name => ['read','grep','find','ls','bash','powershell'].includes(name))).toBe(true); }
    const info = await (await get(`/api/sessions/${side.id}/info`)).json();
    expect(info.usage.totalTokens).toBe(7);
    expect((await readFile(parentPath)).equals(before)).toBe(true);
    const search = async (q: string) => (await (await get(`/api/sessions/search?q=${encodeURIComponent(q)}`)).json()).results;
    expect(await search('Parent original unique')).toEqual([expect.objectContaining({ sessionId: parent.id })]);
    expect(await search('Side-only proof')).toEqual(expect.arrayContaining([expect.objectContaining({ sessionId: side.id, parentSessionId: parent.id })]));
    expect((await remove(`/api/sessions/${parent.id}`)).status).toBe(409);
    const restart = await post('/api/agent/runs', { sessionId: side.id, input: 'Stop side proof' });
    expect(restart.status).toBe(202); const activeSide = (await restart.json()).run.id;
    await vi.waitFor(() => expect(services.agentRuntime.getRun(activeSide)?.phase).toBe('streaming'));
    expect((await remove(`/api/sessions/${side.id}`)).status).toBe(409);
    const stopped = await post(`/api/agent/runs/${activeSide}/stop`);
    expect(stopped.status).toBe(202);
    expect((await stopped.json()).phase).toBe('stopped');
    expect(services.agentRuntime.getRun(parentRun!)?.phase).toBe('streaming');
    expect((await remove(`/api/sessions/${side.id}`)).status).toBe(200);
    expect(await (await get(sides(parent.id))).json()).toEqual([]);
  } finally {
    release(); if (parentRun) await services.agentRuntime.wait(parentRun); stream.mockRestore();
  }
});

it('restarts with the saved read-only ceiling and refuses malformed authority instead of falling back', async () => {
  const manager = services.sessionManager, parent = await manager.create({ cwd: root, toolPreset: 'read-only' });
  await manager.addMessage(parent.id, { role: 'user', content: 'Read-only source' });
  const created = await post(sides(parent.id)); expect(created.status).toBe(201);
  const side = await created.json();
  await manager.update(parent.id, { toolPreset: 'full' });
  await stop(); await boot();
  expect(readSideChat(services.sessionManager.get(side.id)!)).toMatchObject({ tools: expect.arrayContaining(['read']) });
  expect(await (await get(sides(parent.id))).json()).toEqual([expect.objectContaining({ id: side.id })]);
  const stream = vi.spyOn(MockProvider.prototype, 'streamChat').mockImplementation(async (messages, chunk, done, _error, options) => {
    const names = options?.tools?.map(tool => tool.name) ?? [];
    expect(names).toContain('read'); expect(names).not.toContain('bash');
    if (messages.at(-1)?.content === 'Unread failure') {
      await chunk('Partial side reply.');
      throw new Error('Synthetic side failure');
    }
    done?.({ content: 'Read-only answer' });
  });
  try {
    expect((await post('/api/agent/runs', { sessionId: side.id, input: 'Read', toolPreset: 'full' })).status).toBe(409);
    const response = await post('/api/agent/runs', { sessionId: side.id, input: 'Read' });
    expect(response.status).toBe(202);
    const id = (await response.json()).run.id;
    await services.agentRuntime.wait(id);
    expect(services.agentRuntime.getRun(id)?.phase).toBe('completed'); expect(stream).toHaveBeenCalledOnce();
    const activity = async () => (await (await get(`${sides(parent.id)}?activity=true`)).json())[0].activity;
    expect(await activity()).toBe('unread');
    const acknowledgeTail = async () => {
      const { session } = await (await get(`/api/agent/sessions/${side.id}/state`)).json();
      const { readEpoch: epoch, tailMessageId: messageId } = session.messagePage;
      expect((await post('/api/sessions/ui-state/read', { cwd: root, sessionId: side.id, epoch, messageId })).status).toBe(200);
    };
    await acknowledgeTail();
    expect(await activity()).toBeUndefined();
    const failed = await post('/api/agent/runs', { sessionId: side.id, input: 'Unread failure' });
    expect(failed.status).toBe(202);
    const failedId = (await failed.json()).run.id;
    await services.agentRuntime.wait(failedId);
    expect(services.agentRuntime.getRun(failedId)?.phase).toBe('failed');
    expect(await activity()).toBe('attention');
    await acknowledgeTail();
    expect(await activity()).toBeUndefined();
    const owned = services.sessionManager.get(side.id)!;
    owned.metadata!.aiHarnessSideChat = { version: 1 };
    const malformed = await post('/api/agent/runs', { sessionId: side.id, input: 'Must not call provider' });
    expect(malformed.status).toBe(409); expect(await malformed.json()).toMatchObject({ code: 'SIDE_CHAT_UNAVAILABLE' });
    expect(stream).toHaveBeenCalledTimes(2);
    expect((await remove(`/api/sessions/${parent.id}?cascade=true`)).status).toBe(200);
    expect((await get(`/api/sessions/${side.id}`)).status).toBe(404);
  } finally { stream.mockRestore(); }
});
