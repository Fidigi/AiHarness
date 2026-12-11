import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { MockProvider, type VirtualModelRequest, type Message, type MessageContentBlock, type PublishedModelMetadata } from '@ai-harness/core';
import { modelImagePng } from '../../../../tests/fixtures/model-image.mjs';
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
    await services.extensionRegistry.load('selector',api=>{api.registerTool({name:'select_physical',description:'Select configured physical provider',execute:async(_input,context)=>{
      return{content:JSON.stringify(await context.hostControl!.selection!.apply({kind:'model',provider:'physical',model:'native'}))};
    }});api.registerCommand('queue_host_image',{description:'Queue native owned rich input',handler:async(kind,context)=>{
      const message={content:'Host queued '+kind+' image',blocks:[image(480)],delivery:'followUp' as const};
      return JSON.stringify(await context.hostControl!.send(kind==='custom'?{...message,kind:'custom',type:'media:http'}:{...message,kind:'user'}));
    }});});
    const profile=(id:string,maxWidth:number):PublishedModelMetadata[]=>[{id,name:id,capabilities:{imageInput:true,reasoning:false,toolCalls:true},inputLimits:{images:{resize:{maxWidth,maxHeight:maxWidth,maxBytes:4718592,jpegQuality:80}}}}];
    const destination=services.resolveProvider('physical')!,outgoing=destination.streamChat.bind(destination),sent:Message[][]=[];
    vi.spyOn(destination,'getPublishedModels').mockReturnValue(profile('native',16));
    vi.spyOn(services.resolveProvider('mock')!,'getPublishedModels').mockReturnValue(profile('mock-model',64));
    vi.spyOn(destination,'streamChat').mockImplementation(async(...args)=>{sent.push(structuredClone(args[0]));await outgoing(...args);});
    const image=(width:number):Extract<MessageContentBlock,{type:'image'}>=>({type:'image',mediaType:'image/png',url:'data:image/png;base64,'+modelImagePng(width,width/2).toString('base64')});
    let entered!:()=>void,release!:()=>void;const ready=new Promise<void>(resolve=>{entered=resolve;}),hold=new Promise<void>(resolve=>{release=resolve;});
    const initial=vi.spyOn(services.resolveProvider('mock')!,'streamChat').mockImplementation(async(_messages,_chunk,complete)=>{
      entered();await hold;complete?.({content:'',toolCalls:[{id:'select-physical',name:'select_physical',input:{}}]});
    });
    const selected=await post('/api/agent/runs',{cwd:root,provider:'mock',model:'mock-model',input:'Select the configured physical provider',blocks:[image(320)],toolPreset:'full',autoCompaction:false,maxRetries:0});
    expect(selected.status).toBe(202);const selectedRun=(await selected.json()).run;
    try{await ready;expect((await post('/api/agent/runs/'+selectedRun.id+'/queue',{kind:'follow-up',content:'Ordinary queued image',blocks:[image(480)]})).status).toBe(202);
      for(const kind of ['user','custom']){const reply=await post('/api/agent/sessions/'+selectedRun.sessionId+'/commands/queue_host_image',{args:kind});expect(reply.status).toBe(200);expect(JSON.parse((await reply.json()).output)).toEqual({status:'accepted'});}
    }finally{release();}
    expect((await services.agentRuntime.wait(selectedRun.id))?.phase).toBe('completed');expect(initial).toHaveBeenCalledOnce();
    const selectedSession=services.sessionManager.get(selectedRun.sessionId)!;
    expect(selectedSession.messages.find(message=>message.name==='select_physical')?.content).toBe(JSON.stringify({status:'accepted'}));
    expect(selectedSession).toMatchObject({model:'native',providerConfig:{type:'physical'}});
    expect(selectedSession.messages.at(-1)).toMatchObject({provider:'physical',model:'native',content:'physical reply',usage:{totalTokens:3}});
    expect(calls).toEqual(Array(8).fill('native'));expect(hostProxy.getUsage('physical')).toMatchObject({requests:8});
    const users=selectedSession.messages.filter(message=>message.role==='user');expect(users).toHaveLength(3);
    const savedWidth=(message:Pick<Message,'blocks'>)=>{const block=message.blocks!.find(block=>block.type==='image')!;return block.type==='image'?Buffer.from(block.url.split(',')[1],'base64').readUInt32BE(16):undefined;};
    expect(savedWidth(users[0])).toBe(64);expect(savedWidth(users[1])).toBe(16);expect(savedWidth(users[2])).toBe(16);expect(sent.at(-1)?.find(message=>message.id===users[0].id)?.blocks).toEqual(users[0].blocks);expect(selectedSession.usage.totalTokens).toBe(12);
    const custom=(await services.sessionManager.getRawEntries(selectedSession.id)).find(entry=>entry.type==='custom_message'&&entry.customType==='media:http');expect(custom?.type).toBe('custom_message');if(custom?.type!=='custom_message')throw Error('Missing custom media');expect(savedWidth(custom)).toBe(16);expect(sent.at(-1)?.some(message=>message.content.includes('[Custom Message: media:http]')&&savedWidth(message)===16)).toBe(true);
    initial.mockRestore();

    // A virtual model can belong to a logical name backed by an existing physical adapter.
    hostProxy.setCustomProvider('aux-alias', services.resolveProvider('mock')!);
    await services.extensionRegistry.load('aux-router', api => api.registerVirtualModel({ provider:'aux-alias', id:'auto', route(request) {
      expect(request.reason).toBe('direct');expect(request.state).toBeUndefined();
      expect(request.model).toEqual({provider:'aux-alias',id:'auto'});
      requests.push(request);return { provider:'physical',id:'native',state:{private:'must not persist from a direct call'} };
    } }));
    const auxiliary=await services.sessionManager.create({cwd:root,autoCompaction:false});
    for(let i=0;i<6;i++)await services.sessionManager.addMessage(auxiliary.id,{role:i%2?'assistant':'user',content:`Auxiliary input ${i}`},{skipAutoCompaction:true});
    services.sessionManager.setCompactionContextWindow(12_345,auxiliary.id);
    const priorEntries=await services.sessionManager.getRawEntries(auxiliary.id);
    const call=vi.mocked(destination.streamChat);
    const compacted=await post(`/api/agent/sessions/${auxiliary.id}/compact`,{provider:'aux-alias',model:'auto'});
    expect(compacted.status).toBe(200);
    expect(await compacted.json()).toMatchObject({summary:'physical reply'});
    expect(requests).toHaveLength(4);expect(calls).toEqual(Array(9).fill('native'));
    expect(call.mock.lastCall?.[4]).toMatchObject({sessionId:auxiliary.id,tools:[],model:'native'});
    const entries=await services.sessionManager.getRawEntries(auxiliary.id);
    expect(entries.slice(0,-1)).toEqual(priorEntries);
    expect(services.sessionManager.getCompactionContextWindow(auxiliary.id)).toBe(12_345);
    expect(entries.at(-1)).toMatchObject({type:'compaction',provider:'physical',model:'native',usage:{totalTokens:3}});
    expect(hostProxy.getUsage('physical')).toMatchObject({requests:9});expect(hostProxy.getUsage('aux-alias')).toBeUndefined();
  } finally { await stop(); vi.restoreAllMocks(); vi.unstubAllEnvs(); await rm(root, { recursive: true, force: true }); }
}, 30_000);
