import { afterEach, expect, it, vi } from 'vitest';
import { ExtensionProviderTransportError, ExtensionRegistry, MockProvider, SessionManager, getPublishedModelMetadata, type Message, type ExtensionHostControl, type ExtensionHostMessage, type ExtensionHostSelection } from '@ai-harness/core';
import { RpcController, type RpcControllerContext } from './rpc-controller.js';
import { modelImagePng } from '../../../../tests/fixtures/model-image.mjs';

const controllers: RpcController[] = [], releases: Array<()=>void> = [];
function gate() { let release!:()=>void;const promise=new Promise<void>(resolve=>{release=resolve;});releases.push(release);return{promise,release}; }
afterEach(async()=>{releases.splice(0).forEach(release=>release());for(const controller of controllers.splice(0))await controller.close();});
async function setup() {
  const manager=new SessionManager(),session=await manager.create({cwd:'/workspace'}),registry=new ExtensionRegistry();registry.attachSessionManager(manager);
  const provider=new MockProvider({type:'mock',model:'mock-model'}),calls:string[]=[],records:Array<Record<string,any>>=[],results:string[]=[];let trusted=true,retained:ExtensionHostControl|undefined;
  const stream=vi.spyOn(provider,'streamChat').mockImplementation(async(messages,_chunk,complete)=>{calls.push(JSON.stringify(messages));complete?.({content:'RPC_HOST_ANSWER',usage:{promptTokens:1,completionTokens:1,totalTokens:2}});});
  const trust=vi.fn(async()=>trusted);
  const context:RpcControllerContext={provider,providerName:'mock',model:'mock-model',sessionManager:manager,sessionId:session.id,extensionRegistry:registry,tools:[],retryEnabled:false,
    resolveHostControlCwd:async cwd=>cwd,toolContext:{cwd:'/workspace',currentSessionId:session.id,sessionManager:manager,provider,providerName:'mock',projectTrusted:true,isProjectTrusted:trust,notify:()=>{}}};
  const controller=new RpcController(context,record=>{records.push(record);});controllers.push(controller);await controller.initialize();
  await registry.load('host',api=>{
    api.registerCommand('host',{description:'Native host send',handler:async(args,ctx)=>{retained=ctx.hostControl;const result=args==='stop'?await retained!.stop():await retained!.send(JSON.parse(args));results.push(result.status);return result.status;}});
  });
  const command=async(message:ExtensionHostMessage|'stop')=>{const response=await controller.handle({type:'prompt',message:'/host '+(message==='stop'?message:JSON.stringify(message))});expect(response?.success).toBe(true);return results.at(-1);};
  return{manager,session,registry,provider,calls,records,stream,trust,context,controller,command,retained:()=>retained!,setTrusted:(value:boolean)=>{trusted=value;}};
}
it('reads native registered command/option and cached model metadata without provider work',async()=>{
  const f=await setup(),states:Array<any>=[];
  await f.registry.load('catalogue',api=>{api.registerOption('catalogue-value',{type:'string',description:'Option',default:'declared'});api.registerCommand('catalogue-reader',{description:'Reader',handler:async(_args,ctx)=>{const result=await ctx.hostControl!.context!.read();expect(result.status).toBe('accepted');if(result.status==='accepted')states.push(result.state.catalogue);}});});
  f.registry.setOptionValues({'catalogue-value':'PRIVATE_ARGV_VALUE'});
  const metadata=vi.spyOn(f.provider,'getPublishedModels'),read=()=>f.controller.handle({type:'prompt',message:'/catalogue-reader'});
  await read();expect(states.at(-1).models).toBeNull();expect(metadata).not.toHaveBeenCalled();
  await f.controller.handle({type:'get_available_models'});const before=metadata.mock.calls.length;await read();expect(metadata.mock.calls.length).toBe(before);expect(states.at(-1).models).toContainEqual({provider:'mock',id:'mock-model',name:expect.any(String)});expect(JSON.stringify(states)).not.toContain('PRIVATE_ARGV_VALUE');
  expect(states.at(-1).commands).toContainEqual({name:'catalogue-reader',description:'Reader',extensionId:'catalogue',source:'extension'});expect(f.calls).toEqual([]);
});

it('couples owned command new/switch actions to the actual RPC current session and next prompt', async () => {
  const f=await setup(),results:Array<{status:string;sessionId?:string}>=[];let retained!:ExtensionHostControl;
  await f.registry.load('navigation',api=>api.registerCommand('navigate',{description:'Owned native navigation',handler:async(args,ctx)=>{retained=ctx.hostControl!;const result=await retained.session!.apply(JSON.parse(args));results.push(result);return result.status;}}));
  expect((await f.controller.handle({type:'prompt',message:'/navigate {"kind":"new"}'}))?.success).toBe(true);
  const created=results.at(-1)!;expect(created.status).toBe('accepted');expect(created.sessionId).not.toBe(f.session.id);
  expect(await f.controller.handle({type:'get_state'})).toMatchObject({success:true,data:{sessionId:created.sessionId}});
  expect(await retained.session!.apply({kind:'new'})).toEqual({status:'cancelled'});expect(f.calls).toEqual([]);
  await f.controller.handle({type:'prompt',message:'/navigate '+JSON.stringify({kind:'switch',sessionId:f.session.id})});
  expect(results.at(-1)).toEqual({status:'accepted',sessionId:f.session.id});
  await f.controller.handle({type:'prompt',message:'AFTER_NAVIGATION'});await f.controller.drain();
  expect(f.session.messages.some(message=>message.role==='user'&&message.content==='AFTER_NAVIGATION')).toBe(true);
  expect(f.manager.get(created.sessionId!)!.messages).toEqual([]);expect(f.records.some(record=>record.type==='session_info_changed')).toBe(true);
});
it('refuses held RPC switch admission when the exact destination is replaced',async()=>{
  const f=await setup(),target=await f.manager.create({cwd:'/workspace'}),entered=gate(),held=gate(),observe=vi.fn();
  await f.registry.load('selection-veto',api=>{
    api.before('before:session:select',async event=>{if(event.reason==='switch'){entered.release();await held.promise;}});
    api.on('session:activate',observe);
  });
  const pending=f.controller.handle({type:'switch_session',sessionPath:target.id});
  try {
    await Promise.race([entered.promise,pending.then(()=>{throw Error('Switch did not enter admission.');})]);
    await f.manager.delete(target.id);
    await f.manager.create({id:target.id,cwd:'/workspace'});
  } finally {held.release();await pending;}
  expect(await pending).toMatchObject({success:true,data:{cancelled:true}});
  expect(await f.controller.handle({type:'get_state'})).toMatchObject({data:{sessionId:f.session.id}});
  expect(observe).not.toHaveBeenCalled();
});

