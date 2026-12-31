import { afterEach, expect, it, vi } from 'vitest';
import { AgentRuntime, ExtensionRegistry, MockProvider, SessionManager, McpSessionHost,type ExtensionMarkdownEvent } from '../index.js';

const runtimes:AgentRuntime[]=[], releases:Array<()=>void>=[];
function gate(){let release!:()=>void;const promise=new Promise<void>(resolve=>{release=resolve;});releases.push(release);return{promise,release};}
afterEach(async()=>{releases.splice(0).forEach(release=>release());for(const runtime of runtimes.splice(0)){for(const run of runtime.listRunning()){try{runtime.stop(run.id);}catch{}await runtime.wait(run.id);}runtime.closeTerminalComponentHost();}});
async function setup(enableMarkdownDisplay=false,terminalComponents=false){
  const sessionManager=new SessionManager(),session=await sessionManager.create({cwd:'/workspace'}),extensionRegistry=new ExtensionRegistry();
  const provider=new MockProvider({type:'mock'}),calls:string[]=[];let trusted=true;
  const stream=vi.spyOn(provider,'streamChat').mockImplementation(async(messages,_chunk,complete)=>{calls.push(JSON.stringify(messages));complete?.({content:'answer',usage:{promptTokens:1,completionTokens:1,totalTokens:2}});});
  const trust=vi.fn(async()=>trusted),policy=vi.fn(async()=>({provider:'mock',maxRetries:0}));
  const runtime=new AgentRuntime({sessionManager,extensionRegistry,enableMarkdownDisplay,terminalComponents,resolveProvider:()=>provider,isProjectTrusted:trust,
    resolveHostControlCwd:async cwd=>cwd,resolveHostControlRequest:policy});runtimes.push(runtime);
  return{runtime,sessionManager,session,extensionRegistry,provider,calls,stream,trust,policy,setTrusted:(value:boolean)=>{trusted=value;},control:runtime.createHostControl(session.id)!};
}
it('exposes external usage only to an explicit idle command, not the turn context',async()=>{
 const f=await setup(),entered=gate(),release=gate();
 f.stream.mockImplementationOnce(async(_messages,_chunk,complete)=>{
   entered.release();await release.promise;complete?.({content:'answer'});
 });
 expect(f.control.recordExternalUsage).toBeUndefined();
 const controller=new AbortController();
 const command=f.runtime.captureHostControl(controller.signal,f.session,true)(f.session.id)!;
 const run=await f.runtime.start({sessionId:f.session.id,cwd:'/workspace',provider:'mock',input:'start'});
 await entered.promise;
 const receipt={id:'independent',usage:{costUsd:0.25}};
 expect(await command.recordExternalUsage!(receipt)).toEqual({status:'refused'});
 expect(f.sessionManager.getRecordedExternalUsage(f.session.id)).toBeUndefined();
 release.release();await f.runtime.wait(run.id);
 expect(await command.recordExternalUsage!(receipt)).toEqual({status:'accepted'});
 controller.abort();
 expect(await command.recordExternalUsage!({...receipt,id:'too-late'})).toEqual({status:'cancelled'});
 expect(f.sessionManager.getRecordedExternalUsage(f.session.id)).toEqual({costUsd:0.25});
});

