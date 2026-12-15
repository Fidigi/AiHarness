import { expect, it, vi } from 'vitest';
import { SessionManager } from '@ai-harness/core';

it.each(['refused','stale','cancelled'] as const)('checks native host admission inside the final mutation (%s)',async mode=>{
  const manager=new SessionManager(),session=await manager.create({cwd:'/workspace',messages:[
    {id:'tree-root',role:'user',content:'Root',timestamp:new Date()},
    {id:'tree-later',role:'assistant',content:'Later',timestamp:new Date()},
  ]}),controller=new AbortController(),commit=vi.fn();
  const before=session.activeLeafId;let entered!:()=>void,release!:(value:boolean)=>void;
  const ready=new Promise<void>(resolve=>{entered=resolve;}),authorization=new Promise<boolean>(resolve=>{release=resolve;});
  const pending=manager.navigateTree(session.id,'tree-root',{summarize:false,signal:controller.signal},{authorize:()=>{entered();return authorization;},commit});
  await ready;if(mode==='stale')session.cwd='/foreign';if(mode==='cancelled')controller.abort();release(mode!=='refused');
  expect((await pending).status).toBe(mode==='stale'?'stale':'cancelled');expect(commit).not.toHaveBeenCalled();expect(session.activeLeafId).toBe(before);
});

it.each(['refused','stale','cancelled','accepted'] as const)('fences native fork-before host publication (%s) and drains ignored admission',async mode=>{
 const manager=new SessionManager(),session=await manager.create({cwd:'/workspace',messages:[{id:'fork-root',role:'user',content:'Root',timestamp:new Date()},{id:'fork-selected',role:'user',content:'Selected',timestamp:new Date()}]}),controller=new AbortController(),commit=vi.fn();
 const before=session.activeLeafId;let entered!:()=>void,release!:(value:boolean)=>void;const ready=new Promise<void>(resolve=>{entered=resolve;}),authorization=new Promise<boolean>(resolve=>{release=resolve;});
 const pending=manager.branchBeforeEntry(session.id,'fork-selected',{signal:controller.signal},{authorize:selected=>{expect(selected.content).toBe('Selected');entered();return authorization;},commit});const outcome=pending.catch(()=>null);
 await ready;if(mode==='stale')session.cwd='/foreign';if(mode==='cancelled')controller.abort();else release(mode!=='refused');
 const result=await outcome;if(mode==='accepted'){expect(result?.content).toBe('Selected');expect(commit).toHaveBeenCalledOnce();expect(session.messages.map(message=>message.content)).toEqual(['Root']);expect(JSON.stringify(await manager.getRawEntries(session.id))).toContain('Selected');}
 else{expect(result).toBeNull();expect(commit).not.toHaveBeenCalled();expect(session.activeLeafId).toBe(before);}
 if(mode==='cancelled'){await manager.addMessage(session.id,{role:'user',content:'Queue released'});release(true);}
});

it.each(['create','clone'] as const)('withdraws ignored final %s authorization without publishing a late session',async kind=>{
 const manager=new SessionManager(),source=await manager.create({cwd:'/workspace'}),controller=new AbortController();
 let entered!:()=>void,release!:(value:boolean)=>void;const ready=new Promise<void>(r=>entered=r),authorization=new Promise<boolean>(r=>release=r);
 const host={signal:controller.signal,current:()=>true,authorize:()=>{entered();return authorization;}};
 const pending=kind==='create'?manager.create({id:'guarded-create',cwd:source.cwd},host):manager.cloneSession(source.id,undefined,undefined,{signal:controller.signal},host);
 const rejected=expect(pending).rejects.toThrow();await ready;controller.abort();await rejected;release(true);
 if(kind==='create')expect((await manager.create({id:'guarded-create'})).id).toBe('guarded-create');
 expect(manager.list().length).toBe(kind==='create'?2:1);
});

it.each(['clone','fork'] as const)('binds separate host withdrawal before the %s branch hook, not just before persistence',async kind=>{
 const manager=new SessionManager(),source=await manager.create({messages:[{id:'chosen',role:'user',content:'Selected',timestamp:new Date()}]});
 const hostController=new AbortController(),caller=new AbortController(),host={signal:hostController.signal,current:()=>true,authorize:vi.fn(async()=>true),acceptText:()=>true};
 let entered!:(signal:AbortSignal)=>void,release!:()=>void;const ready=new Promise<AbortSignal>(r=>entered=r),gate=new Promise<void>(r=>release=r);
 manager.onBeforeBranch(async event=>{entered(event.signal!);await gate;});
 const pending=kind==='clone'?manager.cloneSession(source.id,undefined,undefined,{signal:caller.signal},host):manager.forkSessionAtEntry(source.id,'chosen',undefined,{before:true,signal:caller.signal},host);
 const outcome=pending.catch(()=>null);const hook=await ready;hostController.abort();
 try{expect(hook.aborted).toBe(true);expect(await outcome).toBeNull();expect(caller.signal.aborted).toBe(false);expect(host.authorize).not.toHaveBeenCalled();expect(manager.list()).toHaveLength(1);}finally{release();await outcome;}
});

for (const kind of ['custom_message', 'branch_summary'] as const) {
  it(`orders a ${kind} after its known root parent despite clock regression`, async () => {
    const manager = new SessionManager();
    const session = await manager.create({ messages: [{ id: 'future-root', role: 'user', content: 'Root',
      timestamp: new Date(Date.now() + 3_600_000) }] });
    if (kind === 'custom_message') {
      await manager.appendCustomEntry(session.id, 'state', { private: true });
      await manager.appendCustomMessage(session.id, 'notice', 'Useful context', { display: false });
    } else await manager.addBranchSummary(session.id, 'Useful context', 'Named');
    expect(manager.getEffectiveContext(session.id).map(entry => entry.type === 'message' ? entry.content : ''))
      .toEqual(['Root', kind === 'custom_message' ? '[Custom Message: notice]\nUseful context' : '[Branch Summary: Named]\nUseful context']);
  });
}