it.each(['session:activate','session:deactivate'] as const)('does not deliver held RPC %s to a replacement session or emit it on the wire',async event=>{
  const f=await setup(),observe=vi.fn(),entered=gate(),held=gate();
  await f.registry.load('activation',api=>api.on(event,observe));
  f.trust.mockImplementationOnce(async()=>{entered.release();await held.promise;return true;});
  const pending=f.controller.handle({type:'new_session'});
  try {
    await Promise.race([entered.promise,pending.then(()=>{throw Error('Activation did not reach authorization.');})]);
    expect(await f.controller.handle({type:'switch_session',sessionPath:f.session.id})).toMatchObject({success:true});
  } finally {held.release();await pending;}
  const departed=f.manager.list().find(session=>session!==f.session)!;
  expect(observe).toHaveBeenCalledExactlyOnceWith(event==='session:activate'
    ? {sessionId:f.session.id,previousSessionId:departed.id,reason:'switch'}
    : {sessionId:departed.id,nextSessionId:f.session.id,reason:'switch'});
  expect(f.records.some(record=>record.type===event)).toBe(false);
  expect(await f.controller.handle({type:'switch_session',sessionPath:f.session.id})).toMatchObject({success:true});
  expect(observe).toHaveBeenCalledTimes(1);
});

it('navigates the actual RPC active ancestry, retires parked context and excludes abandoned history from the next model call',async()=>{
  const f=await setup(),results:string[]=[];
  for(const message of ['TREE_ROOT','TREE_ABANDONED']){await f.controller.handle({type:'prompt',message});await f.controller.drain();}
  const root=f.session.messages.find(message=>message.content==='TREE_ROOT')!.id;
  await f.command({kind:'custom',type:'tree:discard',content:'TREE_PARKED',delivery:'nextTurn'});
  const chat=vi.spyOn(f.provider,'chat');
  await f.registry.load('tree',api=>api.registerCommand('tree',{description:'Owned active ancestry',handler:async(_args,ctx)=>{const control=ctx.hostControl!.session!;const result=await control.apply({kind:'navigate',entryId:root});results.push(result.status);if(result.status==='accepted')expect((await control.apply({kind:'new'})).status).toBe('cancelled');}}));
  const before=f.session.activeLeafId;f.trust.mockResolvedValueOnce(true).mockResolvedValueOnce(true).mockResolvedValueOnce(false);
  await f.controller.handle({type:'prompt',message:'/tree'});expect(results).toEqual(['refused']);expect(f.session.activeLeafId).toBe(before);
  expect(await f.controller.handle({type:'prompt',message:'/tree'})).toMatchObject({success:true});expect(results).toEqual(['refused','accepted']);expect(f.session.activeLeafId).toBe(root);expect(chat).not.toHaveBeenCalled();
  await f.controller.handle({type:'prompt',message:'TREE_AFTER'});await f.controller.drain();
  expect(f.calls.at(-1)).toContain('TREE_ROOT');expect(f.calls.at(-1)).toContain('TREE_AFTER');expect(f.calls.at(-1)).not.toContain('TREE_ABANDONED');expect(f.calls.at(-1)).not.toContain('TREE_PARKED');
  expect(JSON.stringify(await f.manager.getRawEntries(f.session.id))).toContain('TREE_ABANDONED');
});

it('forks before an exact RPC user entry, returns inert text and keeps abandoned durable history',async()=>{
 const f=await setup(),results:Array<any>=[];let old!:ExtensionHostControl;
 for(const message of ['FORK_ROOT','FORK_SELECTED','FORK_ABANDONED']){await f.controller.handle({type:'prompt',message});await f.controller.drain();}
 const selected=f.session.messages.find(message=>message.content==='FORK_SELECTED')!,before=f.session.activeLeafId;
 await f.command({kind:'custom',type:'fork:discard',content:'FORK_PARKED',delivery:'nextTurn'});
 await f.registry.load('fork',api=>api.registerCommand('owned-fork',{description:'Fork before',handler:async(_args,ctx)=>{old=ctx.hostControl!;results.push(await old.session!.apply({kind:'forkBefore',entryId:selected.id}));}}));
 f.trust.mockResolvedValueOnce(true).mockResolvedValueOnce(true).mockResolvedValueOnce(false);
 await f.controller.handle({type:'prompt',message:'/owned-fork'});expect(results.at(-1).status).toBe('refused');expect(f.session.activeLeafId).toBe(before);
 await f.controller.handle({type:'prompt',message:'/owned-fork'});expect(results.at(-1)).toEqual({status:'accepted',sessionId:f.session.id,text:'FORK_SELECTED'});expect((await old.session!.apply({kind:'new'})).status).toBe('cancelled');
 expect(f.calls).toHaveLength(3);await f.controller.handle({type:'prompt',message:'FORK_AFTER'});await f.controller.drain();
 expect(f.calls.at(-1)).toContain('FORK_ROOT');for(const text of ['FORK_SELECTED','FORK_ABANDONED','FORK_PARKED'])expect(f.calls.at(-1)).not.toContain(text);
 expect(JSON.stringify(await f.manager.getRawEntries(f.session.id))).toContain('FORK_ABANDONED');
});

