import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { request as httpRequest } from 'node:http';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { JsonlSessionStore, MockProvider, SessionManager, type Message, type ChatResponse } from '@ai-harness/core';
import { start, stop } from '../index.js';
import { createRuntimeServices, type RuntimeServices } from '../runtime/services.js';

function latch() { let release!: () => void; return { promise: new Promise<void>(resolve => { release = resolve; }), release: () => release() }; }
async function host(exclusive = false) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-http-compaction-'));
  const cwd = path.join(root, 'workspace');
  await mkdir(cwd);
  let services!: RuntimeServices;
  const server = await start({ port: 0, host: '127.0.0.1', dataDir: path.join(root, 'data'), allowedRoots: [cwd], defaultCwd: cwd,
    enableMockProvider: true, providerRenameExclusiveHost: exclusive,
    runtimeServicesFactory: async (proxy, options) => { services = await createRuntimeServices(proxy, options); return services; } });
  const base = `http://127.0.0.1:${server.port}`;
  expect((await fetch(`${base}/api/sessions`)).status).toBe(200);
  return { root, cwd, base, services };
}
type Host = Awaited<ReturnType<typeof host>>;
async function seedSession(h: Host, cwd = h.cwd) {
  const manager = h.services.sessionManager;
  manager.setCompactionSettings({ enabled: false, keepRecentTokens: 20000 });
  const session = await manager.create({ cwd, autoCompaction: false });
  for (let index = 0; index < 6; index++) await manager.addMessage(session.id,
    { role: index % 2 ? 'assistant' : 'user', content: `Seed ${index}` }, { skipAutoCompaction: true });
  await manager.appendCustomEntry(session.id, 'private', { revision: 1 });
  return session;
}
async function fixture(h: Host) {
  const manager=h.services.sessionManager,store=h.services.sessionStore,session=await seedSession(h);
  const id = session.id, events: string[] = [], terminal = latch();
  const publish = h.services.agentRuntime.publishSessionEvent.bind(h.services.agentRuntime);
  vi.spyOn(h.services.agentRuntime, 'publishSessionEvent').mockImplementation((...args) => {
    const event = publish(...args);
    if (args[0] === id) { events.push(args[1]); if (args[1] === 'compaction.completed' || args[1] === 'compaction.failed') terminal.release(); }
    return event;
  });
  const request = (targetId=id) => fetch(`${h.base}/api/agent/sessions/${targetId}/compact`, { method: 'POST',
    headers: { 'content-type': 'application/json' }, body: JSON.stringify({ provider: 'mock' }) });
  const rawRequest = () => {
    const ended = latch(); let status: number | undefined;
    const body = JSON.stringify({ provider: 'mock' });
    const client = httpRequest(`${h.base}/api/agent/sessions/${id}/compact`, { method: 'POST',
      headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } }, response => {
      status = response.statusCode; response.resume(); response.once('end', ended.release);
    });
    client.on('error', ended.release); client.end(body);
    return { client, ended: ended.promise, status: () => status };
  };
  return { manager, store, session, id, events, terminal, request, rawRequest,
    bytes: () => readFile(store.getSessionFilePath(id)!) };
}
const answer = (): ChatResponse => ({ content: 'HTTP_LIFETIME_SUMMARY', model: 'mock-model', usage: { promptTokens: 2, completionTokens: 1, totalTokens: 3 } });