it.each([false,true])('composes accepted Markdown caches only when explicitly enabled (%s), without rewriting model history',async enabled=>{
 const f=await setup(enabled),renderer=vi.fn((event:ExtensionMarkdownEvent)=>'DISPLAY_ONLY '+event.text);await f.extensionRegistry.load('markdown',api=>{api.registerMarkdownRenderer(renderer);});
 const run=await f.runtime.start({sessionId:f.session.id,cwd:'/workspace',provider:'mock',input:'original'});expect((await f.runtime.wait(run.id))?.phase).toBe('completed');expect(renderer).toHaveBeenCalledTimes(enabled?1:0);const before=[renderer.mock.calls.length,f.trust.mock.calls.length,f.policy.mock.calls.length,f.calls.length],snapshot=f.runtime.snapshot(f.session.id);f.runtime.snapshot(f.session.id);expect([renderer.mock.calls.length,f.trust.mock.calls.length,f.policy.mock.calls.length,f.calls.length]).toEqual(before);
 if(enabled)expect(snapshot.markdown).toMatchObject({cwd:'/workspace',revision:expect.any(String),items:[{messageId:f.session.messages.at(-1)!.id,text:'DISPLAY_ONLY answer'}]});else expect(snapshot.markdown).toBeUndefined();
 expect(JSON.stringify(await f.sessionManager.getRawEntries(f.session.id))).not.toContain('DISPLAY_ONLY');const next=await f.runtime.start({sessionId:f.session.id,cwd:'/workspace',provider:'mock',input:'next'});await f.runtime.wait(next.id);expect(f.calls.at(-1)).not.toContain('DISPLAY_ONLY');
 const revision=f.runtime.snapshot(f.session.id).markdown?.revision;await f.extensionRegistry.unload('markdown');if(enabled){expect(f.runtime.snapshot(f.session.id).markdown?.items).toEqual([]);expect(f.runtime.snapshot(f.session.id).markdown?.revision).not.toBe(revision);expect(f.runtime.journal.replay(f.session.id).events.some(event=>event.type==='extension.presentation')).toBe(true);}
});
it('retires only the addressed session controls, queued work and display on executable replacement',async()=>{
 const f=await setup(true,true),peer=await f.sessionManager.create({cwd:'/workspace'});
 await f.extensionRegistry.load('display',api=>{api.registerMarkdownRenderer(event=>'DISPLAY '+event.text);});
 for(const session of [f.session,peer]){
   const run=await f.runtime.start({sessionId:session.id,cwd:'/workspace',provider:'mock',input:session.id});
   await f.runtime.wait(run.id);
 }
 const local=f.runtime.captureHostControl(undefined,f.session),foreign=f.runtime.captureHostControl(undefined,peer);
 const controls=[local(f.session.id)!,foreign(peer.id)!];
 for(const [index,control] of controls.entries())expect(await control.send({kind:'custom',type:'review:next',content:`queued-${index}`,delivery:'nextTurn'})).toEqual({status:'accepted'});
 const localUI=f.runtime.createTerminalComponentRequester(f.session.id),peerUI=f.runtime.createTerminalComponentRequester(peer.id);
 const factory=()=>({render:()=>['owned frame']});
 const localComponent=localUI(factory,{title:'local'}),peerComponent=peerUI(factory,{title:'peer'});
 await vi.waitFor(()=>{
   for (const session of [f.session,peer]) expect(f.runtime.snapshot(session.id).components?.[0]?.output).toBe('owned frame');
 });
 const peerSnapshot=f.runtime.snapshot(peer.id), localSnapshot=f.runtime.snapshot(f.session.id);
 expect(localSnapshot.markdown?.items).toHaveLength(1);expect(peerSnapshot.markdown?.items).toHaveLength(1);
 expect(f.runtime.retireSessionExtensionInteractions(f.session)).toBe(true);
 expect(await localComponent).toEqual({status:'cancelled'});
 expect(await localUI(factory,{title:'late'})).toEqual({status:'cancelled'});
 expect(await controls[0].activity!.read()).toEqual({status:'cancelled'});
 expect(local(f.session.id)).toBeUndefined();
 expect(f.runtime.snapshot(f.session.id).markdown?.items).toEqual([]);
 expect(f.runtime.snapshot(f.session.id).markdown?.revision).not.toBe(localSnapshot.markdown?.revision);
 expect(f.runtime.snapshot(peer.id)).toEqual(peerSnapshot);
 expect(await foreign(peer.id)!.activity!.read()).toMatchObject({status:'accepted',state:{nextTurn:1}});
 expect(await f.runtime.createHostControl(f.session.id)!.activity!.read()).toMatchObject({status:'accepted',state:{nextTurn:0}});
 f.runtime.cancelTerminalComponents(peer.id);
 expect(await peerComponent).toEqual({status:'cancelled'});
});
it('runs each session against its own registry and replaces only the addressed generation',async()=>{
 const f=await setup(true),peer=await f.sessionManager.create({cwd:'/workspace'});
 const isolated=new ExtensionRegistry({providerFactories:'local'}),replacement=new ExtensionRegistry({providerFactories:'local'});
 const inFlight=gate(),finish=gate();
 const contribute=(registry:ExtensionRegistry,tag:string)=>registry.load('same-extension',api=>{
   api.before('before:agent',event=>({input:`${tag}:${event.input}`}));
   api.registerTool({name:'proof',description:'Registry proof',execute:()=>({content:`tool:${tag}`})});
   api.registerMarkdownRenderer(event=>`${tag} display:${event.text}`);
 });
 await contribute(f.extensionRegistry,'shared');await contribute(isolated,'first');await contribute(replacement,'second');
 f.stream.mockImplementation(async(messages,_chunk,complete,_error,options)=>{
   if (messages.at(-1)?.content==='first:ask') { inFlight.release();await finish.promise; }
   expect(options?.tools?.some(tool=>tool.name==='proof')).toBe(true);
   complete?.(messages.at(-1)?.role==='tool'?{content:'answer'}:{content:'',toolCalls:[{id:crypto.randomUUID(),name:'proof',input:{}}]});
 });
 const prompt=async(session:typeof f.session,tag:string)=>{
   const run=await f.runtime.start({sessionId:session.id,cwd:'/workspace',provider:'mock',toolPreset:'full',input:'ask'});
   expect((await f.runtime.wait(run.id))?.phase).toBe('completed');
   expect(session.messages.findLast(row=>row.role==='user')?.content).toBe(`${tag}:ask`);
   expect(session.messages.findLast(row=>row.role==='tool')?.content).toBe(`tool:${tag}`);
   expect(f.runtime.snapshot(session.id).markdown?.items.find(item=>item.messageId===session.messages.at(-1)?.id)?.text).toBe(`${tag} display:answer`);
 };
 try {
   expect(f.runtime.bindSessionExtensionRegistry(f.session,isolated)).toBe(true);
   expect(f.runtime.bindSessionExtensionRegistry(peer,isolated)).toBe(false);
   const pending=prompt(f.session,'first');
   await Promise.race([inFlight.promise,pending]);
   expect(f.runtime.bindSessionExtensionRegistry(f.session,replacement)).toBe(false);
   finish.release();await pending;await prompt(peer,'shared');
   const peerSnapshot=f.runtime.snapshot(peer.id);
   expect(f.runtime.bindSessionExtensionRegistry(f.session,replacement)).toBe(true);
   await isolated.unloadAll();
   expect(f.runtime.snapshot(f.session.id).markdown?.items).toEqual([]);
   expect(f.runtime.snapshot(peer.id)).toEqual(peerSnapshot);
   await prompt(f.session,'second');
   expect(f.runtime.snapshot(peer.id)).toEqual(peerSnapshot);
   const localSnapshot=f.runtime.snapshot(f.session.id);
   await f.extensionRegistry.unload('same-extension');
   expect(f.runtime.snapshot(peer.id).markdown?.items).toEqual([]);
   expect(f.runtime.snapshot(f.session.id)).toEqual(localSnapshot);
 } finally {finish.release();await isolated.unloadAll();await replacement.unloadAll();await f.extensionRegistry.unloadAll();}
});
it('decorates only accepted runtime custom rows without changing the next physical request',async()=>{
 const f=await setup(true),render=vi.fn((e:{text:string})=>'DISPLAY '+e.text);await f.extensionRegistry.load('custom',api=>{api.registerMessageRenderer('note',render);});
 for(const message of [{content:'quiet',triggerTurn:false},{content:'next',delivery:'nextTurn' as const},{content:'initial',triggerTurn:true}])expect(await f.control.send({kind:'custom',type:'note',...message})).toEqual({status:'accepted'});
 await f.runtime.wait(f.runtime.getSessionRun(f.session.id)!.id);
 const rows=(await f.sessionManager.getRawEntries(f.session.id)).filter(row=>row.type==='custom_message');expect(rows.map(row=>row.content).sort()).toEqual(['initial','next','quiet']);
 for(const row of rows)expect(f.runtime.customDisplayText(f.session,row)).toBe('DISPLAY '+row.content);
 expect(render).toHaveBeenCalledTimes(3);expect(f.calls[0]).not.toContain('DISPLAY');expect(JSON.stringify(rows)).not.toContain('DISPLAY');await f.extensionRegistry.unload('custom');expect(f.runtime.customDisplayText(f.session,rows[0])).toBeUndefined();
});
it('withdraws the entire result decoration if fresh trust is lost inside the exact renderer',async()=>{
 const f=await setup(true),exact=vi.fn(()=>{f.setTrusted(false);return 'WITHDRAWN';});let first=true;
 f.stream.mockImplementation(async(_messages,_chunk,complete)=>{complete?.(first?{content:'',toolCalls:[{name:'work',id:'tool-call',input:{}}]}:{content:'end'});first=false;});
 await f.extensionRegistry.load('fold-trust',api=>{api.registerTool({name:'work',description:'Work',execute:()=>({content:'raw result'})});api.registerMarkdownRenderer(()=> 'GENERIC_STAGE');api.registerToolRenderer('work','result',exact);});
 const run=await f.runtime.start({sessionId:f.session.id,cwd:'/workspace',provider:'mock',input:'work'});await f.runtime.wait(run.id);expect(exact).toHaveBeenCalledOnce();expect(f.session.messages.find(row=>row.role==='tool')?.content).toBe('raw result');expect(f.runtime.snapshot(f.session.id).markdown?.items).toEqual([]);
});
it('rejects stale message contents and bounds passive presentation snapshots independently of model history',async()=>{
 const f=await setup(true);let oversized=false;await f.extensionRegistry.load('bounded-markdown',api=>{api.registerMarkdownRenderer(()=>oversized?'x'.repeat(600000):'DISPLAY');});
 const run=await f.runtime.start({sessionId:f.session.id,cwd:'/workspace',provider:'mock',input:'first'});await f.runtime.wait(run.id);expect(f.runtime.snapshot(f.session.id).markdown?.items).toHaveLength(1);f.session.messages.at(-1)!.content='Changed after admission';expect(f.runtime.snapshot(f.session.id).markdown?.items).toEqual([]);
 oversized=true;const next=await f.runtime.start({sessionId:f.session.id,cwd:'/workspace',provider:'mock',input:'second'});await f.runtime.wait(next.id);expect(f.runtime.snapshot(f.session.id).markdown?.items).toEqual([]);expect(f.session.messages.at(-1)?.content).toBe('answer');
 const other=await setup(true);expect(other.runtime.snapshot(other.session.id).markdown?.revision).not.toBe(f.runtime.snapshot(f.session.id).markdown?.revision);
});
it('retires evicted accepted caches with a session-scoped hint rather than keeping a stale client display',async()=>{
 const f=await setup(true);let large=false;const text='x'.repeat(1024*1024);await f.extensionRegistry.load('eviction-markdown',api=>{api.registerMarkdownRenderer(()=>large?text:'VISIBLE');});
 const run=await f.runtime.start({sessionId:f.session.id,cwd:'/workspace',provider:'mock',input:'visible'});await f.runtime.wait(run.id);expect(f.runtime.snapshot(f.session.id).markdown?.items).toHaveLength(1);const before=f.runtime.journal.lastSequence(f.session.id),other=await f.sessionManager.create({cwd:'/workspace'});large=true;
 for(let i=0;i<17;i++){const next=await f.runtime.start({sessionId:other.id,cwd:'/workspace',provider:'mock',input:'other '+i});await f.runtime.wait(next.id);}
 expect(f.runtime.snapshot(f.session.id).markdown?.items).toEqual([]);expect(f.runtime.journal.lastSequence(f.session.id)).toBeGreaterThan(before);expect(f.runtime.journal.replay(f.session.id).events.at(-1)?.type).toBe('extension.presentation');
});
it('refuses late display after the exact source message changes during an ignored callback',async()=>{
 const f=await setup(true),entered=gate(),held=gate();await f.extensionRegistry.load('source-markdown',api=>{api.registerMarkdownRenderer(async()=>{entered.release();await held.promise;return 'STALE_DISPLAY';});});const run=await f.runtime.start({sessionId:f.session.id,cwd:'/workspace',provider:'mock',input:'original'});await entered.promise;f.session.messages.at(-1)!.content='Changed while awaiting';held.release();await f.runtime.wait(run.id);expect(f.runtime.snapshot(f.session.id).markdown?.items).toEqual([]);
});
it('withdraws ignored Markdown on unload while preserving native accepted response and settlement',async()=>{
 const f=await setup(true),entered=gate(),held=gate();await f.extensionRegistry.load('held-markdown',api=>{api.registerMarkdownRenderer(async()=>{entered.release();await held.promise;return 'LATE_DISPLAY';});});const run=await f.runtime.start({sessionId:f.session.id,cwd:'/workspace',provider:'mock',input:'original'});await entered.promise;await f.extensionRegistry.unload('held-markdown');expect((await f.runtime.wait(run.id))?.phase).toBe('completed');expect(f.runtime.snapshot(f.session.id).markdown?.items).toEqual([]);expect(f.session.messages.at(-1)?.content).toBe('answer');held.release();
});
it('preflights owned user sends before resolving model policy and preserves custom bypass',async()=>{
  const f=await setup();let calls=0;
  await f.extensionRegistry.load('input',api=>{api.before('before:input',event=>{calls++;expect(event.source).toBe('extension');return event.input.content==='HANDLE'?{handled:true}:{input:{content:'HOST_INPUT_REPLACED'}};});});
  expect(await f.control.send({kind:'user',content:'HANDLE'})).toEqual({status:'accepted'});expect(f.policy).not.toHaveBeenCalled();expect(f.calls).toEqual([]);expect(f.session.messages).toEqual([]);expect(f.runtime.getSessionRun(f.session.id)).toBeUndefined();
  expect(await f.control.send({kind:'custom',type:'input:quiet',content:'quiet',triggerTurn:false})).toEqual({status:'accepted'});expect(calls).toBe(1);
  expect(await f.control.send({kind:'user',content:'ORIGINAL'})).toEqual({status:'accepted'});await f.runtime.wait(f.runtime.getSessionRun(f.session.id)!.id);
  expect(calls).toBe(2);expect(f.session.messages.find(message=>message.role==='user')?.content).toBe('HOST_INPUT_REPLACED');expect(f.calls[0]).toContain('HOST_INPUT_REPLACED');
});