it.each([{kind:'forkBefore',mode:'veto'},{kind:'forkBefore',mode:'withdraw'},{kind:'fork',mode:'veto'},{kind:'fork',mode:'withdraw'}] as const)('retires $kind $mode without late storage or source selection',async({kind,mode})=>{
 const f=await setup(),entered=gate(),held=gate(),results:string[]=[];await f.controller.handle({type:'prompt',message:'FORK_PENDING'});await f.controller.drain();const target=f.session.messages.find(message=>message.role==='user')!.id,before=f.session.activeLeafId;
 await f.registry.load('fork-pending',api=>api.registerCommand('fork-pending',{description:'Pending fork',handler:async(_args,ctx)=>{results.push((await ctx.hostControl!.session!.apply({kind,entryId:target})).status);}}));
 await f.registry.load('fork-hook',api=>{api.before('before:session:branch',async event=>{if(event.operation!==(kind==='fork'?'fork':'branch-before'))return;if(mode==='veto')return false;entered.release();await held.promise;});});
 const pending=f.controller.handle({type:'prompt',message:'/fork-pending'});if(mode==='withdraw'){await entered.promise;await f.registry.unload('fork-pending');}await pending;expect(results).toEqual([mode==='veto'?'refused':'cancelled']);held.release();await f.controller.handle({type:'get_state'});expect(f.session.activeLeafId).toBe(before);expect(f.calls).toHaveLength(1);
});

it('selects an independent user-entry prefix fork, preserves its source and sends the next RPC prompt only to the copy',async()=>{
 const f=await setup(),results:Array<any>=[];for(const message of ['COPY_ROOT','COPY_SELECTED','COPY_ABANDONED']){await f.controller.handle({type:'prompt',message});await f.controller.drain();}
 const selected=f.session.messages.find(message=>message.content==='COPY_SELECTED')!,before=JSON.stringify(f.session.messages),sourceIds=f.session.messages.map(message=>message.id);
 await f.registry.load('copy-fork',api=>api.registerCommand('copy-fork',{description:'Independent entry fork',handler:async(_args,ctx)=>{const control=ctx.hostControl!.session!,result=await control.apply({kind:'fork',entryId:selected.id});results.push(result);expect((await control.apply({kind:'new'})).status).toBe('cancelled');}}));
 await f.controller.handle({type:'prompt',message:'/copy-fork'});const result=results.at(-1);expect(result).toMatchObject({status:'accepted',text:'COPY_SELECTED'});expect(result.sessionId).not.toBe(f.session.id);expect(await f.controller.handle({type:'get_state'})).toMatchObject({data:{sessionId:result.sessionId}});
 const copy=f.manager.get(result.sessionId)!;expect(copy.messages.map(message=>message.content)).toContain('COPY_ROOT');expect(copy.messages.every(message=>sourceIds.includes(message.id))).toBe(true);expect(JSON.stringify(copy.messages)).not.toContain('COPY_SELECTED');expect(f.calls).toHaveLength(3);
 await f.controller.handle({type:'prompt',message:'COPY_AFTER'});await f.controller.drain();expect(f.calls.at(-1)).toContain('COPY_ROOT');expect(f.calls.at(-1)).toContain('COPY_AFTER');expect(f.calls.at(-1)).not.toContain('COPY_SELECTED');expect(f.calls.at(-1)).not.toContain('COPY_ABANDONED');expect(JSON.stringify(f.session.messages)).toBe(before);
});

it('refuses executable reload in RPC without manufacturing a loader or model turn',async()=>{
 const f=await setup(),results:string[]=[],reload=vi.spyOn(f.registry,'reload');
 await f.registry.load('reload-refusal',api=>api.registerCommand('owned-reload',{description:'No implicit executable loader',handler:async(_args,ctx)=>{results.push((await ctx.hostControl!.session!.apply({kind:'reload'})).status);}}));
 await f.controller.handle({type:'prompt',message:'/owned-reload'});expect(results).toEqual(['refused']);expect(reload).not.toHaveBeenCalled();expect(f.calls).toEqual([]);
});

