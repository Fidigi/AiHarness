import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { MockProvider, type VirtualModelRequest } from '@ai-harness/core';
import { start, stop } from '../index.js';
import type { AiProxyServer } from './proxy.js';
import { createRuntimeServices, type RuntimeServices } from '../runtime/services.js';

it('rejects retired routes, retains direct embedding/isolated children and resumes an unloaded router with physical accounting', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-router-http-'));
  vi.stubEnv('AI_HARNESS_AUTH_TOKEN', 'router-admin');
  vi.stubEnv('AI_HARNESS_ADMIN_TOKEN', 'router-admin');
  let services!: RuntimeServices, hostProxy!: AiProxyServer;
  const requests: VirtualModelRequest[] = [];
  const calls: string[] = [];
  try {
    const server = await start({ port: 0, host: '127.0.0.1', dataDir: path.join(root, 'data'),
      defaultCwd: root, allowedRoots: [root], enableMockProvider: true, runtimeServicesFactory: async (proxy, options) => {
        hostProxy = proxy;
        services = await createRuntimeServices(proxy, options);
        const physical = new MockProvider({ type: 'physical', model: 'native' });
        physical.streamChat = async (_messages, chunk, complete, _error, request) => {
          calls.push(request!.model!); await chunk('physical reply');
          complete?.({ content: 'physical reply', model: request!.model, usage: { promptTokens: 2, completionTokens: 1, totalTokens: 3 } });
        };
        proxy.setCustomProvider('physical', physical);
        await services.extensionRegistry.load('router', api => api.registerVirtualModel({ provider: 'router', id: 'auto', route(request) {
          requests.push(request); return { provider: 'physical', id: 'native', state: { private: 'PRIVATE_ROUTER_STATE' } };
        } }));
        return services;
      } });
    const base = `http://127.0.0.1:${server.port}`;
    const post = (route: string, body: unknown, token = 'router-admin') => fetch(base + route, { method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const input = { provider: 'router', messages: [{ role: 'user', content: 'direct question' }], options: { model: 'auto', stream: false } };
    expect((await post('/api/chat', input, 'wrong')).status).toBe(401);
    const json = await post('/api/chat', input);
    expect(json.status).toBe(404);
    expect(await json.json()).toEqual({ error: 'Not found' });
    expect(await hostProxy.sendChat('router', [{ id: 'direct', timestamp: new Date(), role: 'user', content: 'question' }], input.options))
      .toMatchObject({ content: 'physical reply', provider: 'physical', model: 'native' });
    const stream = await post('/api/chat/stream', input);
    expect(stream.status).toBe(404);
    expect(await stream.json()).toEqual({ error: 'Not found' });
    const summary = await post('/api/chat/compact', { ...input, messages: Array(4).fill(input.messages[0]) });
    expect(summary.status).toBe(404);
    expect(await summary.json()).toEqual({ error: 'Not found' });
    expect(requests.map(request => request.reason)).toEqual(['direct']);
    expect(requests.every(request => request.state === undefined)).toBe(true);

    await services.trustManager.trust(root);
    const parent = await services.sessionManager.create({ cwd: root, model: 'auto', toolPreset: 'chat-only' });
    const run = await services.agentRuntime.start({ sessionId: parent.id, cwd: root, provider: 'router', model: 'auto', input: 'parent' });
    await services.agentRuntime.wait(run.id);
    expect(services.agentRuntime.getRun(run.id)?.phase).toBe('completed');
    expect(parent.messages.at(-1)).toMatchObject({ provider: 'physical', model: 'native', metadata: { selection: { provider: 'router', id: 'auto' } } });
    const childRun = await services.subagentRuntime.start({ parentSessionId: parent.id, profileId: 'explore', provider: 'router', task: 'child task' });
    expect((await services.subagentRuntime.wait(childRun.id))?.status).toBe('completed');
    const child = services.sessionManager.get(childRun.childSessionId)!;
    expect(child.model).toBe('auto');
    expect(child.messages.at(-1)).toMatchObject({ provider: 'physical', model: 'native', metadata: { selection: { provider: 'router', id: 'auto' } } });
    expect(requests.at(-1)?.state).toBeUndefined();
    expect(requests.at(-1)?.messages.some(message => JSON.stringify(message).includes('PRIVATE_ROUTER_STATE'))).toBe(false);
    const parentStates = (await services.sessionManager.getActiveBranchEntries(parent.id)).filter(entry => entry.type === 'custom');
    await services.extensionRegistry.unload('router');
    const resumed = await post('/api/agent/runs', { sessionId: parent.id, cwd: root, provider: 'router', model: 'auto', input: 'resume' });
    expect(resumed.status).toBe(202);
    const { run: receipt } = await resumed.json();
    await services.agentRuntime.wait(receipt.id);
    expect(services.agentRuntime.getRun(receipt.id)?.phase).toBe('completed');
    expect(requests).toHaveLength(3); expect(calls).toEqual(Array(4).fill('native'));
    expect((await services.sessionManager.getActiveBranchEntries(parent.id)).filter(entry => entry.type === 'custom')).toEqual(parentStates);
    const wire = await fetch(`${base}/api/sessions/${parent.id}`, { headers: { Authorization: 'Bearer router-admin' } }).then(response => response.json());
    expect(wire.messages.at(-1)).toMatchObject({ provider: 'physical', model: 'native', metadata: { selection: { provider: 'router', id: 'auto' } } });
    expect(JSON.stringify(wire)).not.toContain('PRIVATE_ROUTER_STATE');
    expect(hostProxy.getUsage('router')).toBeUndefined();
    expect(hostProxy.getUsage('physical')).toMatchObject({ requests: 4 });

    // Selection is an owned host effect, not registration or a metadata-only provider label.
    await services.extensionRegistry.load('selector',api=>api.registerTool({name:'select_physical',description:'Select configured physical provider',execute:async(_input,context)=>{
      return{content:JSON.stringify(await context.hostControl!.selection!.apply({kind:'model',provider:'physical',model:'native'}))};
    }}));
    const initial=vi.spyOn(services.resolveProvider('mock')!,'streamChat').mockImplementation(async(_messages,_chunk,complete)=>{
      complete?.({content:'',toolCalls:[{id:'select-physical',name:'select_physical',input:{}}]});
    });
    const selected=await post('/api/agent/runs',{cwd:root,provider:'mock',model:'mock-model',input:'Select the configured physical provider',toolPreset:'full',autoCompaction:false,maxRetries:0});
    expect(selected.status).toBe(202);const selectedRun=(await selected.json()).run;
    expect((await services.agentRuntime.wait(selectedRun.id))?.phase).toBe('completed');expect(initial).toHaveBeenCalledOnce();
    const selectedSession=services.sessionManager.get(selectedRun.sessionId)!;
    expect(selectedSession.messages.find(message=>message.name==='select_physical')?.content).toBe(JSON.stringify({status:'accepted'}));
    expect(selectedSession).toMatchObject({model:'native',providerConfig:{type:'physical'}});
    expect(selectedSession.messages.at(-1)).toMatchObject({provider:'physical',model:'native',content:'physical reply',usage:{totalTokens:3}});
    expect(calls).toEqual(Array(5).fill('native'));expect(hostProxy.getUsage('physical')).toMatchObject({requests:5});
    initial.mockRestore();
  } finally { await stop(); vi.restoreAllMocks(); vi.unstubAllEnvs(); await rm(root, { recursive: true, force: true }); }
}, 30_000);