for (const exclusive of [false, true]) describe(`real HTTP compaction, exclusive=${exclusive}`, () => {
  let h: Host, failed = false;
  beforeAll(async () => { h = await host(exclusive); });
  afterEach(context => { if (context.task.result?.state === 'fail') failed = true; vi.restoreAllMocks(); });
  afterAll(async () => {
    await stop();
    if (h && !failed) await rm(h.root, { recursive: true, force: true });
    else if (h) console.error('Retained HTTP compaction root:', h.root);
  });

  it.each(['normal-body', 'same-store', 'title'] as const)('conserves explicit publication across %s with automatic disabled', async action => {
    const f = await fixture(h), entered = latch(), finish = latch(); let signal: AbortSignal | undefined;
    const chat = vi.spyOn(MockProvider.prototype, 'chat').mockImplementation(async (_messages, options) => {
      signal = options?.signal; entered.release(); await finish.promise; return answer();
    });
    const usage = vi.spyOn(h.services, 'recordUsage'); const pending = f.request();
    try {
      await entered.promise; expect(signal).toBeInstanceOf(AbortSignal); expect(signal?.aborted).toBe(false);
      if (action === 'same-store') f.manager.setStore(f.store);
      if (action === 'title') await f.manager.update(f.id, { title: 'Current completion title' });
      finish.release(); const response = await pending;
      expect(response.status).toBe(200); expect(chat).toHaveBeenCalledOnce(); expect(usage).toHaveBeenCalledOnce();
      expect(f.session.messages).toHaveLength(2); expect(f.session.metadata?.compactionSummary).toBe('HTTP_LIFETIME_SUMMARY');
      expect(f.events.filter(type => type.startsWith('compaction.'))).toEqual(['compaction.started', 'compaction.completed']);
      if (action === 'title') expect(f.session.title).toBe('Current completion title');
    } finally { finish.release(); await pending; }
  });

  it('keeps the source busy until physical compaction settles',async()=>{
    const f=await fixture(h), entered=latch(), finish=latch(),runtime=h.services.agentRuntime;
    await h.services.trustManager.trust(h.cwd);
    const chat=vi.spyOn(MockProvider.prototype,'chat').mockImplementation(async()=>{entered.release();await finish.promise;return answer();});
    const pending=f.request();
    try{
      await entered.promise;
      await expect(runtime.start({sessionId:f.id,cwd:h.cwd,provider:'mock',input:'must not overtake compaction'})).rejects.toThrow('déjà actif');
      const duplicate=await f.request();expect(duplicate.status).toBe(409);expect(await duplicate.json()).toMatchObject({code:'SESSION_BUSY'});expect(chat).toHaveBeenCalledOnce();
      if(!exclusive)expect(await runtime.createHostControl(f.id)?.activity?.read()).toMatchObject({status:'accepted',state:{idle:false}});
      const settlement=runtime.capturePendingAgentWork(f.id);expect(settlement).toBeInstanceOf(Promise);
      finish.release();expect((await pending).status).toBe(200);await settlement;
      expect(runtime.capturePendingAgentWork(f.id)).toBeUndefined();expect(f.events.filter(type=>type.startsWith('compaction.'))).toEqual(['compaction.started','compaction.completed']);
    }finally{finish.release();await pending;await h.services.trustManager.untrust(h.cwd);}
  });

  if(!exclusive)it('uses a project compaction hook only for sessions at its own root',async()=>{
    const peer=path.join(h.cwd,'peer');await mkdir(peer);
    await h.services.trustManager.trust(h.cwd);await h.services.trustManager.trust(peer);
    const local=await fixture(h),foreign=await seedSession(h,peer),registry=h.services.extensionRegistry;
    const chat=vi.spyOn(MockProvider.prototype,'chat').mockImplementation(async()=>answer());
    const hook=vi.fn(()=>({summary:'PROJECT_COMPACTION'}));
    await registry.load('compaction-project',api=>{api.before('before:session:compaction',hook);},
      {cwd:h.cwd,project:true,isTrusted:()=>h.services.trustManager.isTrusted(h.cwd)});
    try{
      const first=await local.request(),second=await local.request(foreign.id);
      expect(first.status,await first.clone().text()).toBe(200);expect(second.status,await second.clone().text()).toBe(200);
      expect(await first.json()).toMatchObject({summary:'PROJECT_COMPACTION'});
      expect(await second.json()).toMatchObject({summary:'HTTP_LIFETIME_SUMMARY'});
      expect(hook).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({sessionId:local.id}));
      expect(chat).toHaveBeenCalledTimes(2);
      expect((await local.store.loadSession(local.id))?.metadata?.compactionSummary).toBe('PROJECT_COMPACTION');
      expect((await local.store.loadSession(foreign.id))?.metadata?.compactionSummary).toBe('HTTP_LIFETIME_SUMMARY');
    }finally{await registry.unload('compaction-project');await h.services.trustManager.untrust(peer);await h.services.trustManager.untrust(h.cwd);}
  });

  if(!exclusive)it('commits a prepared extension summary without a provider call or billed usage',async()=>{
    const f=await fixture(h),registry=h.services.extensionRegistry;
    const chat=vi.spyOn(MockProvider.prototype,'chat'),billed=vi.spyOn(h.services,'recordUsage');
    let veto=true;
    await registry.load('supply-summary',api=>{
      api.before('before:session:compaction:prepare',()=>({summary:'Earlier summary'}));
      api.before('before:session:compaction:prepare',()=>({summary:'Final supplied summary'}));
      api.before('before:session:compaction:prepare',()=>{if(veto)return {cancel:true};});
    });
    try {
      const before=await f.bytes();
      expect((await f.request()).status).toBe(409);expect(await f.bytes()).toEqual(before);
      veto=false;
      const reply=await f.request();expect(reply.status).toBe(200);
      expect(await reply.json()).toMatchObject({summary:'Final supplied summary'});
      const entries=await f.store.getRawEntries(f.id);
      const entry=entries.find(row=>row.type==='compaction');
      expect(entry).toMatchObject({summary:'Final supplied summary'});
      expect(entry?.provider).toBeUndefined();expect(entry?.model).toBeUndefined();expect(entry?.usage).toBeUndefined();
      expect(chat).not.toHaveBeenCalled();expect(billed).not.toHaveBeenCalled();
      expect(f.events).toEqual(['compaction.started','compaction.completed']);
    } finally {await registry.unload('supply-summary');}
  });

  if(!exclusive)it('admits only opted-in command compaction and retains busy/accounting after command withdrawal',async()=>{
    const f=await fixture(h), runtime=h.services.agentRuntime, registry=h.services.extensionRegistry;
    await h.services.trustManager.trust(h.cwd);
    let veto=true;
    const preparation=vi.fn();
    await registry.load('owned-compact',api=>{
      api.before('before:session:compaction:prepare',event=>{preparation(event);if(veto)return false;});
      api.registerCommand('owned-compact',{description:'Compact this conversation',handler:async(_args,ctx)=>
        (await ctx.hostControl?.session?.apply({kind:'compact',instructions:'Preserve the committed facts'}))?.status??'absent'});
    });
    const entered=latch(),finish=latch(); let hold=true;
    const chat=vi.spyOn(MockProvider.prototype,'chat').mockImplementation(async(_messages,options)=>{
      expect(options?.tools).toEqual([]);expect(options?.systemPrompt).toContain('Preserve the committed facts');
      if(hold){entered.release();await finish.promise;}return answer();
    });
    const billed=vi.spyOn(h.services,'recordUsage');
    const compact=(acceptCommandCompaction:boolean)=>fetch(`${h.base}/api/agent/sessions/${f.id}/commands/owned-compact`,{method:'POST',
      headers:{'content-type':'application/json'},body:JSON.stringify({acceptIdleWait:true,acceptCommandCompaction})});
    let pending:Promise<Response>|undefined;
    try{
      expect(await (await compact(false)).json()).toEqual({output:'refused'});expect(preparation).not.toHaveBeenCalled();
      const original=await f.bytes();
      expect(await (await compact(true)).json()).toEqual({output:'failed'});
      expect((await f.request()).status).toBe(409);
      expect(preparation).toHaveBeenCalledTimes(2);
      for(const [event] of preparation.mock.calls){
        expect(Object.isFrozen(event)).toBe(true);
        expect(event).toEqual({sessionId:f.id,firstKeptEntryId:expect.any(String),reason:'manual',signal:expect.any(AbortSignal)});
      }
      expect(chat).not.toHaveBeenCalled();expect(billed).not.toHaveBeenCalled();expect(await f.bytes()).toEqual(original);
      expect(f.events.filter(type=>type.startsWith('compaction.'))).toEqual([]);
      veto=false;hold=false;expect(await (await compact(true)).json()).toEqual({output:'accepted'});
      expect(f.session.metadata?.compactionSummary).toBe('HTTP_LIFETIME_SUMMARY');
      expect((await f.store.loadSession(f.id))?.metadata?.compactionSummary).toBe('HTTP_LIFETIME_SUMMARY');
      for(let i=0;i<4;i++)await f.manager.addMessage(f.id,{role:i%2?'assistant':'user',content:`More ${i}`},{skipAutoCompaction:true});
      const before=await f.bytes();hold=true;pending=compact(true);
      await Promise.race([entered.promise,pending.then(res=>{throw Error(`Command completed before dispatch: HTTP ${res.status}`);})]);
      const settlement=runtime.capturePendingAgentWork(f.id);expect(settlement).toBeInstanceOf(Promise);
      await registry.unload('owned-compact');
      expect(await (await pending).json()).toEqual({output:'cancelled'});
      const stillPending=runtime.capturePendingAgentWork(f.id);expect(stillPending).toBeInstanceOf(Promise);
      expect((await f.request()).status).toBe(409);expect(runtime.getSessionRun(f.id)).toBeUndefined();
      finish.release();await Promise.all([settlement,stillPending]);
      expect(await f.bytes()).toEqual(before);expect(chat).toHaveBeenCalledTimes(2);expect(billed).toHaveBeenCalledTimes(2);
      expect(f.events.filter(type=>type.startsWith('compaction.'))).toEqual(['compaction.started','compaction.completed','compaction.started','compaction.failed']);
    }finally{finish.release();await pending;await registry.unload('owned-compact');await h.services.trustManager.untrust(h.cwd);}
  });

  it.each(['store-aba', 'journal', 'manager-binding'] as const)('withdraws an unpublished %s source without redirected persistence', async action => {
    const f = await fixture(h), entered = latch(), finish = latch(), replacement = new SessionManager();
    const disk = new JsonlSessionStore(path.join(h.root, `replacement-${f.id}`));
    vi.spyOn(MockProvider.prototype, 'chat').mockImplementation(async () => { entered.release(); await finish.promise; return answer(); });
    const observe=vi.fn();f.manager.on('compaction:error',observe);
    const pending = f.request();
    try {
      await entered.promise;
      if (action === 'store-aba') { f.manager.setStore(disk); f.manager.setStore(f.store); }
      if (action === 'journal') await f.manager.appendCustomEntry(f.id, 'private', { revision: 2 });
      if (action === 'manager-binding') h.services.sessionManager = replacement;
      const before = await f.manager.getRawEntries(f.id), bytes = await f.bytes(), leaf = f.session.activeLeafId;
      finish.release(); expect((await pending).status).toBe(409);
      expect(await f.manager.getRawEntries(f.id)).toEqual(before); expect(await f.bytes()).toEqual(bytes); expect(f.session.activeLeafId).toBe(leaf);
      expect(await disk.listSessionIds()).toEqual([]); expect(replacement.list()).toEqual([]);
      expect(observe).not.toHaveBeenCalled();
      expect(f.events.filter(type => type.startsWith('compaction.'))).toEqual(['compaction.started', 'compaction.failed']);
    } finally { finish.release(); await pending; h.services.sessionManager = f.manager;f.manager.off('compaction:error',observe); }
  });

  it('withdraws disconnect before publication but holds the real operation lease until a non-cooperative provider settles', async () => {
    const f = await fixture(h), entered = latch(), finish = latch(), aborted = latch(); let signal: AbortSignal | undefined;
    const before = await f.manager.getRawEntries(f.id), bytes = await f.bytes();
    vi.spyOn(MockProvider.prototype, 'chat').mockImplementation(async (_messages, options) => {
      signal = options?.signal; signal?.addEventListener('abort', aborted.release, { once: true }); entered.release(); await finish.promise; return answer();
    });
    const settled = latch(), operation = h.services.providerAdministration.withOperation.bind(h.services.providerAdministration);
    vi.spyOn(h.services.providerAdministration, 'withOperation').mockImplementation(async <T>(run: () => Promise<T>): Promise<T> => {
      try { return await operation(run); } finally { settled.release(); }
    });
    const observe=vi.fn();f.manager.on('compaction:error',observe);
    const usage = vi.spyOn(h.services, 'recordUsage'), request = f.rawRequest();
    try {
      await entered.promise; request.client.destroy(); await aborted.promise; expect(signal?.aborted).toBe(true);
      expect(h.services.agentRuntime.capturePendingAgentWork(f.id)).toBeInstanceOf(Promise);
      expect(f.events.filter(type => type.startsWith('compaction.'))).toEqual(['compaction.started']);
      expect(usage).not.toHaveBeenCalled();
      if (exclusive) await expect(h.services.providerAdministration.rename('unused-provider', async () => undefined))
        .rejects.toMatchObject({ code: 'PROVIDER_ADMINISTRATION_BUSY' });
      finish.release(); await f.terminal.promise; await request.ended; await settled.promise;
      expect(await f.manager.getRawEntries(f.id)).toEqual(before); expect(await f.bytes()).toEqual(bytes);
      expect(usage).toHaveBeenCalledOnce();
      expect(observe).toHaveBeenCalledExactlyOnceWith({sessionId:f.id,automatic:false,cancelled:true,error:'Compaction cancelled'});
      expect(f.events.filter(type => type.startsWith('compaction.'))).toEqual(['compaction.started', 'compaction.failed']);
      if (exclusive) {
        const rename = vi.fn(async () => 'must stay unavailable');
        await expect(h.services.providerAdministration.rename('unused-provider', rename))
          .rejects.toMatchObject({ code: 'PROVIDER_REFERENCE_STORE_UNAVAILABLE' });
        expect(rename).not.toHaveBeenCalled();
      }
    } finally { finish.release(); request.client.destroy();f.manager.off('compaction:error',observe); }
  });

  it.each(['normal', 'disconnect', 'store-retirement'] as const)('finishes an admitted native save across %s', async action => {
    const f = await fixture(h), entered = latch(), finish = latch(), disk = new JsonlSessionStore(path.join(h.root, `retired-${f.id}`));
    vi.spyOn(MockProvider.prototype, 'chat').mockResolvedValue(answer());
    const save = f.store.saveSession.bind(f.store);
    const writes = vi.spyOn(f.store, 'saveSession').mockImplementation(async (session, ...args) => {
      if (session.id === f.id) { entered.release(); await finish.promise; } return save(session, ...args);
    });
    const request = f.rawRequest();
    try {
      await entered.promise;
      if (action === 'disconnect') request.client.destroy();
      if (action === 'store-retirement') f.manager.setStore(disk);
      finish.release(); await f.terminal.promise; await request.ended;
      expect(writes).toHaveBeenCalledOnce(); expect((await f.store.loadSession(f.id))?.metadata?.compactionSummary).toBe('HTTP_LIFETIME_SUMMARY');
      expect(await disk.listSessionIds()).toEqual([]);
      expect(f.events.filter(type => type.startsWith('compaction.'))).toEqual(['compaction.started', 'compaction.completed']);
      if (action !== 'disconnect') expect(request.status()).toBe(200);
    } finally { finish.release(); request.client.destroy(); f.manager.setStore(f.store); }
  });

  it('uses owned complete model input, not UI-only messages or private custom history', async () => {
    const f = await fixture(h);
    await f.manager.applyCompaction(f.id, 'PRIOR_BACKGROUND', f.session.messages.at(-2)!.id);
    await f.manager.appendCustomMessage(f.id, 'notice', 'PUBLIC_CUSTOM', { display: false, details: { secret: 'PRIVATE_DETAILS' } });
    await f.manager.appendCustomEntry(f.id, 'private', { secret: 'PRIVATE_STATE' });
    await f.manager.addCommand(f.id, { command: 'public', cwd: h.cwd, status: 'completed', output: 'PUBLIC_COMMAND' });
    await f.manager.addBranchSummary(f.id, 'PUBLIC_BRANCH', 'branch');
    await f.manager.addMessage(f.id, { role: 'assistant', content: 'PUBLIC_DECLARATION', toolCalls: [{ id: 'owned-tool', name: 'tool', input: { value: 7 } }] }, { skipAutoCompaction: true });
    await f.manager.addMessage(f.id, { role: 'tool', toolCallId: 'owned-tool', content: 'PUBLIC_RESULT' }, { skipAutoCompaction: true });
    for (const role of ['user', 'assistant'] as const) await f.manager.addMessage(f.id, { role, content: `KEPT_${role}` }, { skipAutoCompaction: true });
    const expected = f.manager.getEffectiveContext(f.id).filter(entry => entry.type === 'message').slice(0, -2).map(entry => entry.id);
    const before = (await f.manager.getRawEntries(f.id)).filter(entry => entry.type !== 'metadata');
    let input: Message[] = [];
    vi.spyOn(MockProvider.prototype, 'chat').mockImplementation(async messages => { input = structuredClone(messages); return answer(); });
    expect((await f.request()).status).toBe(200);
    expect(input.map(message => message.id)).toEqual(expected);
    for (const marker of ['PRIOR_BACKGROUND','PUBLIC_CUSTOM','PUBLIC_COMMAND','PUBLIC_BRANCH','PUBLIC_DECLARATION','PUBLIC_RESULT']) expect(JSON.stringify(input)).toContain(marker);
    expect(JSON.stringify(input)).not.toMatch(/PRIVATE_|KEPT_/);
    expect(input.find(message => message.toolCalls?.length)?.toolCalls).toEqual([{ id: 'owned-tool', name: 'tool', input: { value: 7 } }]);
    expect(input.find(message => message.role === 'tool')?.toolCallId).toBe('owned-tool');
    const after = await f.manager.getRawEntries(f.id); for (const entry of before) expect(after.find(next => next.id === entry.id)).toEqual(entry);
  });

  it('rejects retired compact in every host mode without inventing reference-owner admission', async () => {
    const chat = vi.spyOn(MockProvider.prototype, 'chat');
    const response = await fetch(`${h.base}/api/chat/compact`, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ provider: 'mock', messages: Array.from({ length: 4 }, (_, index) => ({ role: index % 2 ? 'assistant' : 'user', content: `message-${index}` })) }) });
    expect(response.status).toBe(404); expect(await response.json()).toEqual({ error: 'Not found' }); expect(chat).not.toHaveBeenCalled();
  });
});