it('vetoes owned clone before storage, then activates an independent native copy for the next RPC prompt',async()=>{
  const f=await setup(),results:Array<{status:string;sessionId?:string}>=[];
  await f.controller.handle({type:'prompt',message:'CLONE_SOURCE'});await f.controller.drain();
  const ids=f.session.messages.map(message=>message.id);
  await f.command({kind:'custom',type:'clone:discard',content:'CLONE_PARKED',delivery:'nextTurn'});
  await f.registry.load('cloning',api=>{api.registerCommand('cloning',{description:'Clone active session',handler:async(_args,ctx)=>{const control=ctx.hostControl!.session!;const result=await control.apply({kind:'clone'});results.push(result);if(result.status==='accepted')expect((await control.apply({kind:'new'})).status).toBe('cancelled');}});});
  await f.registry.load('veto',api=>{api.before('before:session:branch',event=>event.operation==='clone'?false:undefined);});
  await f.controller.handle({type:'prompt',message:'/cloning'});expect(results.at(-1)?.status).toBe('refused');expect(f.manager.list()).toHaveLength(1);
  expect(await f.controller.handle({type:'get_state'})).toMatchObject({data:{sessionId:f.session.id}});await f.registry.unload('veto');
  await f.controller.handle({type:'prompt',message:'/cloning'});const result=results.at(-1)!;expect(result.status).toBe('accepted');expect(result.sessionId).not.toBe(f.session.id);
  const child=f.manager.get(result.sessionId!)!;expect(child.messages.map(message=>message.content)).toEqual(f.session.messages.map(message=>message.content));expect(child.messages.every(message=>!ids.includes(message.id))).toBe(true);
  expect(await f.controller.handle({type:'get_state'})).toMatchObject({data:{sessionId:child.id}});
  await f.controller.handle({type:'prompt',message:'CLONE_CHILD_ONLY'});await f.controller.drain();expect(f.calls.at(-1)).toContain('CLONE_SOURCE');expect(f.calls.at(-1)).not.toContain('CLONE_PARKED');expect(child.messages.some(message=>message.content==='CLONE_CHILD_ONLY')).toBe(true);expect(f.session.messages.some(message=>message.content==='CLONE_CHILD_ONLY')).toBe(false);
});
it('withdraws an owned clone during an ignored branch hook without late storage or current-session publication',async()=>{
  const f=await setup(),held=gate(),entered=gate(),results:string[]=[];
  await f.controller.handle({type:'prompt',message:'CLONE_SOURCE'});await f.controller.drain();
  await f.registry.load('cloning',api=>{api.registerCommand('cloning',{description:'Pending clone',handler:async(_args,ctx)=>{results.push((await ctx.hostControl!.session!.apply({kind:'clone'})).status);}});});
  await f.registry.load('delay',api=>{api.before('before:session:branch',async()=>{entered.release();await held.promise;});});
  const pending=f.controller.handle({type:'prompt',message:'/cloning'});await entered.promise;await f.registry.unload('cloning');await pending;
  expect(results).toEqual(['cancelled']);expect(f.manager.list()).toHaveLength(1);expect(await f.controller.handle({type:'get_state'})).toMatchObject({data:{sessionId:f.session.id}});
  held.release();await new Promise(resolve=>setImmediate(resolve));expect(f.manager.list()).toHaveLength(1);expect(await f.controller.handle({type:'new_session'})).toMatchObject({success:true});
});

it('runs owned summary-bearing tree navigation and manual compaction through the native model and persistence paths',async()=>{
  const f=await setup(),results:string[]=[],observed=vi.fn(),failure=vi.fn();
  for(const message of ['SUMMARY_ROOT','SUMMARY_ABANDONED']){await f.controller.handle({type:'prompt',message});await f.controller.drain();}
  const root=f.session.messages.find(message=>message.content==='SUMMARY_ROOT')!.id;
  const chat=vi.spyOn(f.provider,'chat').mockResolvedValue({content:'OWNED_BRANCH_SUMMARY',usage:{promptTokens:2,completionTokens:1,totalTokens:3}});
  await f.registry.load('summaries',api=>{api.on('compaction:end',observed);api.on('compaction:error',failure);api.registerCommand('summaries',{description:'Owned native summaries',handler:async(args,ctx)=>{const action=args==='compact'?{kind:'compact' as const,instructions:'Preserve facts'}:{kind:'navigate' as const,entryId:root,summarize:true,instructions:'Preserve decisions'};results.push((await ctx.hostControl!.session!.apply(action)).status);}});});
  await f.controller.handle({type:'prompt',message:'/summaries tree'});expect(results).toEqual(['accepted']);expect(chat).toHaveBeenCalledTimes(1);expect(chat.mock.calls[0][1]).toMatchObject({tools:[],sessionId:f.session.id,signal:expect.any(AbortSignal)});
  expect((await f.manager.getRawEntries(f.session.id)).some(entry=>entry.type==='branch_summary'&&entry.summary==='OWNED_BRANCH_SUMMARY')).toBe(true);
  await f.controller.handle({type:'prompt',message:'SUMMARY_AFTER'});await f.controller.drain();expect(f.calls.at(-1)).toContain('OWNED_BRANCH_SUMMARY');expect(f.calls.at(-1)).not.toContain('SUMMARY_ABANDONED');
  chat.mockResolvedValue({content:'OWNED_COMPACTION_SUMMARY',usage:{promptTokens:2,completionTokens:1,totalTokens:3}});
  await f.controller.handle({type:'prompt',message:'/summaries compact'});expect(results).toEqual(['accepted','accepted']);expect(f.session.metadata?.compactionSummary).toBe('OWNED_COMPACTION_SUMMARY');
  expect(f.records.filter(record=>record.type==='compaction_end'&&!record.errorMessage)).toHaveLength(1);
  expect(observed).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({sessionId:f.session.id,automatic:false,summaryLength:'OWNED_COMPACTION_SUMMARY'.length}));
  await f.controller.handle({type:'prompt',message:'COMPACTION_AFTER'});await f.controller.drain();expect(f.calls.at(-1)).toContain('OWNED_COMPACTION_SUMMARY');
  await f.manager.addMessage(f.session.id,{role:'user',content:'More compactable context'});await f.manager.addMessage(f.session.id,{role:'assistant',content:'More answer'});
  const before=chat.mock.calls.length;chat.mockRejectedValue(new ExtensionProviderTransportError());await f.controller.handle({type:'prompt',message:'/summaries compact'});expect(results.at(-1)).toBe('failed');expect(chat.mock.calls.length).toBe(before+1);expect(f.session.metadata?.compactionSummary).toBe('OWNED_COMPACTION_SUMMARY');
  expect(failure).toHaveBeenCalledExactlyOnceWith({sessionId:f.session.id,automatic:false,cancelled:false,error:'Compaction failed'});
  expect(f.records.filter(record=>record.type==='compaction_end'&&record.errorMessage)).toHaveLength(1);
});