it('admits quiet/custom next-turn/user idle messages without synthetic users or cancellation of accepted work',async()=>{
  const f=await setup(),caller=new AbortController(),control=f.runtime.createHostControl(f.session.id,caller.signal)!;
  expect(await control.send({kind:'custom',type:'review:quiet',content:'QUIET'})).toEqual({status:'accepted'});expect(f.calls).toEqual([]);
  expect(await control.send({kind:'custom',type:'review:next',content:'NEXT',delivery:'nextTurn'})).toEqual({status:'accepted'});expect(f.calls).toEqual([]);
  expect((await f.sessionManager.getRawEntries(f.session.id)).filter(entry=>entry.type==='custom_message')).toHaveLength(1);
  expect(await control.send({kind:'user',content:'USER'})).toEqual({status:'accepted'});caller.abort();
  expect((await f.runtime.wait(f.runtime.getSessionRun(f.session.id)!.id))!.phase).toBe('completed');expect(f.calls).toHaveLength(1);expect(f.calls[0]).toContain('QUIET');expect(f.calls[0]).toContain('NEXT');
  expect(f.session.messages.filter(message=>message.role==='user').map(message=>message.content)).toEqual(['USER']);
  expect((await f.sessionManager.getRawEntries(f.session.id)).filter(entry=>entry.type==='custom_message')).toHaveLength(2);
  expect(await control.send({kind:'user',content:'LATE'})).toEqual({status:'cancelled'});
});
it('reads cached native context without provider callbacks, policy preparation or model work', async () => {
  const f = await setup(), context = f.control.context!, metadata = vi.spyOn(f.provider,'getPublishedModels'), api = vi.spyOn(f.provider,'getModelApi');
  f.sessionManager.setCompactionContextWindow(64000,f.session.id);
  await f.sessionManager.update(f.session.id,{metadata:{systemPrompt:'CACHED_NATIVE_PROMPT'}});
  expect(await context.read()).toEqual({status:'accepted',state:{catalogue:{commands:[],options:[],models:null,modelPatterns:[]},systemPrompt:'CACHED_NATIVE_PROMPT',tokens:f.sessionManager.estimateContextTokens(f.session.id),contextWindow:64000}});
  expect(f.policy).not.toHaveBeenCalled(); expect(f.calls).toEqual([]); expect(metadata).not.toHaveBeenCalled(); expect(api).not.toHaveBeenCalled();
  const run=await f.runtime.start({sessionId:f.session.id,cwd:'/workspace',provider:'mock',input:'context input',systemPrompt:'NEXT_NATIVE_PROMPT'});await f.runtime.wait(run.id);
  const before=[metadata.mock.calls.length,api.mock.calls.length,f.calls.length];
  const result=await context.read();expect(result.status==='accepted'&&result.state.systemPrompt).toBe('NEXT_NATIVE_PROMPT');
  expect([metadata.mock.calls.length,api.mock.calls.length,f.calls.length]).toEqual(before);
  f.setTrusted(false);expect(await context.read()).toEqual({status:'refused'});
});

