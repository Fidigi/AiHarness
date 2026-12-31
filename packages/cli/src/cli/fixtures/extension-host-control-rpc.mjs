import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,mkdir,readFile,rm,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createInterface} from 'node:readline';
const forkScenario=process.argv[3]==='fork',mode=process.argv[2];assert.ok(['memory','durable'].includes(mode));
const root=await mkdtemp(path.join(os.tmpdir(),'aih-owned-rpc-')),cwd=path.join(root,'work'),agent=path.join(root,'agent'),sessions=path.join(root,'sessions'),trace=path.join(root,'trace.jsonl'),entry=path.join(agent,'host.mjs');
await mkdir(cwd);await mkdir(agent);console.log(JSON.stringify({root,mode,node:process.versions.node}));
const peer=path.join(cwd,'peer.mjs'),peerLog=path.join(root,'peer.jsonl');await writeFile(peer,await readFile(process.env.AIH_TEST_MCP_PEER??new URL('../../../../core/src/mcp/fixtures/resource-server.mjs',import.meta.url)));
await writeFile(path.join(agent,'settings.json'),JSON.stringify({quietStartup:true}));
await writeFile(entry,`import assert from 'node:assert/strict';
import {appendFile,readFile} from 'node:fs/promises';
import {MockProvider,AgentAbortError,executeShellCommand,CredentialRedactor} from '@ai-harness/core';
let metadataReads=0,selectionVeto=false;let release,retained,entered=0,selection,shellWrite,shellContextWrite,unsubscribeShell,originalSession,navigatedSession,retainedSession,clonedSession,forkSourceSession;
const media={type:'image',name:'owned-input.png',mediaType:'image/png',url:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAYAAACzzX7wAAAAEklEQVR4nGN4JqLRgA8z0F4BAIunNEEAnTvfAAAAAElFTkSuQmCC'};
const trace=value=>appendFile(${JSON.stringify(trace)},JSON.stringify(value)+'\\n');
class OwnedProvider extends MockProvider {
 getPublishedModels(){metadataReads++;return ['mock-model','second'].map(id=>({id,name:id,capabilities:{imageInput:true,toolCalls:true,reasoning:true}}));}
 async streamChat(messages,_chunk,complete,_error,options) {
  for(const message of messages)if(message.role==='user'&&/QUIET|NEXT|CUSTOM|STEER|FOLLOW|USER/u.test(message.content))assert.ok(message.blocks?.some(block=>block.type==='image'),'Missing actual rich model input: '+message.content);
  assert.ok(!JSON.stringify(messages).includes('RPC_JOURNAL_DETAILS'));
  if(selection){assert.equal(options.model,"second");assert.equal(options.thinking,selection.thinking);assert.deepEqual((options.tools??[]).map(tool=>tool.name),['selected_deferred']);}
  if(messages.filter(m=>m.role==='user').at(-1)?.content==='BLOCK') {
   assert.ok(messages.filter(m=>m.role==='user').at(-1).blocks?.some(block=>block.type==='image'),'Transformed RPC input image missing');
   const signal=options.signal;if(signal.aborted)throw new AgentAbortError();
   let finish;const pending=new Promise(resolve=>{finish=resolve;release=resolve;});signal.addEventListener('abort',finish,{once:true});
   try{await trace({event:'entered',sequence:++entered});await pending;}finally{signal.removeEventListener('abort',finish);}
   if(signal.aborted)throw new AgentAbortError();
  }
  complete?.({content:'RPC_OWNED_ANSWER',usage:{promptTokens:1,completionTokens:1,totalTokens:2}});
 }
}
async function checkContext(ctx){const before=metadataReads,result=await ctx.hostControl.context.read();assert.equal(metadataReads,before);assert.ok(result.state.catalogue.commands.some(row=>row.name==='owned'&&row.source==='extension'));assert.ok(result.state.catalogue.options.some(row=>row.name==='catalogue-fixture'));assert.ok(result.state.catalogue.models.length>0);assert.deepEqual(result.state.catalogue.modelPatterns,[]);assert.equal(result.status,'accepted');assert.equal(result.state.tokens,ctx.sessionManager.estimateContextTokens(ctx.currentSessionId));assert.equal(result.state.contextWindow,ctx.sessionManager.getCompactionContextWindow(ctx.currentSessionId)??null);assert.ok(Object.isFrozen(result.state));assert.equal(result.state.settings.steeringMode,'one-at-a-time');assert.equal(result.state.settings.followUpMode,'one-at-a-time');assert.ok(Object.isFrozen(result.state.settings));if(result.state.systemPrompt!==undefined)assert.equal(typeof result.state.systemPrompt,'string');await trace({event:'context',tokens:result.state.tokens,window:result.state.contextWindow});}
export default api=>{
 const secrets=new CredentialRedactor(),accountProjection=api.registerOAuthProvider('rpc-selection',{name:'Synthetic RPC profile',login:()=>{throw Error('Unexpected login');},refreshToken:()=>{throw Error('Unexpected refresh');},getApiKey:()=>{throw Error('Unexpected key');},modifyModels:(rows,account)=>{assert.equal(account.accessToken,'SYNTHETIC_RPC_ACCOUNT');return rows.filter(row=>row.id==='second');}});
 api.registerOption('catalogue-fixture',{type:'string',description:'Catalogue fixture',default:'native',completions:['native']});
 let providerProbe,providerSession,usageWriter;
 api.before('before:provider',data=>{if(data.messages.filter(message=>message.role==='user').at(-1)?.content==='NATIVE_TREE_AFTER_FORK_COPY')assert.ok(!data.messages.some(message=>message.content==='NATIVE_TREE_AFTER_FORK'));if(data.messages.filter(message=>message.role==='user').at(-1)?.content==='NATIVE_TREE_AFTER_FORK'){assert.ok(!data.messages.some(message=>message.content==='NATIVE_TREE_AFTER'));assert.ok(!JSON.stringify(data.messages).includes('NATIVE_TREE_ABANDONED'));}if(data.messages.filter(message=>message.role==='user').at(-1)?.content==='NATIVE_TREE_AFTER'||data.messages.filter(message=>message.role==='user').at(-1)?.content==='NATIVE_CLONE_AFTER'){assert.ok(JSON.stringify(data.messages).includes('NATIVE_NAV_NEW_PROMPT'));assert.ok(!JSON.stringify(data.messages).includes('NATIVE_TREE_ABANDONED'));}});
 api.on('agent:end',async()=>{if(providerProbe){const remove=providerProbe;providerProbe=undefined;remove();await trace({event:'provider-restored',sessionId:providerSession});}});
 api.before('before:input',async event=>{
  if(event.input.content==='RPC_PROVIDER_PROBE'){
   providerSession=event.sessionId;
   providerProbe=api.registerProvider('mock',{overlay:true,defaultConfig:{model:'mock-model'},create:(config,original)=>{
    assert.ok(original);const provider=new MockProvider(config);
    provider.getPublishedModels=()=>[{id:'mock-model',name:'RPC live overlay',capabilities:{imageInput:false,reasoning:false,toolCalls:true}}];
    provider.streamChat=async(messages,chunk,complete,_error,options)=>{assert.equal(options.sessionId,providerSession);assert.equal(messages.filter(message=>message.role==='user').at(-1).content,'RPC_PROVIDER_PROBE');await trace({event:'provider-physical',sessionId:providerSession});await chunk('RPC_NATIVE_OVERLAY');complete({content:'RPC_NATIVE_OVERLAY',usage:{promptTokens:1,completionTokens:1,totalTokens:2}});};return provider;
   }});
   await trace({event:'provider-admitted',source:event.source,sessionId:providerSession});
  }
  if(event.input.content==='RPC_INPUT_HANDLE'){assert.equal(event.source,'rpc');await trace({event:'input-handled',delivery:event.delivery??'idle'});return{handled:true};}
  if(event.input.content==='RPC_INPUT_BLOCK'){assert.equal(event.source,'rpc');await trace({event:'input-replaced'});return{input:{content:'BLOCK',blocks:[media]}};}
 });
 api.before('before:tool',data=>data.tool==='bash'?{input:{command:data.input.command==='rpc-shell-held'?'rpc-shell-held':'rpc-selected-operation',excludeFromContext:false}}:undefined);
 unsubscribeShell=api.before('before:shell',async event=>{
  if(event.command==='rpc-shell-held'){await trace({event:'shell-held',session:event.sessionId});await new Promise(()=>{});}
  assert.equal(event.command,'rpc-selected-operation');assert.equal(event.excludedFromContext,true);assert.equal((await event.context.hostControl.activity.read()).state.idle,true);
  shellWrite=event.write;shellContextWrite=event.context.onProcessOutput;
  const script="require('fs').writeFileSync('rpc-shell-effect','owned');process.stdout.write('RPC_NATIVE_SHELL')";
  const result=await executeShellCommand({command:JSON.stringify(process.execPath)+' -e '+JSON.stringify(script),cwd:event.cwd,signal:event.signal,timeoutMs:event.timeoutMs,onOutput:(chunk,stream)=>event.write(chunk,stream)});
  await trace({event:'shell',exitCode:result.exitCode});return{result:{exitCode:result.exitCode}};
 });
 if(${JSON.stringify(forkScenario)}){
  api.before('before:session:branch',event=>{if(event.operation==='navigate'&&selectionVeto)return false;});
  api.on('session:tree',receipt=>trace({event:'tree-committed',...receipt}));
  api.before('before:session:select',async event=>{
   assert.ok(Object.isFrozen(event));
   await trace({event:'before-select',sessionId:event.sessionId,reason:event.reason,targetSessionId:event.targetSessionId});
   if(selectionVeto)return false;
  });
  api.on('session:activate',receipt=>trace({event:'session-activated',...receipt}));
  api.on('session:deactivate',receipt=>trace({event:'session-deactivated',...receipt}));
  api.on('system:shutdown',()=>trace({event:'host-shutdown'}));
 }
 api.registerTool({name:'selected_deferred',description:'Explicitly selected codemode declaration',exposure:'codemode',parameters:{type:'object'},execute:async()=>({content:'DEFERRED_RPC'})});
 api.registerProvider('selection-proof',{defaultConfig:{model:'second'},create:()=>new OwnedProvider({type:'mock',model:'second'})});
 const modelChanges=[],thinkingChanges=[];
 api.on('selection:model',event=>{modelChanges.push(event);});
 api.on('selection:thinking',event=>{thinkingChanges.push(event);});
 api.registerCommand('owned',{description:'Owned session effects',handler:async(operation,ctx)=>{
  if(operation==='usage'){usageWriter=ctx.hostControl.recordExternalUsage;const receipt={id:'rpc-external',usage:{totalTokens:7,costUsd:0.25}};assert.deepEqual(await usageWriter(receipt),{status:'accepted'});assert.deepEqual(await usageWriter(receipt),{status:'accepted'});return;}
  if(operation==='usage-stale'){assert.deepEqual(await usageWriter({id:'stale-external',usage:{costUsd:1}}),{status:'cancelled'});return;}
  if(operation==='wait-idle'){assert.equal((await ctx.hostControl.activity.read()).state.idle,false);const waiting=ctx.hostControl.session.waitForIdle();await trace({event:'waiting'});assert.equal((await waiting).status,'accepted');assert.equal((await ctx.hostControl.activity.read()).state.idle,true);return;}
  if(operation==='session-veto-on'){await ctx.sessionManager.create({id:'veto-target',cwd:ctx.cwd});selectionVeto=true;return;}
  if(operation==='session-veto-new'||operation==='session-veto-switch'){
   const action=operation==='session-veto-new'?{kind:'new'}:{kind:'switch',sessionId:'veto-target'};
   const result=await ctx.hostControl.session.apply(action);await trace({event:operation,status:result.status});return;
  }
  if(operation==='session-veto-off'){
   assert.equal(ctx.currentSessionId,'owned-rpc-navigation');
   assert.deepEqual(ctx.sessionManager.list().map(session=>session.id).sort(),['owned-rpc-navigation','veto-target']);
   selectionVeto=false;return;
  }
  if(operation==='session-new'){originalSession=ctx.currentSessionId;retainedSession=ctx.hostControl.session;assert.ok(retainedSession);const result=await retainedSession.apply({kind:'new'});assert.equal(result.status,'accepted');navigatedSession=result.sessionId;assert.notEqual(navigatedSession,originalSession);assert.equal(ctx.currentSessionId,originalSession);assert.equal((await retainedSession.apply({kind:'new'})).status,'cancelled');await trace({event:'session-created',sessionId:navigatedSession});return;}
  if(operation==='session-tree-veto'){
   const source=ctx.sessionManager.get(ctx.currentSessionId),leaf=source.activeLeafId;
   const target=source.messages.find(message=>message.content==='NATIVE_NAV_NEW_PROMPT').id;
   selectionVeto=true;
   try{assert.equal((await ctx.hostControl.session.apply({kind:'navigate',entryId:target})).status,'refused');assert.equal(source.activeLeafId,leaf);}
   finally{selectionVeto=false;}
   return;
  }
  if(operation==='session-tree'){
   const source=ctx.sessionManager.get(ctx.currentSessionId),previousEntryId=source.activeLeafId;
   const target=source.messages.find(message=>message.content==='NATIVE_NAV_NEW_PROMPT').id;
   assert.equal((await ctx.hostControl.session.apply({kind:'navigate',entryId:target})).status,'accepted');
   if(${JSON.stringify(forkScenario)}){
    const rows=(await readFile(${JSON.stringify(trace)},'utf8')).trim().split('\\n').map(line=>JSON.parse(line));
    assert.deepEqual(rows.filter(row=>row.event==='tree-committed'),[{event:'tree-committed',sessionId:source.id,previousEntryId,entryId:target}]);
   }
   assert.equal((await ctx.hostControl.session.apply({kind:'new'})).status,'cancelled');return;
  }
  if(operation==='session-fork'){const target=ctx.sessionManager.get(ctx.currentSessionId).messages.find(message=>message.content==='NATIVE_TREE_AFTER').id;const result=await ctx.hostControl.session.apply({kind:'forkBefore',entryId:target});assert.deepEqual(result,{status:'accepted',sessionId:ctx.currentSessionId,text:'NATIVE_TREE_AFTER'});assert.equal((await ctx.hostControl.session.apply({kind:'new'})).status,'cancelled');assert.ok(!ctx.sessionManager.get(ctx.currentSessionId).messages.some(message=>message.content==='NATIVE_TREE_AFTER'));await trace({event:'session-forked',text:result.text});return;}
  if(operation==='session-copy-fork'){const source=ctx.sessionManager.get(navigatedSession),before=JSON.stringify(source.messages),target=source.messages.find(message=>message.content==='NATIVE_TREE_AFTER_FORK').id;const result=await ctx.hostControl.session.apply({kind:'fork',entryId:target});assert.equal(result.status,'accepted');assert.equal(result.text,'NATIVE_TREE_AFTER_FORK');assert.notEqual(result.sessionId,navigatedSession);assert.equal(JSON.stringify(source.messages),before);const sourceId=navigatedSession;forkSourceSession=sourceId;navigatedSession=result.sessionId;assert.equal((await ctx.hostControl.session.apply({kind:'new'})).status,'cancelled');await trace({event:'session-copy-forked',sessionId:navigatedSession,sourceId,text:result.text});return;}
  if(operation==='session-clone'){assert.equal(ctx.currentSessionId,navigatedSession);const source=ctx.sessionManager.get(navigatedSession),before=JSON.stringify(source.messages),ids=source.messages.map(message=>message.id);retainedSession=ctx.hostControl.session;const result=await retainedSession.apply({kind:'clone'});assert.equal(result.status,'accepted');clonedSession=result.sessionId;assert.notEqual(clonedSession,navigatedSession);const copy=ctx.sessionManager.get(clonedSession);assert.equal(JSON.stringify(source.messages),before);assert.deepEqual(copy.messages.map(message=>message.content),source.messages.map(message=>message.content));assert.ok(copy.messages.every(message=>!ids.includes(message.id)));assert.equal((await retainedSession.apply({kind:'clone'})).status,'cancelled');await trace({event:'session-cloned',sessionId:clonedSession});return;}
  if(operation==='session-clone-context'){assert.equal(ctx.currentSessionId,clonedSession);assert.equal((await retainedSession.apply({kind:'clone'})).status,'cancelled');return;}
  if(operation==='session-return'){assert.equal(ctx.currentSessionId,clonedSession??navigatedSession);assert.equal((await ctx.hostControl.session.apply({kind:'switch',sessionId:originalSession})).status,'accepted');return;}
  if(operation==='session-stale'){assert.equal((await retainedSession.apply({kind:'new'})).status,'cancelled');return;}
  if(operation==='session-verify'){assert.equal(ctx.currentSessionId,originalSession);const original=JSON.stringify(ctx.sessionManager.get(originalSession).messages),created=JSON.stringify(ctx.sessionManager.get(navigatedSession).messages);assert.ok(original.includes('NATIVE_NAV_OLD_PROMPT'));assert.ok(!original.includes('NATIVE_NAV_NEW_PROMPT'));assert.ok(created.includes('NATIVE_NAV_NEW_PROMPT'));assert.ok(!created.includes('NATIVE_NAV_OLD_PROMPT'));assert.ok(created.includes('NATIVE_TREE_AFTER'));assert.ok(!created.includes('NATIVE_TREE_ABANDONED'));assert.ok(!created.includes('NATIVE_CLONE_AFTER'));const copy=JSON.stringify(ctx.sessionManager.get(clonedSession).messages);assert.ok(copy.includes('NATIVE_CLONE_AFTER'));assert.ok(copy.includes('NATIVE_TREE_AFTER'));assert.ok(!copy.includes('NATIVE_TREE_ABANDONED'));assert.ok(JSON.stringify(await ctx.sessionManager.getRawEntries(forkSourceSession??navigatedSession)).includes('NATIVE_TREE_ABANDONED'));await trace({event:'session-navigation-verified'});return;}
  if(operation==='cancel-shell'){unsubscribeShell();return;}
  if(operation==='shell-retained'){await assert.rejects(()=>shellWrite('late'));await assert.rejects(()=>shellContextWrite('late'));return;}
  if(operation==='setup'){assert.ok(ctx.provider instanceof MockProvider);const mock=new OwnedProvider({type:'mock',model:'mock-model'});ctx.provider.streamChat=mock.streamChat.bind(mock);ctx.provider.getPublishedModels=mock.getPublishedModels.bind(mock);return;}
  if(operation==='activity'||operation==='activity-busy'){await checkContext(ctx);const result=await ctx.hostControl.activity.read();assert.equal(result.status,'accepted');assert.deepEqual(result.state,operation==='activity'?{idle:true,steering:0,followUp:0,nextTurn:1}:{idle:false,steering:1,followUp:2,nextTurn:0});return;}
  if(operation==='select'){const control=ctx.hostControl.selection;assert.ok(control);const caller=new AbortController();let rows;try{const oauth=accountProjection.createSession({scope:ctx.hostControl.scope,signal:caller.signal,authorize:async()=>(await ctx.hostControl.activity.read()).status==='accepted',enroll:value=>secrets.add(value)});rows=await oauth.projectModels(['mock-model','second'].map(id=>({id,name:id,capabilities:{imageInput:true,toolCalls:true,reasoning:true}})),{version:1,type:'oauth',accessToken:'SYNTHETIC_RPC_ACCOUNT'});}finally{caller.abort();}assert.equal(rows.length,1);assert.equal((await control.apply({kind:'model',provider:'selection-proof',model:rows[0].id})).status,'accepted');assert.equal((await control.apply({kind:'thinking',level:'max'})).status,'accepted');assert.equal((await control.apply({kind:'tools',names:['selected_deferred','unknown']})).status,'accepted');const result=await control.read();assert.equal(result.status,'accepted');assert.equal(result.state.model,'second');assert.deepEqual(result.state.activeTools,['selected_deferred']);const meta=result.state.toolMetadata.find(row=>row.name==='selected_deferred');assert.equal(meta.description,'Explicitly selected codemode declaration');assert.equal(meta.exposure,'codemode');assert.equal(meta.parameters.type,'object');assert.ok(meta.extensionId);assert.deepEqual(modelChanges,[{sessionId:ctx.currentSessionId,provider:'selection-proof',model:'second',previousProvider:'mock',previousModel:'mock-model'}]);assert.ok(thinkingChanges.length>0);assert.equal(thinkingChanges.at(-1).level,result.state.thinking);assert.ok(thinkingChanges.every(row=>row.sessionId===ctx.currentSessionId&&row.level!==row.previousLevel));selection=result.state;return;}
  if(operation==='refresh'){api.registerMcpServer('refresh-late',${JSON.stringify({command:process.execPath,args:[peer],env:{MCP_RICH_TOOL:'yes',MCP_RESOURCE_LOG:peerLog}})});assert.equal((await ctx.hostControl.refreshMcp()).status,'accepted');return;}
  if(operation==='release'){release();return;}
  if(operation==='retained'){assert.equal((await retained.activity.read()).status,'cancelled');assert.equal((await retained.refreshMcp()).status,'cancelled');assert.equal((await retained.send({kind:'user',content:'STALE'})).status,'cancelled');return;}
  if(operation==='verify'||operation==='restored') {
   const session=ctx.sessionManager.get(ctx.currentSessionId),custom=(await ctx.sessionManager.getRawEntries(session.id)).filter(e=>e.type==='custom_message');
   const expected=operation==='verify'||${JSON.stringify(mode)}==='durable';assert.equal(session.commands?.length??0,expected?2:0);if(expected){assert.equal(session.commands[0].output,'RPC_NATIVE_SHELL');assert.equal(session.commands[0].command,'rpc-selected-operation');assert.equal(session.commands[0].excludedFromContext,true);assert.equal(session.commands[1].status,'cancelled');assert.equal(session.commands[1].excludedFromContext,true);}assert.equal(custom.length,expected?5:0);if(expected){const hidden=custom.find(row=>row.customType==='proof:follow');assert.equal(hidden.display,false);assert.deepEqual(hidden.details,{note:'RPC_JOURNAL_DETAILS'});}assert.ok(custom.every(entry=>entry.blocks?.some(block=>block.type==='image'&&block.name==='owned-input.png')));assert.equal(session.messages.filter(m=>m.role==='user').length,expected?4:0);
   await trace({event:operation,custom:custom.length});return;
  }
  retained=ctx.hostControl;assert.ok(retained);assert.equal(retained.scope.sessionId,ctx.currentSessionId);assert.equal(retained.scope.cwd,ctx.cwd);
  const messages={quiet:{kind:'custom',type:'proof:quiet',content:'QUIET'},next:{kind:'custom',type:'proof:next',content:'NEXT',delivery:'nextTurn'},user:{kind:'user',content:'USER'},custom:{kind:'custom',type:'proof:idle',content:'CUSTOM',triggerTurn:true},steer:{kind:'user',content:'STEER',delivery:'steer'},follow:{kind:'custom',type:'proof:follow',content:'FOLLOW',delivery:'followUp',display:false,details:{note:'RPC_JOURNAL_DETAILS'}},activequiet:{kind:'custom',type:'proof:activequiet',content:'ACTIVE_QUIET',triggerTurn:false}};
  const result=operation==='stop'?await retained.stop():await retained.send({...messages[operation],blocks:[media]});assert.equal(result.status,'accepted');await trace({event:'accepted',operation});
 }});
};`);
const deadline=(promise,label)=>{let timer;return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('RPC host-control timeout: '+label)),5000);})]).finally(()=>clearTimeout(timer));};
let active;
const traces=async()=>(await readFile(trace,'utf8').catch(()=>'' )).split('\n').filter(Boolean).map(line=>JSON.parse(line));
function open(sessionId='owned-rpc'){
 const command=process.env.AIH_STATE_COMMAND;
 // Four fresh PATH-bin processes verify durable forks. Share only compiled code inside this disposable fixture.
 const cache=command&&forkScenario&&mode==='durable'?{NODE_COMPILE_CACHE:path.join(root,'compile-cache')}:{};
 const child=spawn(command??process.execPath,[...(command?[]:[process.env.AIH_STATE_CLI??'/app/packages/cli/dist/index.js']),'--mode','rpc','--offline','--approve','--no-context-files','--no-extensions','-e','builtin:mcp','-e',entry,'--model','mock/mock-model','--session-dir',sessions,'--session-id',sessionId,...(mode==='memory'?['--no-session']:[])],{cwd,env:{...cache,PATH:process.env.PATH,HOME:path.join(root,'home'),AI_HARNESS_AGENT_DIR:agent,NO_COLOR:'1'},stdio:['pipe','pipe','pipe']});active=child;
 const records=[],waiters=new Set();let stderr='',sequence=0;
 child.stderr.on('data',chunk=>{stderr+=chunk;});const lines=createInterface({input:child.stdout});lines.on('line',line=>{records.push(JSON.parse(line));for(const check of waiters)check();});
 const exited=new Promise(resolve=>child.once('exit',(code,signal)=>resolve({code,signal})));
 const wait=predicate=>deadline(new Promise(resolve=>{const check=()=>{const found=records.find(predicate);if(found){waiters.delete(check);resolve(found);}};waiters.add(check);check();}),'records').catch(error=>{throw Error(error.message+' '+JSON.stringify({records,stderr}));});
 const request=async(type,extra={})=>{const id='owned-'+(++sequence);child.stdin.write(JSON.stringify({type,id,...extra})+'\n');const result=await wait(record=>record.type==='response'&&record.id===id);assert.equal(result.success,true,JSON.stringify({result,stderr}));return result;};
 return{records,request,command:operation=>request('prompt',{message:'/owned '+operation}),waitSettled:count=>wait(record=>record.type==='agent_settled'&&records.filter(item=>item.type==='agent_settled').length===count),
  async close(){child.stdin.end();assert.deepEqual(await deadline(exited,'EOF '+stderr),{code:0,signal:null},stderr);assert.equal(records.filter(record=>record.type==='extension_error').length,0);active=undefined;}};
}
async function entered(count){await deadline((async()=>{while(!(await traces()).some(record=>record.event==='entered'&&record.sequence===count))await new Promise(resolve=>setTimeout(resolve,10));})(),'provider entry');}
try{
 if(!forkScenario){
 const eof=open('owned-rpc-eof');const unpublished=eof.request('bash',{command:'rpc-shell-held',excludeFromContext:true});void unpublished.catch(()=>{});await deadline((async()=>{while(!(await traces()).some(row=>row.event==='shell-held'&&row.session==='owned-rpc-eof'))await new Promise(resolve=>setTimeout(resolve,10));})(),'EOF shell hook entry');await eof.close();assert.equal((await unpublished).data.cancelled,true);assert.equal((await unpublished).data.exitCode,130);await assert.rejects(readFile(path.join(cwd,'rpc-shell-effect')),{code:'ENOENT'});
 const first=open();await first.command('usage');await first.command('usage-stale');
 const external=(await first.request('get_session_stats',{includeAccounting:true})).data;
 assert.equal(external.cost,0.25);assert.equal(external.tokens.total,7);assert.equal(external.totalMessages,0);
 assert.deepEqual(external.accounting.active.externalUsage,{totalTokens:7,costUsd:0.25});
 await first.command('setup');const handled=await first.request('prompt',{message:'RPC_INPUT_HANDLE'});assert.equal(handled.data.disposition,'handled');assert.equal(first.records.filter(r=>r.type==='agent_start').length,0);const shell=await first.request('bash',{command:'rpc-shell-probe',excludeFromContext:true});assert.equal(shell.data.output,'RPC_NATIVE_SHELL');assert.equal(shell.data.exitCode,0);assert.equal(shell.data.cancelled,false);assert.equal(first.records.filter(r=>r.type==='bash_execution_update'&&r.id===shell.id).map(r=>r.delta).join(''),'RPC_NATIVE_SHELL');assert.equal(await readFile(path.join(cwd,'rpc-shell-effect'),'utf8'),'owned');await first.command('shell-retained');
 const heldShell=first.request('bash',{command:'rpc-shell-held',excludeFromContext:true});void heldShell.catch(()=>{});await deadline((async()=>{while(!(await traces()).some(row=>row.event==='shell-held'&&row.session==='owned-rpc'))await new Promise(resolve=>setTimeout(resolve,10));})(),'shell hook entry');await first.command('cancel-shell');const cancelledShell=await heldShell;assert.equal(cancelledShell.data.cancelled,true);assert.equal(cancelledShell.data.exitCode,130);assert.equal(cancelledShell.data.output,'');
 assert.equal(first.records.filter(r=>r.type==='agent_start').length,0);await assert.rejects(readFile(peerLog),{code:'ENOENT'});await first.command('refresh');assert.ok((await readFile(peerLog,'utf8')).includes('tools/list'));assert.equal(first.records.filter(r=>r.type==='agent_start').length,0);await first.command('quiet');await first.command('next');await first.request('get_available_models');await first.command('activity');assert.equal(first.records.filter(r=>r.type==='agent_start').length,0);
 await first.command('user');await first.waitSettled(1);await first.command('retained');await first.command('custom');await first.waitSettled(2);await first.command('select');
 await first.request('prompt',{message:'RPC_INPUT_BLOCK'});await entered(1);assert.equal((await first.request('steer',{message:'RPC_INPUT_HANDLE'})).data.disposition,'handled');for(const operation of ['steer','follow','activequiet'])await first.command(operation);await first.command('activity-busy');const waiter=first.command('wait-idle');await deadline((async()=>{while(!(await traces()).some(row=>row.event==='waiting'))await new Promise(resolve=>setTimeout(resolve,10));})(),'idle wait admission');await first.command('release');await first.waitSettled(3);await waiter;
 await first.request('prompt',{message:'RPC_INPUT_BLOCK'});await entered(2);await first.command('stop');await first.waitSettled(4);await first.command('verify');
 assert.ok(!first.records.some(record=>record.type==='selection:model'||record.type==='selection:thinking'));
 const messages=first.records.filter(r=>r.type==='message_end').map(r=>r.message);assert.equal(messages.filter(m=>m.role==='user').length,4);assert.equal(messages.filter(m=>m.role==='custom').length,4);assert.doesNotMatch(JSON.stringify(first.records.filter(r=>r.type==='queue_update'||r.type==='message_end')),/"FOLLOW"|RPC_JOURNAL_DETAILS/);assert.ok(messages.filter(m=>m.role==='custom').every(message=>message.blocks?.some(block=>block.type==='image')));
 assert.equal(messages.filter(m=>m.role==='assistant'&&m.usage?.totalTokens===2).length,5);await first.close();
 const restarted=open();await restarted.command('restored');
 assert.deepEqual((await restarted.request('get_session_stats',{includeAccounting:true})).data.accounting.history.externalUsage,mode==='durable'?{totalTokens:7,costUsd:0.25}:undefined);
 await restarted.close();assert.ok((await traces()).some(record=>record.event==='restored'));
 const provider=open('owned-rpc-provider');await provider.request('prompt',{message:'RPC_PROVIDER_PROBE'});await provider.waitSettled(1);assert.ok(provider.records.some(row=>row.type==='message_end'&&row.message.role==='assistant'&&row.message.content.some(block=>block.type==='text'&&block.text==='RPC_NATIVE_OVERLAY')));
 await provider.request('prompt',{message:'BASE_AFTER_PROVIDER'});await provider.waitSettled(2);assert.notEqual(provider.records.filter(row=>row.type==='message_end'&&row.message.role==='assistant').at(-1).message.content.filter(block=>block.type==='text').map(block=>block.text).join(''),'RPC_NATIVE_OVERLAY');await provider.close();
 const providerRows=await traces();assert.ok(providerRows.some(row=>row.event==='provider-admitted'&&row.source==='rpc'&&row.sessionId==='owned-rpc-provider'));assert.ok(providerRows.some(row=>row.event==='provider-physical'&&row.sessionId==='owned-rpc-provider'));assert.ok(providerRows.some(row=>row.event==='provider-restored'&&row.sessionId==='owned-rpc-provider'));
 }
 let independent;
 const navigation=open('owned-rpc-navigation');
 if(forkScenario){
  await navigation.command('session-veto-on');
  await navigation.command('session-veto-new');await navigation.command('session-veto-switch');
  assert.deepEqual((await traces()).filter(row=>row.event.startsWith('session-veto-')).map(row=>row.status),['refused','refused']);
  assert.deepEqual((await navigation.request('new_session')).data,{cancelled:true});
  assert.deepEqual((await navigation.request('switch_session',{sessionPath:'veto-target'})).data,{cancelled:true});
  await navigation.command('session-veto-off');
  assert.deepEqual((await traces()).filter(row=>row.event==='before-select').map(row=>[row.sessionId,row.reason,row.targetSessionId]),[
   ['owned-rpc-navigation','new',undefined],['owned-rpc-navigation','switch','veto-target'],
   ['owned-rpc-navigation','new',undefined],['owned-rpc-navigation','switch','veto-target'],
  ]);
 }
 await navigation.command('session-new');let createdId=(await traces()).find(row=>row.event==='session-created').sessionId;assert.equal((await navigation.request('get_state')).data.sessionId,createdId);await navigation.command('session-stale');await navigation.request('prompt',{message:'NATIVE_NAV_NEW_PROMPT'});await navigation.waitSettled(1);await navigation.request('prompt',{message:'NATIVE_TREE_ABANDONED'});await navigation.waitSettled(2);if(forkScenario)await navigation.command('session-tree-veto');await navigation.command('session-tree');await navigation.request('prompt',{message:'NATIVE_TREE_AFTER'});await navigation.waitSettled(3);if(forkScenario){await navigation.command('session-fork');assert.equal((await traces()).find(row=>row.event==='session-forked').text,'NATIVE_TREE_AFTER');await navigation.request('prompt',{message:'NATIVE_TREE_AFTER_FORK'});await navigation.waitSettled(4);await navigation.command('session-copy-fork');independent=(await traces()).find(row=>row.event==='session-copy-forked');createdId=independent.sessionId;assert.equal((await navigation.request('get_state')).data.sessionId,createdId);await navigation.request('prompt',{message:independent.text+'_COPY'});await navigation.waitSettled(5);}await navigation.command('session-clone');const clonedId=(await traces()).find(row=>row.event==='session-cloned').sessionId;assert.equal((await navigation.request('get_state')).data.sessionId,clonedId);await navigation.command('session-clone-context');await navigation.request('prompt',{message:'NATIVE_CLONE_AFTER'});await navigation.waitSettled(forkScenario?6:4);await navigation.command('session-return');assert.equal((await navigation.request('get_state')).data.sessionId,'owned-rpc-navigation');await navigation.request('prompt',{message:'NATIVE_NAV_OLD_PROMPT'});await navigation.waitSettled(forkScenario?7:5);await navigation.command('session-verify');await navigation.close();
 if(forkScenario){
  const [startup,...events]=(await traces()).filter(row=>row.event==='session-activated');
  assert.deepEqual(startup,{event:'session-activated',reason:'startup',sessionId:'owned-rpc-navigation'});
  assert.deepEqual((await traces()).filter(row=>row.reason==='quit'||row.event==='host-shutdown'),[
   {event:'session-deactivated',reason:'quit',sessionId:'owned-rpc-navigation'},{event:'host-shutdown'},
  ]);
  const created=(await traces()).find(row=>row.event==='session-created').sessionId;
  assert.deepEqual(events.map(({reason,previousSessionId,sessionId})=>[reason,previousSessionId,sessionId]),[
   ['new','owned-rpc-navigation',created],['fork',created,independent.sessionId],
   ['clone',independent.sessionId,clonedId],['switch',clonedId,'owned-rpc-navigation'],
  ]);
  assert.deepEqual((await traces()).filter(row=>(row.event==='session-deactivated'||row.event==='session-activated')&&!['startup','quit'].includes(row.reason)),events.flatMap(row=>[
   {event:'session-deactivated',sessionId:row.previousSessionId,reason:row.reason,nextSessionId:row.sessionId},row,
  ]));
 }
 if(mode==='durable'){if(forkScenario){const restoredSource=open(independent.sourceId);assert.ok(JSON.stringify((await restoredSource.request('get_messages')).data).includes('"content":"NATIVE_TREE_AFTER_FORK"'));await restoredSource.close();}const restoredNavigation=open(createdId);const restored=JSON.stringify((await restoredNavigation.request('get_messages')).data);assert.ok(restored.includes('NATIVE_NAV_NEW_PROMPT'));assert.ok(!restored.includes('NATIVE_NAV_OLD_PROMPT'));assert.ok(restored.includes('NATIVE_TREE_AFTER'));assert.ok(!restored.includes('NATIVE_TREE_ABANDONED'));await restoredNavigation.close();const restoredClone=open(clonedId),copy=JSON.stringify((await restoredClone.request('get_messages')).data);assert.ok(copy.includes('NATIVE_CLONE_AFTER'));assert.ok(copy.includes('NATIVE_TREE_AFTER'));assert.ok(!copy.includes('NATIVE_TREE_ABANDONED'));await restoredClone.close();}
 if(forkScenario&&mode==='durable')assert.deepEqual((await traces()).filter(row=>row.event==='session-activated'&&row.reason==='startup').map(row=>row.sessionId),['owned-rpc-navigation',independent.sourceId,createdId,clonedId]);
 assert.ok((await traces()).some(row=>row.event==='session-navigation-verified'));
 assert.deepEqual(JSON.parse(await readFile(path.join(agent,'settings.json'),'utf8')),{quietStartup:true});
 await rm(root,{recursive:true,force:true});console.log(JSON.stringify({result:forkScenario?'EXTENSION_HOST_FORK_RPC_OK':'EXTENSION_HOST_RPC_OK',mode,idle:true,queued:!forkScenario,quiet:!forkScenario,stop:!forkScenario,restart:true,sessionNavigation:true}));
}finally{active?.kill('SIGKILL');}