it('refuses foreign-workspace command navigation and withdraws pending scope authority on operator abort', async () => {
  const f=await setup(),results:string[]=[],foreign=await f.manager.create({cwd:'/foreign'});
  await f.registry.load('navigation',api=>api.registerCommand('navigate',{description:'Navigation guard',handler:async(args,ctx)=>{const result=await ctx.hostControl!.session!.apply(JSON.parse(args));results.push(result.status);return result.status;}}));
  await f.controller.handle({type:'prompt',message:'/navigate '+JSON.stringify({kind:'switch',sessionId:foreign.id})});
  expect(results.at(-1)).toBe('refused');expect(await f.controller.handle({type:'get_state'})).toMatchObject({data:{sessionId:f.session.id}});
  f.setTrusted(false);await f.controller.handle({type:'prompt',message:'/navigate {"kind":"new"}'});expect(results.at(-1)).toBe('refused');
  f.setTrusted(true);const held=gate(),entered=gate();f.trust.mockImplementationOnce(async()=>{entered.release();await held.promise;return true;});
  const pending=f.controller.handle({type:'prompt',message:'/navigate {"kind":"new"}'});await entered.promise;await f.controller.handle({type:'abort'});
  await pending;expect(results.at(-1)).toBe('cancelled');held.release();expect(f.calls).toEqual([]);
  expect(await f.controller.handle({type:'get_state'})).toMatchObject({data:{sessionId:f.session.id}});
});

it('releases withdrawn command navigation while ignored target trust and accepted storage finish late',async()=>{
  const f=await setup(),held=gate(),entered=gate(),results:string[]=[];
  f.trust.mockResolvedValueOnce(true).mockResolvedValueOnce(true).mockImplementationOnce(async()=>{entered.release();await held.promise;return true;});
  await f.registry.load('navigation',api=>api.registerCommand('navigate',{description:'Withdraw navigation',handler:async(_args,ctx)=>{const result=await ctx.hostControl!.session!.apply({kind:'new'});results.push(result.status);}}));
  const pending=f.controller.handle({type:'prompt',message:'/navigate'});await entered.promise;
  expect(f.manager.list()).toHaveLength(2);await f.registry.unload('navigation');await pending;expect(results).toEqual(['cancelled']);
  expect(await f.controller.handle({type:'get_state'})).toMatchObject({data:{sessionId:f.session.id}});
  expect(await f.controller.handle({type:'new_session'})).toMatchObject({success:true});
  const current=await f.controller.handle({type:'get_state'});held.release();await new Promise(resolve=>setImmediate(resolve));
  expect(await f.controller.handle({type:'get_state'})).toEqual(current);expect(f.manager.list()).toHaveLength(3);expect(f.calls).toEqual([]);
});

it('handles native RPC input before model validation, journal append or agent lifecycle',async()=>{
  const f=await setup(),validate=vi.spyOn(f.provider,'validateConfig'),normalized=vi.fn();
  await f.registry.load('input',api=>{
    api.before('before:agent',normalized);
    api.before('before:input',async event=>{expect(event.source).toBe('rpc');expect(event.input.content).toBe('HANDLE_ONLY');expect(event.context.hostControl?.scope.sessionId).toBe(f.session.id);return{handled:true};});
  });
  expect(await f.controller.handle({type:'prompt',message:'HANDLE_ONLY'})).toMatchObject({success:true,data:{disposition:'handled'}});
  expect(f.calls).toEqual([]);expect(f.session.messages).toEqual([]);expect(f.records.filter(record=>record.type==='agent_start')).toEqual([]);expect(validate).not.toHaveBeenCalled();expect(normalized).not.toHaveBeenCalled();
});
it('transforms RPC user input before actual execution and distinguishes extension-originated sends',async()=>{
  const f=await setup(),sources:string[]=[];
  await f.registry.load('input',api=>{api.before('before:input',event=>{sources.push(event.source);return{input:{content:event.source==='rpc'?'INPUT_REPLACED':'EXTENSION_REPLACED'}};});});
  expect((await f.controller.handle({type:'prompt',message:'ORIGINAL'}))?.success).toBe(true);await f.controller.drain();
  expect(f.session.messages.find(message=>message.role==='user')?.content).toBe('INPUT_REPLACED');expect(f.calls[0]).toContain('INPUT_REPLACED');expect(f.calls[0]).not.toContain('ORIGINAL');
  expect(await f.command({kind:'user',content:'EXTENSION_ORIGINAL'})).toBe('accepted');await f.controller.drain();
  expect(sources).toEqual(['rpc','extension']);expect(f.calls.at(-1)).toContain('EXTENSION_REPLACED');
});
it('withdraws pending RPC input handling on EOF before any journal or model admission',async()=>{
  const f=await setup(),hold=gate(),entered=gate();
  await f.registry.load('input',api=>{api.before('before:input',async()=>{entered.release();await hold.promise;return{input:{content:'LATE'}};});});
  const pending=f.controller.handle({type:'prompt',message:'WITHDRAW'});await entered.promise;f.controller.abortNavigation();await pending;hold.release();
  expect(f.calls).toEqual([]);expect(f.session.messages).toEqual([]);expect(f.records.filter(record=>record.type==='agent_start')).toEqual([]);
});