it('reads actual idle/busy/parked queue activity without preparing tools or billing a read',async()=>{
  const f=await setup(),activity=f.control.activity!;expect(await activity.read()).toEqual({status:'accepted',state:{idle:true,steering:0,followUp:0,nextTurn:0}});expect(f.policy).not.toHaveBeenCalled();expect(f.calls).toEqual([]);
  const entered=gate(),held=gate();f.stream.mockImplementationOnce(async(messages,_chunk,complete)=>{f.calls.push(JSON.stringify(messages));entered.release();await held.promise;complete?.({content:'answer',usage:{promptTokens:1,completionTokens:1,totalTokens:2}});});
  const run=await f.runtime.start({sessionId:f.session.id,cwd:'/workspace',provider:'mock',input:'held'});await entered.promise;
  await f.control.send({kind:'user',content:'queued',delivery:'steer'});await f.control.send({kind:'custom',type:'activity:quiet',content:'quiet',triggerTurn:false});await f.control.send({kind:'custom',type:'activity:next',content:'future',delivery:'nextTurn'});
  expect(await activity.read()).toEqual({status:'accepted',state:{idle:false,steering:1,followUp:1,nextTurn:1}});expect(f.calls).toHaveLength(1);held.release();await f.runtime.wait(run.id);
  expect(await activity.read()).toEqual({status:'accepted',state:{idle:true,steering:0,followUp:0,nextTurn:1}});f.setTrusted(false);expect(await activity.read()).toEqual({status:'refused'});
});

