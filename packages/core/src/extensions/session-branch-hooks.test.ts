import { describe, expect, it, vi } from 'vitest';
import { ExtensionRegistry, SessionBranchCancelledError, SessionManager, type ExtensionAPI } from '@ai-harness/core';

function latch() { let release!: () => void; return { promise: new Promise<void>(resolve => { release = resolve; }), release: () => release() }; }
async function fixture() {
  const manager = new SessionManager(), source = await manager.create({ id: 'branch-source' });
  await manager.addMessage(source.id, { role: 'user', content: 'Selected user' });
  const registry = new ExtensionRegistry(); registry.attachSessionManager(manager);
  return { manager, source, registry };
}

describe('extension branch cancellation bridge', () => {
  it.each(['threshold','overflow'] as const)('vetoes automatic %s without invoking the summarizer or publishing lifecycle events',async reason=>{
    const {manager,registry,source}=await fixture(), summarize=vi.fn(async()=> 'unused'), observed=vi.fn(),prepare=vi.fn();
    for(const role of ['assistant','user','assistant'] as const)await manager.addMessage(source.id,{role,content:'Context '.repeat(100)});
    manager.setCompactionSettings({enabled:true,keepRecentTokens:1,reserveTokens:100});
    manager.setCompactionContextWindow(128,source.id);
    manager.setAutoCompactionCallback(summarize);
    await registry.load('auto-veto',api=>{
      api.before('before:session:compaction:prepare',event=>{prepare(event);return false;});
      for(const event of ['compaction:start','compaction:end','compaction:error'] as const)api.on(event,observed);
    });
    try {
      const before=await manager.getRawEntries(source.id);
      expect(await manager.checkAndTriggerCompaction(source.id,undefined,reason)).toBe(false);
      expect(prepare).toHaveBeenCalledExactlyOnceWith({sessionId:source.id,firstKeptEntryId:expect.any(String),reason,signal:expect.any(AbortSignal)});
      expect(summarize).not.toHaveBeenCalled();expect(observed).not.toHaveBeenCalled();
      expect(await manager.getRawEntries(source.id)).toEqual(before);
    } finally {await registry.shutdown();}
  });

  it('persists a supplied automatic summary without model attribution and rejects accessor results',async()=>{
    const {manager,registry,source}=await fixture(), summarize=vi.fn(async()=> 'unused'), getter=vi.fn(()=> 'unsafe');
    for(const role of ['assistant','user','assistant'] as const)await manager.addMessage(source.id,{role,content:'Context '.repeat(100)});
    manager.setCompactionSettings({enabled:true,keepRecentTokens:1,reserveTokens:100});
    manager.setCompactionContextWindow(128,source.id);
    manager.setAutoCompactionCallback(summarize);
    await registry.load('prepared',api=>{api.before('before:session:compaction:prepare',()=>({summary:'Local summary'}));});
    let unsubscribe!:()=>void;
    await registry.load('invalid',api=>{unsubscribe=api.before('before:session:compaction:prepare',()=>Object.defineProperty({},'summary',{get:getter}) as {summary:string});});
    try {
      const before=await manager.getRawEntries(source.id);
      expect(await manager.checkAndTriggerCompaction(source.id)).toBe(false);
      expect(getter).not.toHaveBeenCalled();expect(await manager.getRawEntries(source.id)).toEqual(before);
      unsubscribe();
      expect(await manager.checkAndTriggerCompaction(source.id)).toBe(true);
      const entry=(await manager.getRawEntries(source.id)).at(-1);
      expect(entry).toMatchObject({type:'compaction',summary:'Local summary'});
      expect(entry).toMatchObject({provider:undefined,model:undefined,usage:undefined});
      expect(summarize).not.toHaveBeenCalled();
    } finally {await registry.shutdown();}
  });

  it.each(['manual','threshold'] as const)('does not commit a supplied %s summary after its owner unloads',async reason=>{
    const {manager,registry,source}=await fixture(), summarize=vi.fn(async()=> 'fallback');
    for(const role of ['assistant','user','assistant'] as const)await manager.addMessage(source.id,{role,content:'Context '.repeat(100)});
    manager.setCompactionSettings({enabled:true,keepRecentTokens:1,reserveTokens:100});
    manager.setCompactionContextWindow(128,source.id);
    manager.setAutoCompactionCallback(summarize);
    await registry.load('prepared',api=>{api.before('before:session:compaction:prepare',()=>({summary:'Retired summary'}));});
    try {
      const before=await manager.getRawEntries(source.id);
      if (reason==='manual') {
        const captured=manager.captureCompactionSource(source.id)!,cut=source.messages[2].id;
        expect(await manager.checkManualCompaction(captured,cut)).toBe('Retired summary');
        await registry.unload('prepared');
        await expect(manager.applyCompaction(source.id,'Retired summary',cut,{}, {source:captured})).rejects.toThrow('Compaction context or policy changed.');
      } else {
        manager.on('compaction:start',async()=>{await registry.unload('prepared');});
        expect(await manager.checkAndTriggerCompaction(source.id)).toBe(false);
      }
      expect(summarize).not.toHaveBeenCalled();
      expect(await manager.getRawEntries(source.id)).toEqual(before);
    } finally {await registry.shutdown();}
  });

  it.each([true,false])('rechecks trust at save admission for a supplied project summary (trusted=%s)',async allow=>{
    const manager=new SessionManager(), registry=new ExtensionRegistry(), source=await manager.create({cwd:'/project'});
    let trusted=true;
    registry.attachSessionManager(manager,async()=>trusted);
    for(const role of ['user','assistant','user','assistant'] as const)await manager.addMessage(source.id,{role,content:'Context'});
    await registry.load('prepared',api=>{api.before('before:session:compaction:prepare',()=>({summary:'Project summary'}));},{project:true,cwd:'/project'});
    try {
      const before=await manager.getRawEntries(source.id), captured=manager.captureCompactionSource(source.id)!,cut=source.messages[2].id;
      expect(await manager.checkManualCompaction(captured,cut)).toBe('Project summary');
      const commit=vi.fn();
      const publish=manager.applyCompaction(source.id,'Project summary',cut,{}, {source:captured},{authorize:async()=>{trusted=allow;return true;},commit});
      if(allow){await publish;expect(commit).toHaveBeenCalledOnce();}
      else {
        await expect(publish).rejects.toMatchObject({name:'AbortError'});
        expect(commit).not.toHaveBeenCalled();expect(await manager.getRawEntries(source.id)).toEqual(before);
      }
    } finally {await registry.shutdown();}
  });

  it.each(['trusted-output', 'withdrawn-output', 'withdrawn-instructions'])('reauthorizes the tree summary at publication (%s)', async scenario => {
    const fromInstructions = scenario === 'withdrawn-instructions';
    const allow = scenario === 'trusted-output';
    const manager = new SessionManager(), registry = new ExtensionRegistry();
    const source = await manager.create({ cwd: '/project' });
    let trusted = true, supplied = false;
    registry.attachSessionManager(manager, async () => trusted);
    await manager.addMessage(source.id, { role: 'user', content: 'Keep this context' });
    await manager.addMessage(source.id, { role: 'assistant', content: 'Abandoned context' });
    await registry.load('tree-summary', api => {
      api.before('before:session:summary', () => {
        supplied = true;
        return fromInstructions ? { customInstructions: 'Focus on verified evidence' } : { summary: 'Owned tree summary' };
      });
    }, { project: true, cwd: '/project' });
    try {
      const before = await manager.getRawEntries(source.id), leaf = source.activeLeafId;
      const summarize = vi.fn(async ({ messages }: import('../sessions/branch-summarization.js').BranchSummaryRequest) => {
        expect(messages[0].content).toContain('Additional focus: Focus on verified evidence');
        trusted = false;
        return { summary: 'Provider result' };
      });
      const commit = vi.fn();
      const result = await manager.navigateTree(source.id, source.messages[0].id, { summarize: true, summarizer: summarize }, {
        authorize: async () => { if (supplied && !fromInstructions) trusted = allow; return true; }, commit,
      });
      expect(supplied).toBe(true);
      expect(summarize).toHaveBeenCalledTimes(fromInstructions ? 1 : 0);
      if (allow) {
        expect(result).toMatchObject({ status: 'navigated', summary: { summary: 'Owned tree summary' } });
        expect(commit).toHaveBeenCalledOnce();
      } else {
        expect(result).toEqual({ status: 'cancelled' });
        expect(commit).not.toHaveBeenCalled();
        expect(source.activeLeafId).toBe(leaf);
        expect(await manager.getRawEntries(source.id)).toEqual(before);
      }
    } finally { await registry.shutdown(); }
  });

  it('rejects a navigation label after trust withdrawal without calling host commit', async () => {
    const manager = new SessionManager(), registry = new ExtensionRegistry();
    const source = await manager.create({ cwd: '/project' });
    let trusted = true, produced = false;
    registry.attachSessionManager(manager, async () => trusted);
    await manager.addMessage(source.id, { role: 'user', content: 'Target' });
    await manager.addMessage(source.id, { role: 'assistant', content: 'Original leaf' });
    await registry.load('navigation-label', api => { api.before('before:session:branch', event => {
      if (event.operation !== 'navigate') return;
      produced = true;
      return { label: 'Unpublished' };
    }); }, { project: true, cwd: '/project' });
    try {
      const before = await manager.getRawEntries(source.id), leaf = source.activeLeafId, commit = vi.fn();
      const target = source.messages[0].id;
      await expect(manager.navigateTree(source.id, target, {}, {
        authorize: async () => { if (produced) trusted = false; return true; }, commit,
      })).resolves.toEqual({ status: 'cancelled' });
      expect(produced).toBe(true);
      expect(commit).not.toHaveBeenCalled();
      expect(source.activeLeafId).toBe(leaf);
      expect(manager.getNavigationLabel(source.id, target)).toBeUndefined();
      expect(await manager.getRawEntries(source.id)).toEqual(before);
    } finally { await registry.shutdown(); }
  });

  it('allows only opted-in, bounded instruction changes and keeps supplied output precedence', async () => {
    const { manager, registry, source } = await fixture();
    const target = source.messages[0].id;
    await manager.addMessage(source.id, { role: 'assistant', content: 'Abandoned context' });
    const summarize = vi.fn(async () => ({ summary: 'Provider summary' }));
    const getInstructions = vi.fn(() => 'Do not invoke this getter');
    const patch = vi.fn(() => ({ customInstructions: 'Evidence '.repeat(200) }));
    await registry.load('summary-prompt', api => { api.before('before:session:summary', patch); });
    try {
      await expect(manager.navigateTree(source.id, source.activeLeafId!, { summarizer: summarize })).resolves.toMatchObject({ status: 'navigated' });
      expect(patch).not.toHaveBeenCalled();
      await expect(manager.navigateTree(source.id, target, { summarize: true, summarizer: summarize,
        contextWindow: 1400, reserveTokens: 200 })).rejects.toThrow('token budget is invalid');
      let remove!: () => void;
      await registry.load('invalid-prompt', api => { remove = api.before('before:session:summary', () =>
        Object.defineProperty({}, 'customInstructions', { get: getInstructions }) as { customInstructions: string }); });
      await expect(manager.navigateTree(source.id, target, { summarize: true, summarizer: summarize })).rejects.toThrow('Branch summary hook failed');
      expect(getInstructions).not.toHaveBeenCalled();
      remove();
      await registry.load('summary-output', api => { api.before('before:session:summary', () => ({ summary: 'Supplied output' })); });
      await registry.load('summary-late-prompt', api => { api.before('before:session:summary', () => ({ customInstructions: 'Ignore this when supplied' })); });
      await expect(manager.navigateTree(source.id, target, { summarize: true, summarizer: summarize })).resolves.toMatchObject({
        status: 'navigated', summary: { summary: 'Supplied output' },
      });
      expect(summarize).not.toHaveBeenCalled();
    } finally { await registry.shutdown(); }
  });

  it('withdraws a held manual compaction preparation hook before any summary is generated',async()=>{
    const {manager,registry,source}=await fixture(),entered=latch(),held=latch();
    const owner=vi.fn(async ()=>{entered.release();await held.promise;}),later=vi.fn();
    await registry.load('prepare-owner',api=>{api.before('before:session:compaction:prepare',owner);});
    await registry.load('prepare-later',api=>{api.before('before:session:compaction:prepare',later);});
    const captured=manager.captureCompactionSource(source.id)!;
    const pending=manager.checkManualCompaction(captured,source.activeLeafId!).then(()=>null,error=>error);
    try {
      expect(await Promise.race([entered.promise.then(()=>true),pending])).toBe(true);
      await registry.unload('prepare-owner');
      expect(await pending).toMatchObject({name:'AbortError',message:'Compaction cancelled'});
      expect(later).not.toHaveBeenCalled();
      expect(source.metadata?.compactionSummary).toBeUndefined();
    } finally {held.release();await pending;await registry.shutdown();}
  });

  it.each([false, { cancel: true }, { cancel: true, reason: 'Keep this selection' }])('honours an explicit veto %j', async result => {
    const f = await fixture(), seen: string[] = [];
    await f.registry.load('veto', api => { api.before('before:session:branch', event => {
      expect(event).toMatchObject({ operation: 'clone', sourceSessionId: f.source.id,
        entryId: f.source.activeLeafId, position: 'at', externalSource: false });
      expect(Object.isFrozen(event)).toBe(true); seen.push(event.sourceSessionId); return result as never;
    }); });
    const raw = await f.manager.getRawEntries(f.source.id);
    await expect(f.manager.cloneSession(f.source.id)).rejects.toBeInstanceOf(SessionBranchCancelledError);
    expect(seen).toEqual([f.source.id]); expect(f.manager.list()).toHaveLength(1);
    expect(await f.manager.getRawEntries(f.source.id)).toEqual(raw); await f.registry.shutdown();
  });

  it('awaits factory registration order and stops before later handlers', async () => {
    const f = await fixture(), entered = latch(), gate = latch(), calls: string[] = [];
    await f.registry.load('first', api => { api.before('before:session:branch', async () => {
      calls.push('first'); entered.release(); await gate.promise;
    }); });
    await f.registry.load('second', api => { api.before('before:session:branch', () => { calls.push('second'); return false; }); });
    await f.registry.load('third', api => { api.before('before:session:branch', () => { calls.push('third'); }); });
    const pending = f.manager.forkSession(f.source.id); await entered.promise;
    expect(calls).toEqual(['first']); gate.release();
    await expect(pending).rejects.toBeInstanceOf(SessionBranchCancelledError);
    expect(calls).toEqual(['first', 'second']); expect(f.manager.list()).toHaveLength(1); await f.registry.shutdown();
  });

  it.each([{ sourceSessionId: 'rewritten' }, { cancel: false }, true, [], { cancel: true, extra: 'forbidden' }])(
    'refuses malformed or transforming results %j without publishing a copy', async result => {
      const f = await fixture();
      await f.registry.load('invalid', api => { api.before('before:session:branch', () => result as never); });
      await expect(f.manager.cloneSession(f.source.id)).rejects.toThrow('Session branch hook failed.');
      expect(f.manager.list()).toHaveLength(1); await f.registry.shutdown();
    });

  it.each(['cancel', 'reason'] as const)('rejects a %s result accessor without evaluating it', async key => {
    const f = await fixture(), getter = vi.fn(() => key === 'cancel' ? true : 'PRIVATE_REASON');
    const result = Object.defineProperty(key === 'cancel' ? {} : { cancel: true }, key, { get: getter });
    await f.registry.load('accessor', api => { api.before('before:session:branch', () => result as never); });
    await expect(f.manager.cloneSession(f.source.id)).rejects.toThrow('Session branch hook failed.');
    expect(getter).not.toHaveBeenCalled(); expect(f.manager.list()).toHaveLength(1); await f.registry.shutdown();
  });

  it('withdraws pending admission before awaiting an uncooperative unload cleanup', async () => {
    const f = await fixture(), entered = latch(), hookGate = latch(), cleanupGate = latch();
    await f.registry.load('old', api => {
      api.before('before:session:branch', async () => { entered.release(); await hookGate.promise; });
      return async () => { await cleanupGate.promise; };
    });
    const pending = f.manager.cloneSession(f.source.id); await entered.promise;
    const unloading = f.registry.unload('old');
    await expect(pending).rejects.toBeInstanceOf(SessionBranchCancelledError);
    expect(f.manager.list()).toHaveLength(1); hookGate.release(); cleanupGate.release();
    expect(await unloading).toBe(true); await f.registry.shutdown();
  });

  it.each(['clone','compact'] as const)('retires local %s admission without cancelling a peer workspace', async operation => {
    const { manager, registry, source } = await fixture();
    await manager.update(source.id, {cwd:'/local'});
    const peer = await manager.create({cwd:'/peer'});
    await manager.addMessage(peer.id, {role:'user',content:'Peer prompt'});
    for (const session of [source,peer]) await manager.addMessage(session.id,{role:'assistant',content:'Retained answer'});
    const localEntered=latch(), peerEntered=latch(), gate=latch();
    const wait=async (id:string)=>{(id===source.id?localEntered:peerEntered).release();await gate.promise;};
    const event=operation==='clone'?'before:session:branch':'before:session:compaction';
    await registry.load('global-wait',api=>{
      if (operation==='clone') api.before('before:session:branch',data=>wait(data.sourceSessionId));
      else api.before('before:session:compaction',data=>wait(data.sessionId));
    });
    await registry.load('local',api=>{api.before(event,()=>undefined);},{cwd:'/local',project:true,isTrusted:()=>true});
    const execute=(session:typeof source)=>operation==='clone'?manager.cloneSession(session.id)
      : manager.applyCompaction(session.id,'Owned summary',session.activeLeafId!);
    const local=execute(source), foreign=execute(peer);
    const localResult=local.catch(error=>error), peerResult=foreign.catch(error=>error);
    try {
      await Promise.all([localEntered.promise,peerEntered.promise]);
      await registry.unload('local');
      gate.release();
      if (operation==='clone') {
        expect(await localResult).toBeInstanceOf(SessionBranchCancelledError);
        expect(await peerResult).toMatchObject({cwd:'/peer'});
        expect(manager.list()).toHaveLength(3);
      } else {
        expect(await localResult).toMatchObject({message:'Compaction hook generation changed.'});
        expect(await peerResult).toBeUndefined();
        expect((await manager.getRawEntries(peer.id)).at(-1)).toMatchObject({type:'compaction',summary:'Owned summary'});
        expect((await manager.getRawEntries(source.id)).at(-1)).toMatchObject({type:'message'});
      }
    } finally {gate.release();await registry.shutdown();}
  });

  it('withdraws an isolated branch hook result when host authorization changes',async()=>{
    const manager=new SessionManager(),registry=new ExtensionRegistry(),source=await manager.create({cwd:'/workspace'});
    const entered=latch(),held=latch(),later=vi.fn();
    let trusted=true;
    const detach=registry.attachSessionBranchHooks(manager,source,async()=>trusted);
    await registry.load('held-branch',api=>{
      api.before('before:session:branch',async()=>{entered.release();await held.promise;});
      api.before('before:session:branch',later);
    });
    const pending=manager.cloneSession(source.id).catch(error=>error);
    try {
      expect(await Promise.race([entered.promise.then(()=>true),pending])).toBe(true);
      trusted=false;held.release();
      expect(await pending).toBeInstanceOf(SessionBranchCancelledError);
      expect(later).not.toHaveBeenCalled();expect(manager.list()).toEqual([source]);
    } finally {held.release();await pending;detach();await registry.shutdown();}
  });

  it('keeps a held isolated journal operation alive when the shared hook is withdrawn',async()=>{
    const manager=new SessionManager(),shared=new ExtensionRegistry(),isolated=new ExtensionRegistry();
    const source=await manager.create({cwd:'/workspace'}),peer=await manager.create({cwd:'/workspace'});
    for (const session of [source,peer]) {
      await manager.addMessage(session.id,{role:'user',content:'Original prompt'});
      await manager.addMessage(session.id,{role:'assistant',content:'Abandoned answer'});
    }
    const target={registry:isolated,authorize:async()=>true,retire:async()=>{}};
    shared.attachSessionManager(manager,undefined,session=>session===source?target:undefined);
    const detach=isolated.attachSessionBranchHooks(manager,source);
    const sharedHook=vi.fn(()=>false as const),entered=latch(),held=latch();
    await shared.load('shared-blocker',api=>{api.before('before:session:branch',sharedHook);});
    await isolated.load('isolated-summary',api=>{api.before('before:session:summary',async()=>{
      entered.release();await held.promise;return {summary:'Isolated summary'};
    });});
    const pending=manager.navigateTree(source.id,source.messages[0].id,{summarize:true});
    try {
      expect(await Promise.race([entered.promise.then(()=>true),pending])).toBe(true);
      expect(await manager.navigateTree(peer.id,peer.messages[0].id)).toEqual({status:'cancelled'});
      expect(sharedHook).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({sourceSessionId:peer.id}));
      await shared.unload('shared-blocker');
      held.release();expect(await pending).toMatchObject({status:'navigated',summary:{summary:'Isolated summary'}});
    } finally {held.release();await pending;detach();await shared.shutdown();await isolated.shutdown();}
  });

  it.each(['clone','navigate','summary','compact'] as const)('detaches an independent %s binding without retiring a same-workspace peer', async operation => {
    const manager = new SessionManager(), owner = new ExtensionRegistry(), peer = new ExtensionRegistry();
    const cwd = '/shared-workspace';
    const source = await manager.create({cwd}), other = await manager.create({cwd});
    for (const session of [source,other]) {
      await manager.addMessage(session.id,{role:'user',content:'User prompt'});
      await manager.addMessage(session.id,{role:'assistant',content:'Retained answer'});
    }
    const sourceEntered = latch(), peerEntered = latch(), gate = latch();
    for (const [registry, session, entered] of [[owner,source,sourceEntered],[peer,other,peerEntered]] as const) {
      const wait = async (id:string) => { expect(id).toBe(session.id); entered.release(); await gate.promise; };
      await registry.load('shared-name',api=>{
        if (operation === 'clone' || operation === 'navigate') api.before('before:session:branch',event=>{
          expect(event.operation).toBe(operation);return wait(event.sourceSessionId);
        });
        else if (operation === 'summary') api.before('before:session:summary',async event=>{
          await wait(event.sourceSessionId); return {summary:'Peer summary'};
        });
        else api.before('before:session:compaction',event=>wait(event.sessionId));
      });
    }
    const detachOwner = owner.attachSessionBranchHooks(manager,source);
    const detachPeer = peer.attachSessionBranchHooks(manager,other);
    const run = (session:typeof source) => (operation === 'clone' ? manager.cloneSession(session.id)
      : operation === 'summary' || operation === 'navigate' ? manager.navigateTree(session.id,session.messages[0].id,{summarize:operation==='summary'})
      : manager.applyCompaction(session.id,'Peer summary',session.activeLeafId!)).catch(error=>error);
    try {
      const local = run(source), foreign = run(other);
      // Race actual settlement so a wrongly entered foreign listener fails without a fixture timeout.
      expect(await Promise.race([Promise.all([sourceEntered.promise,peerEntered.promise]).then(()=>true),local,foreign])).toBe(true);
      detachOwner(); gate.release();
      if (operation === 'summary') {
        expect(await local).toEqual({status:'cancelled'});
        expect(await foreign).toMatchObject({status:'navigated'});
        expect((await manager.getRawEntries(source.id)).at(-1)).toMatchObject({type:'message'});
        expect((await manager.getRawEntries(other.id)).at(-1)).toMatchObject({type:'branch_summary',summary:'Peer summary'});
        return;
      }
      if (operation === 'navigate') {
        expect(await local).toEqual({status:'cancelled'});
        expect(await foreign).toEqual({status:'navigated',entryId:other.messages[0].id});
        expect(source.messages).toHaveLength(2);
        return;
      }
      expect(await local).toBeInstanceOf(Error);
      if (operation === 'clone') { expect(await foreign).toMatchObject({cwd}); expect(manager.list()).toHaveLength(3); }
      else {
        expect(await foreign).toBeUndefined();
        expect((await manager.getRawEntries(source.id)).at(-1)).toMatchObject({type:'message'});
        expect((await manager.getRawEntries(other.id)).at(-1)).toMatchObject({type:'compaction',summary:'Peer summary'});
      }
    } finally { gate.release(); detachOwner(); detachPeer(); await owner.shutdown(); await peer.shutdown(); }
  });

  it('does not let an old unsubscribe cancel a newer generation', async () => {
    const f = await fixture(), gate = latch(), entered = latch(); let remove!: () => void;
    await f.registry.load('old', api => { remove = api.before('before:session:branch', () => undefined); });
    await f.registry.load('keeper', api => { api.before('before:session:branch', async () => { entered.release(); await gate.promise; }); });
    remove(); const pending = f.manager.cloneSession(f.source.id); await entered.promise;
    remove(); gate.release(); expect(await pending).not.toBeNull(); await f.registry.shutdown();
  });

  it('keeps multiple owned leases without executing the same registry twice', async () => {
    const registry = new ExtensionRegistry(), manager = new SessionManager(), source = await manager.create();
    let calls = 0;
    await registry.load('observe', api => { api.before('before:session:branch', () => { calls++; }); });
    const first = registry.attachSessionBranchHooks(manager), second = registry.attachSessionBranchHooks(manager);
    expect(await manager.cloneSession(source.id)).not.toBeNull(); expect(calls).toBe(1);
    first(); first(); expect(await manager.cloneSession(source.id)).not.toBeNull(); expect(calls).toBe(2);
    second(); expect(await manager.cloneSession(source.id)).not.toBeNull(); expect(calls).toBe(2); await registry.shutdown();
  });

  it('does not steal a borrowed registry host lifecycle binding when attaching another manager', async () => {
    const f = await fixture(), borrower = new SessionManager(), second = await borrower.create();
    const detach = f.registry.attachSessionBranchHooks(borrower);
    await f.registry.load('veto', api => { api.before('before:session:branch', () => false); });
    await expect(f.manager.cloneSession(f.source.id)).rejects.toBeInstanceOf(SessionBranchCancelledError);
    await expect(borrower.cloneSession(second.id)).rejects.toBeInstanceOf(SessionBranchCancelledError);
    detach(); expect(await borrower.cloneSession(second.id)).not.toBeNull();
    await expect(f.manager.cloneSession(f.source.id)).rejects.toBeInstanceOf(SessionBranchCancelledError); await f.registry.shutdown();
  });

  it('retires failed replacement work and restores the previous veto for future operations', async () => {
    const f = await fixture(), entered = latch(), gate = latch(); let calls = 0;
    await f.registry.load('old', api => { api.before('before:session:branch', async () => {
      if (++calls === 1) { entered.release(); await gate.promise; }
      return false as const;
    }); });
    const pending = f.manager.cloneSession(f.source.id); await entered.promise;
    await expect(f.registry.replaceManaged(['old'], [{ id: 'candidate', factory: api => {
      api.before('before:session:branch', () => undefined); throw new Error('Candidate failed');
    } }])).rejects.toThrow('Candidate failed');
    await expect(pending).rejects.toBeInstanceOf(SessionBranchCancelledError); gate.release();
    await expect(f.manager.cloneSession(f.source.id)).rejects.toBeInstanceOf(SessionBranchCancelledError);
    expect(f.manager.list()).toHaveLength(1); expect(f.registry.list().map(extension => extension.id)).toEqual(['old']);
    await f.registry.shutdown();
  });

  it('refuses late registrations from an unloaded factory', async () => {
    const f = await fixture(); let captured!: ExtensionAPI;
    await f.registry.load('old', api => { captured = api; }); await f.registry.unload('old');
    expect(() => captured.before('before:session:branch', () => false)).toThrow('Cannot register branch hooks for an unloaded extension.');
    expect(await f.manager.cloneSession(f.source.id)).not.toBeNull(); await f.registry.shutdown();
  });

  it('bounds branch hook registrations without replacing the accepted handlers', async () => {
    const f = await fixture(); let captured!: ExtensionAPI, calls = 0;
    await f.registry.load('bounded', api => { captured = api;
      for (let index = 0; index < 256; index++) api.before('before:session:branch', () => { calls++; });
    });
    expect(() => captured.before('before:session:branch', () => false)).toThrow('Session branch extension hook limit reached.');
    expect(await f.manager.cloneSession(f.source.id)).not.toBeNull(); expect(calls).toBe(256); await f.registry.shutdown();
  });

  it('bounds independently owned manager bindings and releases their capacity', async () => {
    const registry = new ExtensionRegistry(), detachers: Array<() => void> = [];
    for (let index = 0; index < 128; index++) detachers.push(registry.attachSessionBranchHooks(new SessionManager()));
    expect(() => registry.attachSessionBranchHooks(new SessionManager())).toThrow('Session branch manager limit reached.');
    for (const detach of detachers) detach();
    const detach = registry.attachSessionBranchHooks(new SessionManager()); detach(); await registry.shutdown();
  });

  it('bounds duplicate binding leases without cancelling an accepted pending operation', async () => {
    const f = await fixture(), detachers: Array<() => void> = [], gate = latch(), entered = latch();
    try {
      for (let index = 0; index < 255; index++) detachers.push(f.registry.attachSessionBranchHooks(f.manager));
      await f.registry.load('pending', api => { api.before('before:session:branch', async () => { entered.release(); await gate.promise; }); });
      const pending = f.manager.cloneSession(f.source.id); await entered.promise;
      expect(() => f.registry.attachSessionBranchHooks(f.manager)).toThrow('Session branch binding lease limit reached.');
      gate.release(); expect(await pending).not.toBeNull();
    } finally { gate.release(); for (const detach of detachers) detach(); await f.registry.shutdown(); }
  });

  it('preserves the old lifecycle binding if preparing a replacement exceeds capacity', async () => {
    const f = await fixture(), detachers: Array<() => void> = [], created: string[] = [];
    await f.registry.load('observe', api => { api.on('session:create', event => { created.push(event.sessionId); }); });
    try {
      for (let index = 0; index < 127; index++) detachers.push(f.registry.attachSessionBranchHooks(new SessionManager()));
      expect(() => f.registry.attachSessionManager(new SessionManager())).toThrow('Session branch manager limit reached.');
      const next = await f.manager.create(); expect(created).toEqual([next.id]);
    } finally { for (const detach of detachers) detach(); await f.registry.shutdown(); }
  });

  it('does not let a superseded reentrant host bind steal the newest lifecycle binding', async () => {
    const f = await fixture(), intermediate = new SessionManager(), newest = new SessionManager();
    const entered = latch(), gate = latch(), created: string[] = [];
    await f.registry.load('observe', api => { api.on('session:create', event => { created.push(event.sessionId); }); });
    const remove = f.manager.onBeforeBranch(async event => {
      event.signal.addEventListener('abort', () => { f.registry.attachSessionManager(newest); }, { once: true });
      entered.release(); await gate.promise;
    });
    try {
      const pending = f.manager.cloneSession(f.source.id); await entered.promise;
      expect(() => f.registry.attachSessionManager(intermediate)).toThrow('Session branch binding was retired.');
      await expect(pending).rejects.toBeInstanceOf(SessionBranchCancelledError); gate.release();
      await f.manager.create(); await intermediate.create(); const next = await newest.create();
      expect(created).toEqual([next.id]);
    } finally { gate.release(); remove(); await f.registry.shutdown(); }
  });

  it('withdraws admission before shutdown callbacks and refuses binding revival during shutdown', async () => {
    const f = await fixture(), entered = latch(), gate = latch(); let refusal: unknown;
    await f.registry.load('pending', api => { api.before('before:session:branch', async event => {
      event.signal.addEventListener('abort', () => {
        try { f.registry.attachSessionBranchHooks(new SessionManager()); } catch (error) { refusal = error; }
      }, { once: true }); entered.release(); await gate.promise;
    }); });
    try {
      const pending = f.manager.cloneSession(f.source.id); await entered.promise; await f.registry.shutdown();
      await expect(pending).rejects.toBeInstanceOf(SessionBranchCancelledError);
      expect(refusal).toBeInstanceOf(Error); expect((refusal as Error).message).toBe('Extension registry is shutting down.');
      gate.release(); expect(f.manager.list()).toHaveLength(1);
    } finally { gate.release(); await f.registry.shutdown(); }
  });
});