it('starts real idle user/custom runs, parks nextTurn and emits custom JSONL without synthetic users',async()=>{
  const f=await setup();expect(await f.command({kind:'custom',type:'review:quiet',content:'QUIET'})).toBe('accepted');expect(f.calls).toEqual([]);
  expect(await f.command({kind:'custom',type:'review:next',content:'NEXT',delivery:'nextTurn'})).toBe('accepted');expect(f.calls).toEqual([]);
  expect(await f.command({kind:'user',content:'USER'})).toBe('accepted');await f.controller.drain();expect(f.calls).toHaveLength(1);expect(f.calls[0]).toContain('QUIET');expect(f.calls[0]).toContain('NEXT');
  expect(await f.retained().send({kind:'user',content:'STALE'})).toEqual({status:'cancelled'});
  expect(await f.command({kind:'custom',type:'review:idle',content:'CUSTOM',triggerTurn:true})).toBe('accepted');await f.controller.drain();expect(f.calls).toHaveLength(2);
  expect(f.session.messages.filter(message=>message.role==='user').map(message=>message.content)).toEqual(['USER']);
  const ended=f.records.filter(record=>record.type==='message_end').map(record=>record.message);expect(ended.filter(message=>message.role==='user')).toHaveLength(1);
  expect(ended.filter(message=>message.role==='custom').map(message=>message.customType)).toEqual(['review:quiet','review:next','review:idle']);
});
it('reuses active steer/follow-up and quiet boundaries, then stops only the captured current run',async()=>{
  const f=await setup(),hold=gate(),entered=gate();let count=0;
  f.stream.mockImplementation(async(messages,_chunk,complete)=>{f.calls.push(JSON.stringify(messages));if(++count===1){entered.release();await hold.promise;}complete?.({content:'answer'});});
  expect((await f.controller.handle({type:'prompt',message:'INITIAL'}))?.success).toBe(true);await entered.promise;
  expect(await f.command({kind:'user',content:'UNSPECIFIED'})).toBe('refused');
  expect(await f.command({kind:'user',content:'STEER',delivery:'steer'})).toBe('accepted');
  expect(await f.command({kind:'custom',type:'review:follow',content:'FOLLOW',delivery:'followUp'})).toBe('accepted');
  expect(await f.command({kind:'custom',type:'review:quiet',content:'QUIET',triggerTurn:false})).toBe('accepted');hold.release();await f.controller.drain();
  expect(f.calls).toHaveLength(3);expect(f.calls[1]).toContain('QUIET');expect(f.calls[1]).toContain('STEER');expect(f.calls[2]).toContain('FOLLOW');
  expect(f.session.messages.filter(message=>message.role==='user').map(message=>message.content)).toEqual(['INITIAL','STEER']);
  const second=gate(),secondEntered=gate();f.stream.mockImplementation(async()=>{secondEntered.release();await second.promise;});
  await f.controller.handle({type:'prompt',message:'STOP_ME'});await secondEntered.promise;expect(await f.command('stop')).toBe('accepted');second.release();await f.controller.drain();
  expect(f.records.filter(record=>record.type==='agent_settled')).toHaveLength(2);
});
it('withdraws pending authorization on EOF and denies revoked trust without model work',async()=>{
  const f=await setup();f.setTrusted(false);expect(await f.command({kind:'user',content:'DENIED'})).toBe('refused');expect(f.calls).toEqual([]);
  f.setTrusted(true);const auth=gate(),entered=gate();f.trust.mockImplementationOnce(async()=>{entered.release();await auth.promise;return true;});
  const pending=f.command({kind:'user',content:'LATE'});await entered.promise;f.controller.abortNavigation();expect(await pending).toBe('cancelled');auth.release();expect(f.calls).toEqual([]);expect(f.session.messages).toEqual([]);
});
it('withdraws pending idle authority on operator abort without closing the RPC controller',async()=>{
  const f=await setup(),auth=gate(),entered=gate();f.trust.mockImplementationOnce(async()=>{entered.release();await auth.promise;return true;});
  const pending=f.command({kind:'user',content:'NOT_ADMITTED'});await entered.promise;await f.controller.handle({type:'abort'});auth.release();expect(await pending).toBe('cancelled');
  expect(f.calls).toEqual([]);expect(await f.command({kind:'user',content:'FRESH'})).toBe('accepted');await f.controller.drain();expect(f.calls).toHaveLength(1);
});
it('never stops a replacement run after asynchronous authorization',async()=>{
  const f=await setup(),first=gate(),firstEntered=gate(),second=gate(),secondEntered=gate();let count=0;
  f.stream.mockImplementation(async(_messages,_chunk,complete)=>{if(++count===1){firstEntered.release();await first.promise;}else{secondEntered.release();await second.promise;}complete?.({content:'done'});});
  await f.controller.handle({type:'prompt',message:'FIRST'});await firstEntered.promise;
  const auth=gate(),authEntered=gate();f.trust.mockImplementationOnce(async()=>{authEntered.release();await auth.promise;return true;});
  const stopping=f.command('stop');await authEntered.promise;first.release();await f.controller.drain();
  await f.controller.handle({type:'prompt',message:'SECOND'});await secondEntered.promise;auth.release();expect(await stopping).toBe('refused');
  expect(f.records.filter(record=>record.type==='agent_settled')).toHaveLength(1);second.release();await f.controller.drain();expect(f.records.filter(record=>record.type==='agent_settled')).toHaveLength(2);
});
it('keeps nextTurn bounded and withdraws it on session navigation',async()=>{
  const f=await setup();for(let index=0;index<100;index++)expect(await f.command({kind:'custom',type:'review:next',content:'OLD_NEXT',delivery:'nextTurn'})).toBe('accepted');
  expect(await f.command({kind:'custom',type:'review:next',content:'overflow',delivery:'nextTurn'})).toBe('refused');
  expect((await f.controller.handle({type:'new_session'}))?.success).toBe(true);expect(await f.command({kind:'user',content:'NEW'})).toBe('accepted');await f.controller.drain();expect(f.calls[0]).not.toContain('OLD_NEXT');
});
it('admits explicit scoped MCP refresh without a provider turn and withdraws stale command handles',async()=>{
  const f=await setup(),refresh=vi.fn(async()=>true),statuses:string[]=[];let retained!:ExtensionHostControl;
  f.context.refreshMcp=refresh;
  await f.registry.load('refresh',api=>api.registerCommand('refresh-mcp',{description:'Explicit MCP admission',handler:async(_args,context)=>{retained=context.hostControl!;statuses.push((await retained.refreshMcp!()).status);}}));
  const invoke=()=>f.controller.handle({type:'prompt',message:'/refresh-mcp'});
  expect((await invoke())?.success).toBe(true);expect(statuses).toEqual(['accepted']);expect(refresh).toHaveBeenCalledWith(f.session.id,expect.any(AbortSignal));expect(f.calls).toEqual([]);expect(f.session.messages).toEqual([]);expect(await retained.refreshMcp!()).toEqual({status:'cancelled'});
  f.setTrusted(false);await invoke();expect(statuses.at(-1)).toBe('refused');expect(refresh).toHaveBeenCalledOnce();
  f.setTrusted(true);const auth=gate(),entered=gate();f.trust.mockImplementationOnce(async()=>{entered.release();await auth.promise;return true;});const pending=invoke();await entered.promise;f.controller.abortNavigation();auth.release();await pending;expect(statuses.at(-1)).toBe('cancelled');expect(refresh).toHaveBeenCalledOnce();
});