it('refuses a custom-trigger start if another run completed during policy resolution',async()=>{
  const f=await setup(),entered=gate(),held=gate();f.policy.mockImplementationOnce(async()=>{entered.release();await held.promise;return {provider:'mock',maxRetries:0};});
  const pending=f.control.send({kind:'custom',type:'review:idle',content:'STALE_CUSTOM',triggerTurn:true});await entered.promise;
  const peer=await f.runtime.start({sessionId:f.session.id,cwd:'/workspace',provider:'mock',input:'accepted peer'});await f.runtime.wait(peer.id);held.release();
  expect(await pending).toEqual({status:'refused'});expect(f.runtime.getSessionRun(f.session.id)?.id).toBe(peer.id);expect(f.calls).toHaveLength(1);
});
it('starts a real custom-trigger run without a user entry',async()=>{
  const f=await setup();expect(await f.control.send({kind:'custom',type:'review:idle',content:'CUSTOM',triggerTurn:true})).toEqual({status:'accepted'});
  await f.runtime.wait(f.runtime.getSessionRun(f.session.id)!.id);expect(f.calls).toHaveLength(1);expect(f.calls[0]).toContain('CUSTOM');expect(f.session.messages.some(message=>message.role==='user')).toBe(false);
});
it('uses existing steer/follow-up scheduling and persists quiet/custom provenance without an extra quiet model call',async()=>{
  const f=await setup(),hold=gate(),entered=gate();let count=0;
  f.stream.mockImplementation(async(messages,_chunk,complete)=>{f.calls.push(JSON.stringify(messages));if(++count===1){entered.release();await hold.promise;}complete?.({content:'answer'});});
  const run=await f.runtime.start({sessionId:f.session.id,cwd:'/workspace',provider:'mock',input:'INITIAL',maxRetries:0});await entered.promise;
  expect(await f.control.send({kind:'user',content:'UNSPECIFIED'})).toEqual({status:'refused'});
  expect(await f.control.send({kind:'user',content:'STEER',delivery:'steer'})).toEqual({status:'accepted'});
  expect(await f.control.send({kind:'custom',type:'review:follow',content:'FOLLOW',delivery:'followUp'})).toEqual({status:'accepted'});
  expect(await f.control.send({kind:'custom',type:'review:quiet',content:'QUIET',triggerTurn:false})).toEqual({status:'accepted'});
  hold.release();await f.runtime.wait(run.id);expect(f.calls).toHaveLength(3);expect(f.calls[1]).toContain('STEER');expect(f.calls[1]).toContain('QUIET');expect(f.calls[2]).toContain('FOLLOW');
  expect(f.session.messages.filter(message=>message.role==='user').map(message=>message.content)).toEqual(['INITIAL','STEER']);
  const custom=(await f.sessionManager.getRawEntries(f.session.id)).filter(entry=>entry.type==='custom_message');expect(custom.map(entry=>entry.customType)).toEqual(['review:quiet','review:follow']);
});
it('does not stop a replacement run after asynchronous authorization',async()=>{
  const f=await setup(),one=gate(),two=gate(),enteredOne=gate(),enteredTwo=gate();let count=0;
  f.stream.mockImplementation(async(_messages,_chunk,complete)=>{if(++count===1){enteredOne.release();await one.promise;}else{enteredTwo.release();await two.promise;}complete?.({content:'done'});});
  const first=await f.runtime.start({sessionId:f.session.id,cwd:'/workspace',provider:'mock',input:'one',maxRetries:0});await enteredOne.promise;
  const auth=gate(),authEntered=gate();f.trust.mockImplementationOnce(async()=>{authEntered.release();await auth.promise;return true;});
  const stopping=f.control.stop();await authEntered.promise;f.runtime.stop(first.id);one.release();await f.runtime.wait(first.id);
  const second=await f.runtime.start({sessionId:f.session.id,cwd:'/workspace',provider:'mock',input:'two',maxRetries:0});await enteredTwo.promise;
  await f.control.send({kind:'custom',type:'review:next',content:'KEEP_REPLACEMENT_NEXT',delivery:'nextTurn'});expect(()=>f.runtime.stop(first.id)).toThrow();
  auth.release();expect(await stopping).toEqual({status:'refused'});expect(f.runtime.getRun(second.id)!.phase).toBe('streaming');two.release();await f.runtime.wait(second.id);
  await f.control.send({kind:'user',content:'three'});await f.runtime.wait(f.runtime.getSessionRun(f.session.id)!.id);
  expect((await f.sessionManager.getRawEntries(f.session.id)).some(entry=>entry.type==='custom_message'&&entry.content==='KEEP_REPLACEMENT_NEXT')).toBe(true);
});
it('refuses revoked/moved/deleted scopes and withdraws pending next-turn context on executable reload',async()=>{
  const f=await setup();f.setTrusted(false);expect(await f.control.send({kind:'user',content:'DENIED'})).toEqual({status:'refused'});expect(f.calls).toEqual([]);
  f.setTrusted(true);const delayed=f.runtime.captureHostControl();await f.control.send({kind:'custom',type:'review:next',content:'OBSOLETE',delivery:'nextTurn'});f.runtime.clearExtensionInteractions();
  expect(await delayed(f.session.id)!.send({kind:'user',content:'LATE_BIND'})).toEqual({status:'cancelled'});
  expect(await f.control.send({kind:'user',content:'STALE'})).toEqual({status:'cancelled'});
  const fresh=f.runtime.createHostControl(f.session.id)!;await fresh.send({kind:'user',content:'FRESH'});await f.runtime.wait(f.runtime.getSessionRun(f.session.id)!.id);expect(f.calls[0]).not.toContain('OBSOLETE');
  await fresh.send({kind:'custom',type:'review:old',content:'OLD_WORKSPACE_PENDING',delivery:'nextTurn'});
  await f.sessionManager.update(f.session.id,{cwd:'/moved'});expect(await fresh.stop()).toEqual({status:'refused'});
  const moved=f.runtime.createHostControl(f.session.id)!;await moved.send({kind:'user',content:'MOVED'});await f.runtime.wait(f.runtime.getSessionRun(f.session.id)!.id);expect(f.calls.at(-1)).not.toContain('OLD_WORKSPACE_PENDING');
  await f.sessionManager.delete(f.session.id);expect(await moved.stop()).toEqual({status:'cancelled'});
});
it('cancels delayed idle policy admission without publishing a message or starting a model',async()=>{
  const f=await setup(),hold=gate(),entered=gate(),caller=new AbortController();
  f.policy.mockImplementation(async()=>{entered.release();await hold.promise;return{provider:'mock',maxRetries:0};});
  const control=f.runtime.createHostControl(f.session.id,caller.signal)!,pending=control.send({kind:'user',content:'NOT_ADMITTED'});
  await entered.promise;caller.abort();expect(await pending).toEqual({status:'cancelled'});hold.release();
  await new Promise(resolve=>setTimeout(resolve,0));expect(f.calls).toEqual([]);expect(f.session.messages).toEqual([]);expect(f.runtime.getSessionRun(f.session.id)).toBeUndefined();
});
it('uses scoped native MCP admission without creating a run and respects ordinary tool policy',async()=>{
  const f=await setup(),mcpHost=new McpSessionHost({agentDir:'/workspace/agent'}),prepared=mcpHost.getPreparedTools(f.session.id),admit=vi.spyOn(mcpHost,'prepareForPrompt').mockResolvedValue(prepared);
  const runtime=new AgentRuntime({sessionManager:f.sessionManager,extensionRegistry:f.extensionRegistry,resolveProvider:()=>f.provider,isProjectTrusted:f.trust,resolveHostControlCwd:async cwd=>cwd,resolveHostControlRequest:f.policy,mcpHost});runtimes.push(runtime);
  try{const control=runtime.createHostControl(f.session.id)!;expect(await control.refreshMcp!()).toEqual({status:'accepted'});expect(admit).toHaveBeenCalledWith({sessionId:f.session.id,cwd:'/workspace',preset:undefined,signal:expect.any(AbortSignal)});expect(f.calls).toEqual([]);expect(f.session.messages).toEqual([]);expect(runtime.getSessionRun(f.session.id)).toBeUndefined();
    f.policy.mockImplementation(async()=>({provider:'mock',maxRetries:0,toolPreset:'chat-only' as const}));expect(await control.refreshMcp!()).toEqual({status:'refused'});expect(admit).toHaveBeenCalledOnce();
    f.setTrusted(false);expect(await control.refreshMcp!()).toEqual({status:'refused'});expect(admit).toHaveBeenCalledOnce();
    f.setTrusted(true);f.policy.mockResolvedValue({provider:'mock',maxRetries:0});const statuses:string[]=[];await f.extensionRegistry.load('refresh',api=>api.before('before:agent:settle',async data=>{statuses.push((await data.context.hostControl!.refreshMcp!()).status);}));
    const run=await runtime.start({sessionId:f.session.id,cwd:'/workspace',provider:'mock',input:'No tool connections',toolPreset:'chat-only',maxRetries:0});await runtime.wait(run.id);expect(statuses).toEqual(['refused']);expect(admit).toHaveBeenCalledOnce();
  }finally{await mcpHost.shutdown();}
});

it('does not give an unconfigured embedding a host controller',async()=>{
  const manager=new SessionManager(),session=await manager.create({cwd:'/workspace'}),runtime=new AgentRuntime({sessionManager:manager,extensionRegistry:new ExtensionRegistry(),resolveProvider:()=>undefined});runtimes.push(runtime);
  expect(runtime.createHostControl(session.id)).toBeUndefined();
});
it('keeps custom next-turn and active messages within the same 100-entry admission limit',async()=>{
  const f=await setup();for(let index=0;index<100;index++)expect(await f.control.send({kind:'custom',type:'review:next',content:'future',delivery:'nextTurn'})).toEqual({status:'accepted'});
  expect(await f.control.send({kind:'custom',type:'review:next',content:'overflow',delivery:'nextTurn'})).toEqual({status:'refused'});expect(f.calls).toEqual([]);
});