it('keeps idle deferred availability distinct from active declarations without preparing or billing',async()=>{
  const f=await setup();f.context.availableToolNames=()=>['admitted_deferred'];let result:unknown;
  await f.registry.load('idle-selection',api=>api.registerCommand('selection-idle',{description:'Passive state',handler:async(_args,ctx)=>{result=await ctx.hostControl!.selection!.read();}}));
  expect((await f.controller.handle({type:'prompt',message:'/selection-idle'}))?.success).toBe(true);
  expect(result).toMatchObject({status:'accepted',state:{availableTools:['admitted_deferred'],activeTools:[]}});expect(f.calls).toEqual([]);expect(f.session.messages).toEqual([]);
});

it('does not notify on an unchanged or withdrawn native RPC model selection', async () => {
  const f = await setup(), entered = gate(), held = gate(), observe = vi.fn();
  const next = new MockProvider({type:'mock',model:'o3'});
  f.context.providers = new Map([['mock', f.provider], ['openai', next]]);
  vi.spyOn(next,'getPublishedModels').mockReturnValue([getPublishedModelMetadata('openai','o3')!]);
  await f.registry.load('selection-observer', api => api.on('selection:model', observe));
  const target = await f.manager.create({cwd:'/workspace'});
  expect(await f.controller.handle({type:'set_model',provider:'mock',modelId:'mock-model'})).toMatchObject({success:true});
  expect(observe).not.toHaveBeenCalled();
  f.trust.mockImplementationOnce(async () => { entered.release(); await held.promise; return true; });
  const pending = f.controller.handle({type:'set_model',provider:'openai',modelId:'o3'});
  try {
    await Promise.race([entered.promise, pending.then(() => { throw Error('Selection did not reach observation admission.'); })]);
    expect(f.session.model).toBe('o3');
    expect(await f.controller.handle({type:'switch_session',sessionPath:target.id})).toMatchObject({success:true});
  } finally { held.release(); await pending; }
  expect(await pending).toMatchObject({success:true});
  expect(observe).not.toHaveBeenCalled();
  expect(f.calls).toEqual([]);
});

it('applies owned model/thinking/tool selection to the next physical turn without changing defaults',async()=>{
  const f=await setup(),next=new MockProvider({type:'mock',model:'o3'});let retained!:ExtensionHostSelection;
  f.context.providers=new Map([['mock',f.provider],['openai',next]]);
  const limits=(maxWidth:number)=>({images:{resize:{maxWidth,maxHeight:maxWidth,maxBytes:4718592,jpegQuality:80}}});
  vi.spyOn(f.provider,'getPublishedModels').mockReturnValue([{id:'mock-model',name:'Wide',capabilities:{imageInput:true,reasoning:false,toolCalls:true},inputLimits:limits(64)}]);
  vi.spyOn(next,'getPublishedModels').mockReturnValue([{...getPublishedModelMetadata('openai','o3')!,inputLimits:limits(16)}]);
  const entered=gate(),hold=gate(),widths:number[][]=[];
  const images=(size:number)=>[{type:'image',mimeType:'image/png',data:modelImagePng(size,size/2).toString('base64')}];
  const width=(message:Message)=>{const block=message.blocks!.find(block=>block.type==='image')!;return block.type==='image'?Buffer.from(block.url.split(',')[1],'base64').readUInt32BE(16):0;};
  const modelChanged = vi.fn(event => { expect(Object.isFrozen(event)).toBe(true); expect(f.session.model).toBe(event.model); });
  const thinkingChanged = vi.fn(event => { expect(Object.isFrozen(event)).toBe(true); expect(f.session.thinking).toBe(event.level); });
  await f.registry.load('selection-tools',api=>{
    api.on('selection:model',modelChanged);
    api.on('selection:thinking',thinkingChanged);
    api.registerTool({name:'kept',description:'Kept declaration',execute:()=>({content:'kept'})});
    api.registerTool({name:'hidden',description:'Not admitted by host',execute:()=>({content:'hidden'})});
    api.registerTool({name:'select_tool',description:'Select next request',execute:async(_args,ctx)=>{
      retained=ctx.hostControl!.selection!;expect((await retained.read()).status).toBe('accepted');
      expect(await retained.apply({kind:'model',provider:'openai',model:'o3'})).toEqual({status:'accepted'});
      expect(await retained.apply({kind:'thinking',level:'max'})).toEqual({status:'accepted'});
      expect(await retained.apply({kind:'tools',names:['kept','missing','hidden']})).toEqual({status:'accepted'});
      return{content:'selected'};
    }});
  });
  f.context.tools=f.registry.getTools().filter(tool=>['select_tool','kept'].includes(tool.name)).map(tool=>({name:tool.name,description:tool.description,parameters:tool.parameters??{type:'object',properties:{}}}));
  f.stream.mockImplementation(async(_messages,_chunk,complete)=>{entered.release();await hold.promise;complete?.({content:'',toolCalls:[{id:'choose',name:'select_tool',input:{}}]});});
  const physical=vi.spyOn(next,'streamChat').mockImplementation(async(messages,_chunk,complete,_error,options)=>{
    widths.push(messages.filter(message=>message.role==='user').map(width));
    expect(options?.model).toBe('o3');expect(options?.thinking).toBe('high');expect(options?.tools?.map(tool=>tool.name)).toEqual(['kept']);complete?.({content:'selected answer'});
  });
  expect((await f.controller.handle({type:'prompt',message:'FIRST',images:images(320)}))?.success).toBe(true);await entered.promise;
  expect((await f.controller.handle({type:'follow_up',message:'QUEUED_IMAGE',images:images(480)}))?.success).toBe(true);hold.release();
  await f.controller.drain();expect(physical,JSON.stringify(f.records)).toHaveBeenCalledTimes(2);expect(widths).toEqual([[64],[64,16]]);
  const users=f.session.messages.filter(message=>message.role==='user');expect(users.map(width)).toEqual([64,16]);
  expect(f.session.model).toBe('o3');expect(f.session.thinking).toBe('high');expect(f.context.model).toBe('mock-model');
  expect(modelChanged).toHaveBeenCalledExactlyOnceWith({sessionId:f.session.id,provider:'openai',model:'o3',previousProvider:'mock',previousModel:'mock-model'});
  expect(thinkingChanged.mock.calls.map(([event])=>event)).toEqual([
    {sessionId:f.session.id,level:'low',previousLevel:'off'},
    {sessionId:f.session.id,level:'high',previousLevel:'low'},
  ]);
  expect(f.records.filter(record=>record.type==='thinking_level_changed').map(record=>record.level)).toEqual(['low','high']);
  expect(f.records.some(record=>record.type==='selection:model'||record.type==='selection:thinking')).toBe(false);
  expect(await retained.apply({kind:'tools',names:[]})).toEqual({status:'cancelled'});
});
it('denies unconfigured model selection and retires command selection handles',async()=>{
  const f=await setup(),unconfigured=new MockProvider({type:'mock',model:'mock-model-2'});vi.spyOn(unconfigured,'validateConfig').mockReturnValue(false);
  f.context.providers=new Map([['mock',f.provider],['unconfigured',unconfigured]]);let retained!:ExtensionHostSelection;
  await f.registry.load('selection-command',api=>api.registerCommand('choose',{description:'Choose',handler:async(_args,ctx)=>{
    retained=ctx.hostControl!.selection!;expect(await retained.apply({kind:'model',provider:'unconfigured',model:'mock-model-2'})).toEqual({status:'refused'});
    const state=await retained.read();expect(state.status).toBe('accepted');if(state.status==='accepted')expect(state.state.provider).toBe('mock');return'checked';
  }}));
  expect((await f.controller.handle({type:'prompt',message:'/choose'}))?.success).toBe(true);expect(await retained.read()).toEqual({status:'cancelled'});expect(f.calls).toEqual([]);
});
it('gives model tools the actual owned send and stop capabilities',async()=>{
  const f=await setup();f.context.tools=undefined;
  await f.registry.load('tool-host',api=>{
    api.registerTool({name:'host_tool',description:'Owned model send',execute:async(_args,ctx)=>({content:(await ctx.hostControl!.send({kind:'custom',type:'review:tool',content:'TOOL_CONTEXT',triggerTurn:false})).status})});
    api.registerTool({name:'stop_tool',description:'Owned model stop',execute:async(_args,ctx)=>({content:(await ctx.hostControl!.stop()).status})});
  });
  for(const name of ['host_tool','stop_tool']) {
    let count=0;f.stream.mockImplementation(async(messages,_chunk,complete)=>{if(++count===1)complete?.({content:'',toolCalls:[{id:'host-call',name,input:{}}]});else{expect(JSON.stringify(messages)).toContain('TOOL_CONTEXT');complete?.({content:'done'});}});
    expect((await f.controller.handle({type:'prompt',message:'Model tool control'}))?.success).toBe(true);await f.controller.drain();expect(count).toBe(name==='host_tool'?2:1);
  }
});
