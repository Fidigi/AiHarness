import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,mkdir,readFile,rm,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {stripVTControlCharacters} from './terminal-output.mjs';
import {JsonlSessionStore,ProjectTrustManager,SessionManager} from '@ai-harness/core';
const forkScenario=process.argv[3]==='fork',reloadScenario=process.argv[3]==='reload',markdownScenario=process.argv[3]==='markdown',completionScenario=process.argv[3]==='completion',focused=forkScenario||reloadScenario||markdownScenario||completionScenario,mode=process.argv[2];assert.ok(['print','json','regular','fullscreen'].includes(mode));
const root=await mkdtemp(path.join(os.tmpdir(),'aih-host-main-')),cwd=path.join(root,'work'),agent=path.join(root,'agent'),sessions=path.join(root,'sessions'),trace=path.join(root,'trace.jsonl'),entry=path.join(agent,'host.mjs');
console.log(JSON.stringify({root,mode,node:process.versions.node}));await mkdir(cwd);await mkdir(agent);
const peer=path.join(cwd,'peer.mjs'),peerLog=path.join(root,'peer.jsonl');await writeFile(peer,await readFile(process.env.AIH_TEST_MCP_PEER??new URL('../../../../core/src/mcp/fixtures/resource-server.mjs',import.meta.url)));
const themeFile=path.join(root,'fixture-theme.json'), workingGate=path.join(root,'working-ready');
if(reloadScenario)await writeFile(themeFile,JSON.stringify({name:'owned-palette',appearance:'light',colors:{accent:'#654321'}}));
const settingsBytes=JSON.stringify({quietStartup:true,compaction:{enabled:false},...(markdownScenario?{showCacheMissNotices:false}:{})});await writeFile(path.join(agent,'settings.json'),settingsBytes);
const trust=new ProjectTrustManager(path.join(agent,'trust.json'));await trust.load();await trust.trust(cwd);
if(markdownScenario){
 const store=new JsonlSessionStore(sessions),manager=new SessionManager({store}),session=await manager.create({id:'host-main',cwd});
 await manager.addMessage(session.id,{role:'assistant',content:'COLD_VISIBLE_ANSWER',blocks:[
  {type:'reasoning',text:'COLD_PRIVATE_REASONING_FIXTURE'},{type:'text',text:'COLD_VISIBLE_ANSWER'},
 ]});
 await manager.appendCustomEntry(session.id,'fixture:private',{text:'COLD_PRIVATE_NOT_DISPLAYED'});
 await manager.appendCustomMessage(session.id,'fixture:view','COLD_HIDDEN_NOT_DISPLAYED',{display:false});
 const visible=await manager.appendCustomMessage(session.id,'fixture:view','COLD_VISIBLE_RAW',{display:true});
 await manager.appendCustomMessage(session.id,'fixture:view','COLD_ABANDONED_NOT_DISPLAYED',{display:true});
 assert.equal((await manager.navigateTree(session.id,visible.id)).status,'navigated');
}
await writeFile(entry,`import assert from 'node:assert/strict';
import {appendFile,readFile} from 'node:fs/promises';
import {appendFileSync} from 'node:fs';
 import {randomUUID} from 'node:crypto';
import {MockProvider,executeShellCommand,CredentialRedactor} from '@ai-harness/core';
const trace=value=>appendFile(${JSON.stringify(trace)},JSON.stringify(value)+'\\n');let retainedTheme;let editorPhase=0,oldEditor,heldEditor,removeKey,removeHold,removeModal;let metadataReads=0;let retained,requests=0,selected,retainedSelection,originalSession,navigatedSession,retainedSession,treeInput,clonedSession,forkSourceSession;
const media={type:'image',mediaType:'image/png',url:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAYAAACzzX7wAAAAEklEQVR4nGN4JqLRgA8z0F4BAIunNEEAnTvfAAAAAElFTkSuQmCC'};
let releaseWait;const waitGate=new Promise(done=>releaseWait=done);
class Provider extends MockProvider {
 getPublishedModels(){metadataReads++;return ['fixture','selected'].map(id=>({id,name:id,capabilities:{imageInput:true,toolCalls:true,reasoning:true}}));}
 async streamChat(messages,chunk,complete,_error,options) {
  if(selected){assert.equal(options.model,'selected');assert.equal(options.thinking,selected.thinking);assert.deepEqual(options.tools.map(tool=>tool.name),['deferred_stop']);}
  const text=JSON.stringify(messages),last=messages.filter(m=>m.role==='user').at(-1)?.content;
  for(const message of messages)if(message.role==='user'&&/QUIET|NEXT|CUSTOM|STEER|FOLLOW|USER/u.test(message.content))assert.ok(message.blocks?.some(block=>block.type==='image'),'Missing actual rich model input: '+message.content);
  assert.ok(!text.includes('LIMIT_MARKER'));assert.ok(!text.includes('NEVER_RESTORE'));
  if(last==='SECOND')assert.ok(text.includes('NEXT_TOOL'));assert.ok(!text.includes('MAIN_JOURNAL_DETAILS'));
  if(last==='USER')await waitGate;
  await trace({event:'model',last,request:++requests});
  if(last==='INITIAL')assert.ok(messages.filter(message=>message.role==='user').at(-1).blocks?.some(block=>block.type==='image'),'Input image did not reach selected provider');
  if(last==='INITIAL'&&!messages.some(m=>m.role==='tool'&&m.name==='host_tool'))complete({content:'',toolCalls:[{id:'host',name:'host_tool',input:{}}],usage:{promptTokens:1,completionTokens:1,totalTokens:2}});
  else if(last==='STOP')complete({content:'',toolCalls:[{id:'stop',name:selected?'deferred_stop':'stop_tool',input:{}}],usage:{promptTokens:1,completionTokens:1,totalTokens:2}});
  else {await chunk('MAIN_HOST_ANSWER');complete({content:'MAIN_HOST_ANSWER',usage:{promptTokens:1,completionTokens:1,totalTokens:2}});}
 }
}
async function checkContext(ctx){const before=metadataReads,result=await ctx.hostControl.context.read();assert.equal(metadataReads,before);assert.ok(result.state.catalogue.commands.some(row=>row.name==='host'&&row.source==='extension'));assert.ok(result.state.catalogue.options.some(row=>row.name==='catalogue-fixture'));if(${JSON.stringify(['regular','fullscreen'].includes(mode))}){assert.ok(result.state.catalogue.commands.some(row=>row.name==='compact'&&row.source==='builtin'));assert.deepEqual(result.state.catalogue.modelPatterns,['hostmain/fixture']);assert.ok(result.state.catalogue.models.length>0);assert.ok(result.state.catalogue.models.every(row=>row.provider==='hostmain'&&row.id==='fixture'));}assert.equal(result.status,'accepted');assert.equal(result.state.tokens,ctx.sessionManager.estimateContextTokens(ctx.currentSessionId));assert.equal(result.state.contextWindow,ctx.sessionManager.getCompactionContextWindow(ctx.currentSessionId)??null);assert.ok(Object.isFrozen(result.state));assert.equal(result.state.settings.autoCompaction,false);assert.equal(result.state.settings.steeringMode,'one-at-a-time');assert.ok(Object.isFrozen(result.state.settings));if(result.state.systemPrompt!==undefined)assert.equal(typeof result.state.systemPrompt,'string');await trace({event:'context',tokens:result.state.tokens,window:result.state.contextWindow});}
export default async api=>{
 const factory=randomUUID();await trace({event:'factory',factory});let renderCount=0,customCount=0,removeMarkdown,removeCustom,removeWorking,removeThinking,removeToolOutputView;const toolStages=[],removeStages=[];
 if(${JSON.stringify(markdownScenario)})removeCustom=api.registerMessageRenderer('fixture:view',event=>{assert.equal(event.type,'fixture:view');assert.equal(event.sessionId,'host-main');customCount++;return 'CUSTOM_DISPLAY_ONLY '+event.text;});
 if(${JSON.stringify(markdownScenario)})removeMarkdown=api.registerMarkdownRenderer(async event=>{assert.equal(event.cwd,${JSON.stringify(cwd)});assert.equal(event.sessionId,'host-main');renderCount++;await trace({event:'markdown-render',count:renderCount,kind:event.kind,text:event.text});if(event.kind==='tool'){assert.equal(event.name,'markdown_tool');return '**DISPLAY_TOOL_MARKDOWN** '+event.text;}return '**DISPLAY_MARKDOWN** '+event.text;});
 removeKey=api.registerShortcut('f6',{description:'Owned editor shortcut',handler:async ctx=>{
  const editor=ctx.hostControl.editor;assert.ok(editor);const state=await editor.read();assert.equal(state.status,'accepted');const revision=state.state.revision;editorPhase++;
  if(editorPhase===1){assert.equal(state.state.text,'EDITOR_NATIVE_DRAFT');oldEditor=editor;assert.equal((await editor.apply({kind:'replace',text:'!INERT_SHELL\\n/INERT_COMMAND',revision})).status,'accepted');assert.equal((await editor.apply({kind:'replace',text:'STALE',revision})).status,'refused');}
  else if(editorPhase===2){assert.equal((await oldEditor.read()).status,'cancelled');assert.equal(state.state.text,'!INERT_SHELL\\n/INERT_COMMAND');assert.equal((await editor.apply({kind:'insert',text:' +EDITED',revision})).status,'accepted');}
  else{assert.equal((await heldEditor.read()).status,'cancelled');assert.ok(state.state.text.endsWith(' +EDITED'));assert.equal((await editor.apply({kind:'replace',text:'EDITOR_FINAL',revision})).status,'accepted');}
  const phase=editorPhase;setImmediate(()=>{void trace({event:'editor',phase});});
 }});
 api.registerShortcut('f1',{description:'Native help must win',handler:()=>{throw Error('Native binding was overridden');}});
 removeModal=api.registerShortcut('f8',{description:'Modal editor isolation',handler:async ctx=>{
  const editor=ctx.hostControl.editor,before=await editor.read();assert.equal(before.status,'accepted');
  const dialog=ctx.requestInteraction({kind:'input',title:'Editor isolation'});assert.equal((await editor.read()).status,'refused');dialog.close();await dialog;
  assert.equal((await editor.apply({kind:'replace',text:'UNSAFE',revision:before.state.revision})).status,'refused');const after=await editor.read();assert.equal(after.status,'accepted');assert.equal(after.state.text,before.state.text);setImmediate(()=>{void trace({event:'editor-modal'});});
 }});
 removeHold=api.registerShortcut('f7',{description:'Cancellable editor shortcut',handler:async ctx=>{heldEditor=ctx.hostControl.editor;await trace({event:'editor-held'});await new Promise(()=>{});}});
 if(${JSON.stringify(completionScenario)}){
  const release=${JSON.stringify(path.join(root,'completion-release'))};let count=0;
  const remove=api.registerDraftCompletion('ticket:',async draft=>{
    assert.ok(Object.isFrozen(draft));assert.equal(draft.sessionId,'host-main');assert.equal(draft.cwd,${JSON.stringify(cwd)});
    await trace({event:'completion',text:draft.text,cursor:draft.cursor,count:++count});
    if(draft.text==='ticket:hold'){while(!await readFile(release,'utf8').catch(()=>''))await new Promise(resolve=>setTimeout(resolve,10));await trace({event:'completion-late',aborted:draft.signal.aborted});return 'LATE_INSERTION';}
    if(draft.text==='ticket:invalid')return '\\n!FORBIDDEN';
    return 'COMPLETED';
  });
  api.registerCommand('completion-off',{description:'Retire draft completion',handler:()=>{remove();return 'COMPLETION_OFF';}});
  const removeEditorPaste=api.registerEditorPaste(async event=>{
    assert.ok(Object.isFrozen(event));assert.equal(event.cwd,${JSON.stringify(cwd)});assert.equal(event.sessionId,'host-main');
    await trace({event:'physical-paste',text:event.text});
    if(event.text==='hold paste'){
      while(!await readFile(release+'.physical','utf8').catch(()=>''))await new Promise(resolve=>setTimeout(resolve,10));
      await trace({event:'physical-paste-late',aborted:event.signal.aborted});return 'STALE_PHYSICAL_PASTE';
    }
    return 'EDITED:'+event.text;
  });
  api.registerCommand('physical-paste-off',{description:'Restore native paste',handler:()=>{removeEditorPaste();return 'PHYSICAL_PASTE_OFF';}});
  let disposeEditor;
  api.registerCommand('editor-view-on',{description:'Replace the terminal editor frame',handler:()=>{
    disposeEditor=api.registerEditorRenderer(event=>{
      assert.ok(Object.isFrozen(event));
      appendFileSync(${JSON.stringify(trace)},JSON.stringify({event:'editor-view',text:event.text,cursor:event.cursor})+'\\n');
      return {before:'EDIT_FRAME['+event.text.slice(0,event.cursor).toUpperCase(),after:event.text.slice(event.cursor).toUpperCase()+']'};
    });
    return 'EDITOR_VIEW_ON';
  }});
  api.registerCommand('editor-view-off',{description:'Restore the native frame',handler:()=>{disposeEditor();return 'EDITOR_VIEW_OFF';}});
  let disposeInput;
  api.registerCommand('editor-input-on',{description:'Install the editor input reducer',handler:()=>{
    disposeInput=api.registerEditorInput(event=>{
      assert.ok(Object.isFrozen(event)&&Object.isFrozen(event.key));
      appendFileSync(${JSON.stringify(trace)},JSON.stringify({event:'editor-input',key:event.key.name,text:event.text,cursor:event.cursor})+'\\n');
      if(event.key.text==='q')return {text:event.text.slice(0,event.cursor)+'Q!'+event.text.slice(event.cursor),cursor:event.cursor+2};
      if(event.key.name==='left')return {text:event.text,cursor:0};
      if(event.key.text==='z')return {text:'/exit',cursor:5};
    });
    return 'EDITOR_INPUT_ON';
  }});
  api.registerCommand('editor-input-off',{description:'Restore native key editing',handler:()=>{disposeInput();return 'EDITOR_INPUT_OFF';}});
  let retainedPaste;
  api.registerCommand('draft-proof',{description:'Edit the Main draft',handler:async(args,ctx,set,_view,paste)=>{
    if(args==='late'){retainedPaste('RETIRED_PASTE');return 'DRAFT_LATE_SETTLED';}
    if(args==='hold'){
      set('STALE_REPLACEMENT');await trace({event:'draft-held'});
      while(!await readFile(release+'.draft','utf8').catch(()=>''))await new Promise(resolve=>setTimeout(resolve,10));
      paste('STALE_PASTE');return 'DRAFT_HELD_SETTLED';
    }
    retainedPaste=paste;
    await trace({event:'draft-async'});
    set('/DRAFT_ONLY');paste('\\n!DO_NOT_EXECUTE');paste('');
    return 'DRAFT_WRITTEN';
  }});
  api.before('before:provider',data=>trace({event:'completion-model',text:data.messages.filter(message=>message.role==='user').at(-1)?.content}));
 }
 if(${JSON.stringify(markdownScenario)}){
  api.before('before:agent:settle',event=>event.round===0&&treeInput==='NATIVE_DISPLAY_NEXT'?{continuation:{type:'fixture:view',content:'NATIVE_CONTINUATION_SOURCE'}}:undefined);
  let panelCalls=0;api.registerUI({name:'fixture-panel',render:ctx=>'PANEL_FRAME_'+(++panelCalls)+' '+ctx.currentSessionId});
  removeToolOutputView=api.registerToolOutputView(false);
  removeWorking=api.registerUI({name:'fixture-working',placement:'working',frames:['WORK_A','WORK_B'],render:ctx=>{
    assert.equal(ctx.currentSessionId,'host-main');return 'WORKING_FRAME_ONLY';
  }});
  removeThinking=api.registerUI({name:'fixture-hidden-thinking',placement:'hidden-thinking',render:ctx=>{
    assert.equal(ctx.currentSessionId,'host-main');void trace({event:'hidden-thinking-frame'});return 'HIDDEN_THINKING_FRAME';
  }});
  let removeChrome=[];
  api.registerCommand('chrome-on',{description:'Set owned terminal chrome',handler:()=>{
    let header=0,footer=0,title=0;
    removeChrome=[api.registerUI({name:'head',placement:'header',render:()=> 'NATIVE_HEAD_'+(++header)}),api.registerUI({name:'foot',placement:'footer',render:()=> 'NATIVE_FOOT_'+(++footer)}),
      api.registerUI({name:'invalid-title',placement:'title',render:()=> 'INVALID_TITLE\\nLINE'}),api.registerUI({name:'title',placement:'title',render:()=> 'NATIVE_TAB_'+(++title)})];
  }});
  api.registerCommand('chrome-off',{description:'Withdraw owned terminal chrome',handler:()=>{for(const remove of removeChrome)remove();}});
  for(const stage of ['call','progress','result'])removeStages.push(api.registerToolRenderer('markdown_tool',stage,event=>{assert.equal(event.name,'markdown_tool');assert.equal(event.stage,stage);assert.equal(event.callId,'markdown-call');toolStages.push(stage);return 'STAGE_VIEW_'+stage+' '+event.text;}));
  api.registerTool({name:'markdown_tool',description:'Display-only tool fixture',execute:async(input,ctx)=>{assert.deepEqual(input,{native:'args'});await ctx.onProgress({version:1,content:'ORIGINAL_PROGRESS'});return {content:'TOOL_RAW_MARKDOWN'};}});
  api.registerProvider('markdown-host',{defaultConfig:{model:'mock-model-v1'},create:config=>{const provider=new MockProvider(config);provider.streamChat=async(messages,chunk,complete)=>{const last=messages.filter(message=>message.role==='user').at(-1)?.content,tool=messages.some(message=>message.role==='tool'&&String(message.content).includes('TOOL_RAW_MARKDOWN'));if(last==='NATIVE_DISPLAY_FIRST'&&!tool){
    while(!await readFile(${JSON.stringify(workingGate)},'utf8').catch(()=>''))await new Promise(done=>setTimeout(done,20));
    complete({content:'',toolCalls:[{id:'markdown-call',name:'markdown_tool',input:{native:'args'}}],usage:{promptTokens:1,completionTokens:1,totalTokens:2}});
  }else{if(last==='NATIVE_DISPLAY_FIRST'){
    await chunk('',{type:'reasoning_delta',data:{content:'PRIVATE_REASONING_FIXTURE'}});
    await chunk('',{type:'reasoning_delta',data:{content:' more private text'}});
  }await chunk('[Mock AI Response]');complete({content:'[Mock AI Response]',usage:{promptTokens:1,completionTokens:1,totalTokens:2}});}};return provider;}});
 }
 api.registerOption('catalogue-fixture',{type:'string',description:'Catalogue fixture',default:'native',completions:['native']});
 let providerProbe,providerSession,selectionVeto=false;
 api.before('before:provider',data=>{const last=data.messages.filter(message=>message.role==='user').at(-1)?.content;if(last?.startsWith('NATIVE_DISPLAY_')){treeInput=last;assert.ok(JSON.stringify(data.messages).includes('NATIVE_CUSTOM_SOURCE'));assert.ok(!JSON.stringify(data.messages).includes('CUSTOM_DISPLAY_ONLY'));assert.ok(!JSON.stringify(data.messages).includes('STAGE_VIEW_'));assert.ok(!JSON.stringify(data.messages).includes('DISPLAY_MARKDOWN'));assert.ok(!JSON.stringify(data.messages).includes('DISPLAY_TOOL_MARKDOWN'));assert.ok(!JSON.stringify(data.messages).includes('WORKING_FRAME_ONLY'));if(last==='NATIVE_DISPLAY_NEXT'){assert.ok(JSON.stringify(data.messages).includes('TOOL_RAW_MARKDOWN'));if(customCount===2)assert.ok(JSON.stringify(data.messages).includes('NATIVE_CONTINUATION_SOURCE'));}}if(last==='NATIVE_RELOAD_AFTER')treeInput=last;if(${JSON.stringify(reloadScenario)})return trace({event:'reload-physical',content:last,factory});if((last?.startsWith('NATIVE_TREE_')||last==='NATIVE_CLONE_AFTER'))treeInput=last;if(last==='NATIVE_TREE_AFTER_FORK')assert.ok(!data.messages.some(message=>message.content==='NATIVE_TREE_AFTER'));if(last==='NATIVE_TREE_AFTER_FORK_COPY'){assert.ok(!data.messages.some(message=>message.content==='NATIVE_TREE_AFTER_FORK'));assert.ok(JSON.stringify(data.messages).includes('NATIVE_NAV_NEW_PROMPT'));assert.ok(!JSON.stringify(data.messages).includes('NATIVE_TREE_ABANDONED'));}if(last==='NATIVE_TREE_AFTER'||last==='NATIVE_TREE_AFTER_FORK'||last==='NATIVE_CLONE_AFTER'){assert.ok(JSON.stringify(data.messages).includes('NATIVE_NAV_NEW_PROMPT'));assert.ok(!JSON.stringify(data.messages).includes('NATIVE_TREE_ABANDONED'));}});
 if(${JSON.stringify(forkScenario)}){
  // Fork witnesses exercise session ownership, not the mock model's random token pacing.
  api.registerProvider('mock',{overlay:true,defaultConfig:{model:'mock-model-v1'},create:(config,original)=>{
   assert.ok(original);
   const provider=new MockProvider(config);
   provider.streamChat=async(messages,chunk,complete,fail,options)=>{
    const content='[Mock AI Response]';
    const checkAbort=()=>{if(options?.signal?.aborted)throw new Error('Request aborted');};
    try{
     checkAbort();await chunk('',{type:'message_start',data:{mock:true}});
     for(let i=0;i<content.length;i++){
      checkAbort();await chunk(content[i],{type:'text_delta',data:{index:i}});
     }
     const promptTokens=messages.length*10,completionTokens=content.length/4;
     complete?.({content,model:'mock-model',usage:{promptTokens,completionTokens,totalTokens:promptTokens+completionTokens}});
    }catch(error){fail?.(error);}
   };
   return provider;
  }});
  api.before('before:session:branch',event=>{if(event.operation==='navigate'&&selectionVeto)return false;});
  api.on('session:tree',receipt=>trace({event:'tree-committed',...receipt}));
  api.before('before:session:select',async receipt=>{
   assert.ok(Object.isFrozen(receipt));
   await trace({event:'session-before-select',sessionId:receipt.sessionId,reason:receipt.reason,targetSessionId:receipt.targetSessionId});
   if(selectionVeto)return false;
  });
  api.on('session:activate',receipt=>trace({event:'session-activated',...receipt}));
  api.on('session:deactivate',receipt=>trace({event:'session-deactivated',...receipt}));
  api.on('system:shutdown',()=>trace({event:'host-shutdown'}));
 }
 api.on('agent:end',async()=>{if(providerProbe){const remove=providerProbe;providerProbe=undefined;remove();await trace({event:'provider-restored',sessionId:providerSession});}});
 api.before('before:input',async event=>{
  if(event.input.content==='PROVIDER_PROBE'){
   providerSession=event.sessionId;
   providerProbe=api.registerProvider('mock',{overlay:true,defaultConfig:{model:'mock-model-v1'},create:(config,original)=>{
    assert.ok(original);const provider=new MockProvider(config);
    provider.getPublishedModels=()=>[{id:'mock-model-v1',name:'Native live overlay',capabilities:{imageInput:false,reasoning:false,toolCalls:true}}];
    provider.streamChat=async(messages,chunk,complete,_error,options)=>{assert.equal(options.sessionId,providerSession);assert.equal(messages.filter(message=>message.role==='user').at(-1).content,'PROVIDER_PROBE');await trace({event:'provider-physical',sessionId:providerSession});await chunk('MAIN_NATIVE_OVERLAY');complete({content:'MAIN_NATIVE_OVERLAY',usage:{promptTokens:1,completionTokens:1,totalTokens:2}});};
    return provider;
   }});
   if(event.source==='terminal')assert.equal((await event.context.hostControl.selection.apply({kind:'model',provider:'mock',model:'mock-model-v1'})).status,'accepted');
   await trace({event:'provider-admitted',source:event.source,sessionId:providerSession});
  }
  if(event.input.content==='MAIN_INPUT_HANDLE'){if(event.source==='terminal')event.context.notify('MAIN_INPUT_HANDLED');await trace({event:'input-handled',source:event.source});return{handled:true};}
  if(event.input.content==='INPUT_INITIAL'){await trace({event:'input-replaced',source:event.source});return{input:{content:'INITIAL',blocks:[media]}};}
 });
 api.before('before:shell',async event=>{
  assert.equal(event.command,'native-shell-probe');assert.equal(event.cwd,${JSON.stringify(cwd)});
  assert.equal((await event.context.hostControl.activity.read()).state.idle,true);
  const result=await executeShellCommand({command:JSON.stringify(process.execPath)+' -e '+JSON.stringify("process.stdout.write('MAIN_NATIVE_SHELL')"),cwd:event.cwd,signal:event.signal,timeoutMs:event.timeoutMs,onOutput:(chunk,stream)=>event.write(chunk,stream)});
  await trace({event:'shell',exitCode:result.exitCode});return{result:{exitCode:result.exitCode}};
 });
 api.on('agent:end',event=>{if(event.sessionId===navigatedSession||event.sessionId===clonedSession)setImmediate(()=>{void trace({event:'navigation-settled',sessionId:event.sessionId,phase:treeInput});});const count=requests;setImmediate(()=>{void trace({event:'settled',count});});});
 api.on('agent:error',()=>{const count=requests;setImmediate(()=>{void trace({event:'stopped',count});});});
 api.on('selection:model',receipt=>{assert.ok(Object.isFrozen(receipt));return trace({event:'selection-model',...receipt});});
 api.on('selection:thinking',receipt=>{assert.ok(Object.isFrozen(receipt));return trace({event:'selection-thinking',...receipt});});
 api.registerProvider('hostmain',{defaultConfig:{model:'fixture'},create:config=>new Provider(config)});
 api.registerProvider('hostmain-selected',{defaultConfig:{model:'selected'},create:config=>new Provider(config)});
 api.before('before:agent',async data=>{if(data.input!=='HELD_ADMISSION')return;const signal=data.signal;if(signal.aborted)throw Error('withdrawn');let finish;const pending=new Promise(resolve=>{finish=resolve;});signal.addEventListener('abort',finish,{once:true});try{await trace({event:'held'});await pending;}finally{signal.removeEventListener('abort',finish);}throw Error('withdrawn');});
 api.registerMcpServer('refresh-fixture',${JSON.stringify({command:process.execPath,args:[peer],env:{MCP_RESOURCE_LOG:peerLog,MCP_RICH_TOOL:'yes'}})});
 const projectionSecrets=new CredentialRedactor();const accountProjection=api.registerOAuthProvider('tool-selection',{name:'Synthetic tool profile',login:()=>{throw Error('Unexpected login');},refreshToken:()=>{throw Error('Unexpected refresh');},getApiKey:()=>{throw Error('Unexpected key');},modifyModels:(rows,credential)=>{assert.equal(credential.accessToken,'SYNTHETIC_TOOL_ACCOUNT');return rows.filter(row=>row.id==='selected');}});
 api.registerTool({name:'host_tool',description:'Use actual session controls',execute:async(_args,ctx,signal)=>{
  assert.equal(ctx.hostControl.session,undefined);if(!${JSON.stringify(['regular','fullscreen'].includes(mode))})assert.equal(ctx.hostControl.editor,undefined);assert.equal((await ctx.hostControl.refreshMcp()).status,'accepted');
  for(const message of [{kind:'custom',type:'proof:quiettool',content:'QUIET_TOOL',triggerTurn:false},{kind:'user',content:'STEER',delivery:'steer'},{kind:'custom',type:'proof:follow',content:'FOLLOW',delivery:'followUp'},{kind:'custom',type:'proof:nexttool',content:'NEXT_TOOL',delivery:'nextTurn',display:false,details:{note:'MAIN_JOURNAL_DETAILS'}}])assert.equal((await ctx.hostControl.send({...message,blocks:[media]})).status,'accepted');
  assert.deepEqual((await ctx.hostControl.activity.read()).state,{idle:false,steering:1,followUp:2,nextTurn:1});await checkContext(ctx);
  const oauth=accountProjection.createSession({scope:ctx.hostControl.scope,signal,authorize:async()=>(await ctx.hostControl.activity.read()).status==='accepted',enroll:value=>projectionSecrets.add(value)});
  const rows=await oauth.projectModels(['fixture','selected'].map(id=>({id,name:id,capabilities:{imageInput:true,toolCalls:true,reasoning:true}})),{version:1,type:'oauth',accessToken:'SYNTHETIC_TOOL_ACCOUNT'});assert.equal(rows.length,1);
  retainedSelection=ctx.hostControl.selection;assert.ok(retainedSelection);assert.equal((await retainedSelection.apply({kind:'model',provider:'hostmain-selected',model:rows[0].id})).status,'accepted');assert.equal((await retainedSelection.apply({kind:'thinking',level:'max'})).status,'accepted');assert.equal((await retainedSelection.apply({kind:'tools',names:['deferred_stop','unknown']})).status,'accepted');const state=await retainedSelection.read();assert.equal(state.status,'accepted');selected=state.state;assert.deepEqual(selected.activeTools,['deferred_stop']);const meta=selected.toolMetadata.find(row=>row.name==='deferred_stop');assert.equal(meta.description,'Explicitly selected codemode stop');assert.equal(meta.exposure,'codemode');assert.equal(meta.parameters.type,'object');assert.ok(meta.extensionId);
  return{content:'HOST_TOOL_RESULT'};
 }});
 const stop=async(_args,ctx)=>{assert.equal((await ctx.hostControl.send({kind:'custom',type:'proof:discard',content:'NEVER_RESTORE',triggerTurn:false})).status,'accepted');const result=await ctx.hostControl.stop();await trace({event:'stop',status:result.status});return{content:result.status};};
 api.registerTool({name:'stop_tool',description:'Fresh-process stop without prior selection',execute:stop});
 api.registerTool({name:'deferred_stop',description:'Explicitly selected codemode stop',exposure:'codemode',parameters:{type:'object'},execute:stop});
 api.registerCommand('host',{description:'Owned session effects',handler:async(operation,ctx)=>{
  const control=ctx.hostControl;assert.ok(control);assert.equal(control.scope.cwd,ctx.cwd);assert.equal(control.scope.sessionId,ctx.currentSessionId);
  let status='accepted';
  if(operation==='display-start'){navigatedSession=ctx.currentSessionId;assert.equal(renderCount,0);assert.equal(customCount,0);assert.equal((await control.send({kind:'custom',type:'fixture:view',content:'NATIVE_CUSTOM_SOURCE',triggerTurn:false})).status,'accepted');assert.equal(customCount,1);}
  else if(operation==='display-passive'){removeWorking();removeThinking();removeToolOutputView();api.registerUI({name:'silent-working',placement:'working',render:()=>{void trace({event:'working-hidden'});return '';}});assert.equal(renderCount,2);assert.deepEqual(toolStages,['call','progress','result']);const raw=JSON.stringify(await ctx.sessionManager.getRawEntries(ctx.currentSessionId));assert.ok(!raw.includes('DISPLAY_MARKDOWN'));assert.ok(!raw.includes('DISPLAY_TOOL_MARKDOWN'));assert.ok(!raw.includes('WORKING_FRAME_ONLY'));assert.ok(!raw.includes('HIDDEN_THINKING_FRAME'));assert.ok(raw.includes('PRIVATE_REASONING_FIXTURE'));assert.ok(raw.includes('TOOL_RAW_MARKDOWN'));assert.ok(!raw.includes('STAGE_VIEW_'));assert.ok(raw.includes('ORIGINAL_PROGRESS'));assert.ok(raw.includes('NATIVE_CUSTOM_SOURCE'));assert.ok(!raw.includes('CUSTOM_DISPLAY_ONLY'));assert.equal(customCount,1);}
  else if(operation==='display-remove'){assert.equal(renderCount,4);assert.equal(customCount,2);assert.ok(!JSON.stringify(await ctx.sessionManager.getRawEntries(ctx.currentSessionId)).includes('CUSTOM_DISPLAY_ONLY')); removeMarkdown();removeCustom();removeStages.forEach(remove=>remove());}
  else if(operation==='display-final'){assert.equal(renderCount,4);assert.ok(!JSON.stringify(await ctx.sessionManager.getRawEntries(ctx.currentSessionId)).includes('DISPLAY_MARKDOWN'));}
  else if(operation==='reload-before'||operation==='reload-after'){await trace({event:operation,factory,sessionId:ctx.currentSessionId});if(operation==='reload-after')navigatedSession=ctx.currentSessionId;}
  else if(operation==='theme-apply'){
   const frame=await control.theme.read();assert.equal(frame.status,'accepted');assert.equal(frame.current,'dark');
   assert.ok(Object.isFrozen(frame.names));assert.ok(frame.names.includes('fixture-theme'));assert.ok(!JSON.stringify(frame).includes(ctx.cwd));
   assert.equal((await control.theme.select(${JSON.stringify(themeFile)})).status,'refused');
   retainedTheme=control.theme;assert.equal((await retainedTheme.select('fixture-theme')).status,'accepted');
   assert.equal((await retainedTheme.read()).current,'owned-palette');
  }
  else if(operation==='theme-stale')assert.equal((await retainedTheme.select('light')).status,'cancelled');
  else if(operation==='reload-now'){retainedSession=control.session;const result=await retainedSession.apply({kind:'reload'});status=result.status;if(status==='cancelled')assert.equal((await retainedSession.apply({kind:'new'})).status,'cancelled');else if(status==='accepted')assert.equal((await control.activity.read()).status,'accepted');}
  else if(operation==='editor-verify'){const value=await control.editor.read();assert.equal(value.status,'accepted');assert.equal(value.state.text,'');assert.equal((await oldEditor.read()).status,'cancelled');assert.equal(requests,0);}
  else if(operation==='editor-disable'){removeKey();removeHold();removeModal();}
  else if(operation==='editor-disabled'){assert.equal(editorPhase,0);}
  else if(operation==='nav-veto-on'){await ctx.sessionManager.create({id:'veto-target',cwd:ctx.cwd,workspaceId:ctx.workspaceId});selectionVeto=true;}
  else if(operation==='nav-veto-new'||operation==='nav-veto-switch'){
   const action=operation==='nav-veto-new'?{kind:'new'}:{kind:'switch',sessionId:'veto-target'};
   status=(await control.session.apply(action)).status;
  }
  else if(operation==='nav-veto-off'){
   assert.equal(ctx.currentSessionId,'host-main');assert.deepEqual(ctx.sessionManager.list().map(session=>session.id).sort(),['host-main','veto-target']);
   selectionVeto=false;
  }
  else if(operation==='nav-new'){originalSession=ctx.currentSessionId;retainedSession=control.session;assert.ok(retainedSession);const result=await retainedSession.apply({kind:'new'});assert.equal(result.status,'accepted');navigatedSession=result.sessionId;assert.notEqual(originalSession,navigatedSession);assert.equal(ctx.currentSessionId,originalSession);assert.notEqual((await retainedSession.apply({kind:'new'})).status,'accepted');await trace({event:'navigation-created',sessionId:navigatedSession});}
  else if(operation==='nav-context'){assert.equal(ctx.currentSessionId,navigatedSession);assert.equal((await retainedSession.apply({kind:'new'})).status,'cancelled');}
  else if(operation==='nav-tree-veto'){
   const source=ctx.sessionManager.get(ctx.currentSessionId),leaf=source.activeLeafId;
   const target=source.messages.find(message=>message.content==='NATIVE_NAV_NEW_PROMPT').id;
   selectionVeto=true;
   try{status=(await control.session.apply({kind:'navigate',entryId:target})).status;assert.equal(source.activeLeafId,leaf);}
   finally{selectionVeto=false;}
  }
  else if(operation==='nav-tree'){
   const source=ctx.sessionManager.get(ctx.currentSessionId),previousEntryId=source.activeLeafId;
   const target=source.messages.find(message=>message.content==='NATIVE_NAV_NEW_PROMPT').id;
   assert.equal((await control.session.apply({kind:'navigate',entryId:target})).status,'accepted');
   if(${JSON.stringify(forkScenario)}){
    const rows=(await readFile(${JSON.stringify(trace)},'utf8')).trim().split('\\n').map(line=>JSON.parse(line));
    assert.deepEqual(rows.filter(row=>row.event==='tree-committed'),[{event:'tree-committed',sessionId:source.id,previousEntryId,entryId:target}]);
   }
   assert.equal((await control.session.apply({kind:'new'})).status,'cancelled');
  }
  else if(operation==='nav-fork'){const target=ctx.sessionManager.get(ctx.currentSessionId).messages.find(message=>message.content==='NATIVE_TREE_AFTER').id;const result=await control.session.apply({kind:'forkBefore',entryId:target});assert.equal(result.status,'accepted');assert.equal(result.text,'NATIVE_TREE_AFTER');assert.equal((await control.session.apply({kind:'new'})).status,'cancelled');assert.ok(!ctx.sessionManager.get(ctx.currentSessionId).messages.some(message=>message.content==='NATIVE_TREE_AFTER'));assert.ok(JSON.stringify(await ctx.sessionManager.getRawEntries(ctx.currentSessionId)).includes('NATIVE_TREE_AFTER'));}
  else if(operation==='nav-fork-copy'){const source=ctx.sessionManager.get(navigatedSession),before=JSON.stringify(source.messages),target=source.messages.find(message=>message.content==='NATIVE_TREE_AFTER_FORK').id;const result=await control.session.apply({kind:'fork',entryId:target});assert.equal(result.status,'accepted');assert.equal(result.text,'NATIVE_TREE_AFTER_FORK');assert.notEqual(result.sessionId,navigatedSession);assert.equal(JSON.stringify(source.messages),before);forkSourceSession=navigatedSession;navigatedSession=result.sessionId;assert.notEqual((await control.session.apply({kind:'new'})).status,'accepted');}
  else if(operation==='nav-clone'){assert.equal(ctx.currentSessionId,navigatedSession);const source=ctx.sessionManager.get(navigatedSession),before=JSON.stringify(source.messages),ids=source.messages.map(message=>message.id);retainedSession=control.session;const result=await retainedSession.apply({kind:'clone'});assert.equal(result.status,'accepted');clonedSession=result.sessionId;assert.notEqual(clonedSession,navigatedSession);const copy=ctx.sessionManager.get(clonedSession);assert.equal(JSON.stringify(source.messages),before);assert.ok(copy.messages.every(message=>!ids.includes(message.id)));assert.deepEqual(copy.messages.map(message=>message.content),source.messages.map(message=>message.content));assert.notEqual((await retainedSession.apply({kind:'new'})).status,'accepted');}
  else if(operation==='nav-clone-context'){assert.equal(ctx.currentSessionId,clonedSession);assert.equal((await retainedSession.apply({kind:'clone'})).status,'cancelled');}
  else if(operation==='nav-return'){assert.equal(ctx.currentSessionId,clonedSession??navigatedSession);assert.equal((await control.session.apply({kind:'switch',sessionId:originalSession})).status,'accepted');}
  else if(operation==='nav-verify'){assert.equal(ctx.currentSessionId,originalSession);assert.ok(JSON.stringify(ctx.sessionManager.get(navigatedSession).messages).includes('NATIVE_NAV_NEW_PROMPT'));assert.ok(!JSON.stringify(ctx.sessionManager.get(originalSession).messages).includes('NATIVE_NAV_NEW_PROMPT'));const active=JSON.stringify(ctx.sessionManager.get(navigatedSession).messages);assert.ok(active.includes('NATIVE_TREE_AFTER'));assert.ok(!active.includes('NATIVE_TREE_ABANDONED'));assert.ok(JSON.stringify(await ctx.sessionManager.getRawEntries(forkSourceSession??navigatedSession)).includes('NATIVE_TREE_ABANDONED'));if(forkSourceSession)assert.ok(!JSON.stringify(await ctx.sessionManager.getRawEntries(navigatedSession)).includes('NATIVE_TREE_ABANDONED'));assert.ok(!active.includes('NATIVE_CLONE_AFTER'));const copy=JSON.stringify(ctx.sessionManager.get(clonedSession).messages);assert.ok(copy.includes('NATIVE_CLONE_AFTER'));assert.ok(copy.includes('NATIVE_TREE_AFTER'));assert.ok(!copy.includes('NATIVE_TREE_ABANDONED'));}
  else if(operation==='activity'){assert.deepEqual(await control.session.waitForIdle(),{status:'accepted',sessionId:ctx.currentSessionId});await checkContext(ctx);const result=await control.activity.read();assert.equal(result.status,'accepted');assert.deepEqual(result.state,{idle:true,steering:0,followUp:0,nextTurn:1});}
  else if(operation==='selection-retained')status=(await retainedSelection.apply({kind:'tools',names:[]})).status;
  else if(operation==='retained'){assert.equal((await retained.refreshMcp()).status,'cancelled');status=(await retained.send({kind:'user',content:'STALE'})).status;}
  else if(operation==='refresh')status=(await control.refreshMcp()).status;
  else if(operation==='scope'){try{await ctx.sessionManager.update(ctx.currentSessionId,{cwd:'/foreign'});assert.equal((await control.send({kind:'user',content:'FOREIGN'})).status,'refused');}finally{await ctx.sessionManager.update(ctx.currentSessionId,{cwd:ctx.cwd});}}
  else if(operation==='limit'){for(let index=0;index<100;index++)assert.equal((await control.send({kind:'custom',type:'proof:limit',content:'LIMIT_MARKER',delivery:'nextTurn'})).status,'accepted');assert.equal((await control.send({kind:'custom',type:'proof:limit',content:'overflow',delivery:'nextTurn'})).status,'refused');}
  else {retained=control;const messages={quiet:{kind:'custom',type:'proof:quiet',content:'QUIET'},next:{kind:'custom',type:'proof:next',content:'NEXT_IDLE',delivery:'nextTurn'},user:{kind:'user',content:'USER'},custom:{kind:'custom',type:'proof:idle',content:'CUSTOM',triggerTurn:true},held:{kind:'user',content:'HELD_ADMISSION'}};status=(await control.send({...messages[operation],blocks:[media]})).status;if(operation==='user'&&status==='accepted'){const waiting=control.session.waitForIdle();releaseWait();assert.equal((await waiting).status,'accepted');assert.equal((await control.activity.read()).state.idle,true);}}
  await trace({event:'command',operation,status});return 'HOST_COMMAND '+operation+' '+status;
 }});
 if(${JSON.stringify(reloadScenario)}){
  api.on('session:activate',({sessionId,reason})=>{if(reason==='reload')return trace({event:'reload-activated',factory,sessionId,reason});});
  api.on('session:deactivate',async ({sessionId,reason})=>{
   if(reason!=='reload')return;
   assert.throws(()=>api.registerOption('retired-reload',{type:'boolean',description:'Must not register'}));
   if(retainedSession)assert.equal((await retainedSession.apply({kind:'new'})).status,'cancelled');
   await trace({event:'reload-deactivated',factory,sessionId,reason});
  });
  api.on('session:deactivate',()=>trace({event:'unsubscribed-reload'}))();
  const rows=(await readFile(${JSON.stringify(trace)},'utf8')).trim().split('\\n').map(line=>JSON.parse(line));if(rows.filter(row=>row.event==='factory').length>1){await trace({event:'reload-held',factory});while(!await readFile(${JSON.stringify(path.join(root,'reload-release'))},'utf8').catch(()=>''))await new Promise(resolve=>setTimeout(resolve,10));}}
};`);
const command=process.env.AIH_EXT_COMMAND,tty=['regular','fullscreen'].includes(mode),env={PATH:process.env.PATH,HOME:path.join(root,'home'),AI_HARNESS_AGENT_DIR:agent,TERM:'xterm-256color',NO_COLOR:'1'};
const args=[...(command?[]:[fileURLToPath(new URL('../../../dist/index.js',import.meta.url))]),'--offline','--no-context-files','--no-extensions','-e','builtin:mcp','-e',entry,'--no-builtin-tools','--model',markdownScenario?'markdown-host/mock-model-v1':focused?'mock/mock-model-v1':'hostmain/fixture','--session-dir',sessions,'--session-id','host-main',...(reloadScenario?['--theme-source',themeFile]:[]),...(tty?['--models',markdownScenario?'markdown-host/mock-model-v1':focused?'mock/mock-model-v1':'hostmain/fixture','--tui-mode',mode,'--verbose','--theme','dark']:mode==='print'?['--print']:['--mode','json'])];
let child,terminal,exit,output='',stderr='';
const traces=async()=>(await readFile(trace,'utf8').catch(()=>'' )).split('\n').filter(Boolean).map(line=>JSON.parse(line));
async function waitFor(predicate){const until=Date.now()+8000;while(!await predicate()){assert.ok(Date.now()<until&&!exit,JSON.stringify({mode,exit,output:stripVTControlCharacters(output).slice(-8000),stderr,predicate:predicate.toString()}));await new Promise(resolve=>setTimeout(resolve,10));}}
// A cached footer is not a settlement acknowledgement. Native lifecycle receipts cross the event-loop boundary before accepting more TTY input.
async function settledModels(count){await waitFor(async()=>{const text=stripVTControlCharacters(output),last=text.lastIndexOf('MAIN_HOST_ANSWER');return (await traces()).some(row=>row.event==='settled'&&row.count===count)&&last>=0&&text.indexOf('editor ready',last)>=0;});}
async function commandDone(operation,status,offset){await waitFor(async()=>(await traces()).some(row=>row.event==='command'&&row.operation===operation&&row.status===status));await waitFor(()=>{const text=stripVTControlCharacters(output.slice(offset)),marker=text.lastIndexOf('HOST_COMMAND '+operation+' '+status);return marker>=0&&text.indexOf('editor ready',marker)>=0;});}
async function host(operation,status='accepted'){const offset=output.length;terminal.write('/host '+operation+'\r');await commandDone(operation,status,offset);}
async function headless(prompts,selectedArgs=args){
 output='';stderr='';child=spawn(command??process.execPath,[...selectedArgs,...prompts],{cwd,env,stdio:['ignore','pipe','pipe']});child.stdout.on('data',chunk=>{output+=chunk;});child.stderr.on('data',chunk=>{stderr+=chunk;});
 const timer=setTimeout(()=>child.kill('SIGKILL'),10000);const result=await new Promise(resolve=>child.once('close',(code,signal)=>resolve({code,signal})));clearTimeout(timer);child=undefined;return result;
}
try{
 if(tty){
  const pty=await import(process.env.AIH_TEST_MODULES_ROOT?pathToFileURL(path.join(process.env.AIH_TEST_MODULES_ROOT,'node-pty/lib/index.js')).href:'node-pty');
  terminal=pty.spawn(command??process.execPath,args,{cwd,env,cols:160,rows:40});terminal.onData(text=>{output+=text;});terminal.onExit(result=>{exit=result;});await waitFor(()=>stripVTControlCharacters(output).includes('editor ready'));
  if(completionScenario){
   terminal.write('/completi\t');await waitFor(()=>stripVTControlCharacters(output).includes('/completion-off'));
   terminal.write('\x15');terminal.write(' !echo ticket:\t');await waitFor(()=>output.includes('!echo ticket:'));terminal.write('\x15');
   terminal.write('ticket:suffix');terminal.write('\x1b[D'.repeat(6));
   await waitFor(()=>output.includes('ticket:suffix'));assert.equal((await traces()).filter(row=>row.event==='completion').length,0);
   terminal.write('\t');await waitFor(()=>stripVTControlCharacters(output).includes('ticket:COMPLETEDsuffix'));
   assert.deepEqual((await traces()).filter(row=>row.event==='completion'),[{event:'completion',text:'ticket:suffix',cursor:7,count:1}]);
   assert.ok(!(await traces()).some(row=>row.event==='completion-model'));
   const undoAt=output.length;terminal.write('\x1a');await waitFor(()=>stripVTControlCharacters(output.slice(undoAt)).includes('ticket:suffix'));
   terminal.write('\x15');terminal.write('ticket:invalid\t');await waitFor(async()=>(await traces()).some(row=>row.event==='completion'&&row.count===2));
   terminal.write('\x15');terminal.write('ticket:hold\t');await waitFor(async()=>(await traces()).some(row=>row.event==='completion'&&row.count===3));
   terminal.write('X');await waitFor(()=>output.includes('ticket:holdX'));await writeFile(path.join(root,'completion-release'),'yes');
   await waitFor(async()=>(await traces()).some(row=>row.event==='completion-late'&&row.aborted));
   const readyAfter=async (offset,marker)=>waitFor(()=>{const text=stripVTControlCharacters(output.slice(offset)),at=text.lastIndexOf(marker);return at>=0&&text.indexOf('editor ready',at)>=0;});
   const settled=async count=>waitFor(async()=>(await traces()).filter(row=>row.event==='settled').length>=count);
   let offset=output.length;terminal.write('\r');await settled(1);await readyAfter(offset,'[Mock AI Response]');
   offset=output.length;terminal.write('/completion-off\r');await readyAfter(offset,'COMPLETION_OFF');
   offset=output.length;terminal.write('ticket:released\t\r');await settled(2);await readyAfter(offset,'[Mock AI Response]');
   assert.deepEqual((await traces()).filter(row=>row.event==='completion-model').map(row=>row.text),['ticket:holdX','ticket:released']);
   assert.equal((await traces()).filter(row=>row.event==='completion').length,3);assert.ok(!output.includes('LATE_INSERTION')&&!output.includes('FORBIDDEN'));
   offset=output.length;terminal.write('/draft-proof\r');
   await waitFor(()=>{const text=stripVTControlCharacters(output.slice(offset));return text.includes('DRAFT_WRITTEN')&&text.includes('/DRAFT_ONLY')&&text.includes('!DO_NOT_EXECUTE');});
   assert.equal((await traces()).filter(row=>row.event==='completion-model').length,2);
   terminal.write('\x15');
   offset=output.length;terminal.write('/draft-proof late\r');await readyAfter(offset,'DRAFT_LATE_SETTLED');
   assert.ok(!output.slice(offset).includes('RETIRED_PASTE'));
   offset=output.length;terminal.write('/draft-proof hold\r');await waitFor(async()=>(await traces()).some(row=>row.event==='draft-held'));
   terminal.write('NEWER_OPERATOR_DRAFT');await waitFor(()=>output.slice(offset).includes('NEWER_OPERATOR_DRAFT'));
   await writeFile(path.join(root,'completion-release.draft'),'yes');await readyAfter(offset,'DRAFT_HELD_SETTLED');
   assert.ok(!output.slice(offset).includes('STALE_REPLACEMENT')&&!output.slice(offset).includes('STALE_PASTE'));
   terminal.write('\r');await settled(3);
   assert.equal((await traces()).filter(row=>row.event==='completion-model').at(-1)?.text,'NEWER_OPERATOR_DRAFT');
   await readyAfter(offset,'[Mock AI Response]');
   const paste=text=>terminal.write('\x1b[200~'+text+'\x1b[201~');
   offset=output.length;paste('physical\n!inert');
   await waitFor(()=>{const text=stripVTControlCharacters(output.slice(offset));return text.includes('EDITED:physical')&&text.includes('!inert');});
   terminal.write('\x15');paste('hold paste');
   await waitFor(async()=>(await traces()).some(row=>row.event==='physical-paste'&&row.text==='hold paste'));
   terminal.write('NEWER_AFTER_PASTE');await waitFor(()=>output.slice(offset).includes('NEWER_AFTER_PASTE'));
   await writeFile(path.join(root,'completion-release.physical'),'yes');
   await waitFor(async()=>(await traces()).some(row=>row.event==='physical-paste-late'&&row.aborted));
   assert.ok(!output.slice(offset).includes('STALE_PHYSICAL_PASTE'));
   terminal.write('\x15');offset=output.length;terminal.write('/physical-paste-off\r');await readyAfter(offset,'PHYSICAL_PASTE_OFF');
   offset=output.length;paste('native paste');await waitFor(()=>output.slice(offset).includes('native paste'));assert.ok(!output.slice(offset).includes('EDITED:native paste'));
   assert.deepEqual((await traces()).filter(row=>row.event==='physical-paste').map(row=>row.text),['physical\n!inert','hold paste']);
   terminal.write('\x15');
   offset=output.length;terminal.write('/editor-view-on\r');await readyAfter(offset,'EDITOR_VIEW_ON');
   const lastFrame=()=>stripVTControlCharacters(output.slice(output.lastIndexOf(mode==='fullscreen'?'\x1b[2J\x1b[H':'\x1b[0J')));
   terminal.write('raw-editor');
   await waitFor(()=>lastFrame().includes('EDIT_FRAME[RAW-EDITOR]'));
   assert.ok(!lastFrame().includes('raw-editor'));
   terminal.write('\x1b[D');
   await waitFor(async()=>(await traces()).some(row=>row.event==='editor-view'&&row.text==='raw-editor'&&row.cursor===9)
     &&(mode==='fullscreen'?output.endsWith('\x1b[2D'):/\x1b\[21G$/.test(output))&&lastFrame().includes('EDIT_FRAME[RAW-EDITOR]'));
   const count=(await traces()).filter(row=>row.event==='editor-view').length;
   const before=output.length;terminal.resize(140,36);await waitFor(()=>output.length>before&&lastFrame().includes('EDIT_FRAME[RAW-EDITOR]'));
   assert.equal((await traces()).filter(row=>row.event==='editor-view').length,count);
   offset=output.length;terminal.write('\r');await settled(4);await readyAfter(offset,'[Mock AI Response]');
   assert.equal((await traces()).filter(row=>row.event==='completion-model').at(-1)?.text,'raw-editor');
   offset=output.length;terminal.write('/editor-view-off\r');await readyAfter(offset,'EDITOR_VIEW_OFF');
   assert.ok(!lastFrame().includes('EDIT_FRAME['));
   const afterDisposal=(await traces()).filter(row=>row.event==='editor-view').length;
   terminal.write('native-editor-restored');await waitFor(()=>lastFrame().includes('native-editor-restored'));
   assert.equal((await traces()).filter(row=>row.event==='editor-view').length,afterDisposal);
   terminal.write('\x15');
   offset=output.length;terminal.write('/editor-input-on\r');await readyAfter(offset,'EDITOR_INPUT_ON');
   offset=output.length;terminal.write('abq\x1b[Dqz\r');await settled(5);await readyAfter(offset,'[Mock AI Response]');
   assert.equal((await traces()).filter(row=>row.event==='completion-model').at(-1)?.text,'Q!zabQ!');
   const keyRows=(await traces()).filter(row=>row.event==='editor-input');
   assert.deepEqual(keyRows.map(row=>row.key),['a','b','q','left','q','z']);
   assert.deepEqual(keyRows.map(row=>row.cursor),[0,1,2,4,0,2]);
   offset=output.length;terminal.write('/editor-input-off\r');await readyAfter(offset,'EDITOR_INPUT_OFF');
   offset=output.length;terminal.write('aq\r');await settled(6);await readyAfter(offset,'[Mock AI Response]');
   assert.equal((await traces()).filter(row=>row.event==='completion-model').at(-1)?.text,'aq');
   assert.equal((await traces()).filter(row=>row.event==='editor-input').length,6);
  }
  if(!focused){
  terminal.write('EDITOR_NATIVE_DRAFT');terminal.write('\x1b[17~');await waitFor(async()=>(await traces()).some(row=>row.event==='editor'&&row.phase===1));terminal.write('\x1b[17~');await waitFor(async()=>(await traces()).some(row=>row.event==='editor'&&row.phase===2));terminal.write('\x1b[18~');await waitFor(async()=>(await traces()).some(row=>row.event==='editor-held'));terminal.write('\x1b[17~');terminal.write('\x03');terminal.write('\x1b[17~');await waitFor(async()=>(await traces()).some(row=>row.event==='editor'&&row.phase===3));terminal.write('\x1b[19~');await waitFor(async()=>(await traces()).some(row=>row.event==='editor-modal'));const hotkeysAt=output.length;terminal.write('\x1bOP');terminal.write('Owned editor shortcut\r');await waitFor(()=>{const text=stripVTControlCharacters(output.slice(hotkeysAt));return text.includes('Hotkeys 1/')&&text.includes('extension:');});terminal.write('\x1bOP');terminal.write('\x15');await host('editor-verify');assert.equal((await traces()).filter(row=>row.event==='model').length,0);
  const inputAt=output.length;terminal.write('MAIN_INPUT_HANDLE\r');await waitFor(()=>{const text=stripVTControlCharacters(output.slice(inputAt)),marker=text.lastIndexOf('MAIN_INPUT_HANDLED');return marker>=0&&text.indexOf('editor ready',marker)>=0;});assert.equal((await traces()).filter(row=>row.event==='model').length,0);
  const shellAt=output.length;terminal.write('!native-shell-probe\r');await waitFor(()=>{const text=stripVTControlCharacters(output.slice(shellAt)),marker=text.lastIndexOf('MAIN_NATIVE_SHELL');return marker>=0&&text.indexOf('editor ready',marker)>=0;});assert.ok((await traces()).some(row=>row.event==='shell'&&row.exitCode===0));assert.equal((await traces()).filter(row=>row.event==='model').length,0);
  await host('scope');await host('limit');const before=output.length;terminal.write('/reload\r');await waitFor(()=>{const text=stripVTControlCharacters(output.slice(before)),marker=text.lastIndexOf('Reloaded ');return marker>=0&&text.indexOf('editor ready',marker)>=0;});
  await host('editor-disable');terminal.write('\x1b[17~');await host('editor-disabled');
  const catalogueAt=output.length;terminal.write('/model list\r');await waitFor(()=>{const text=stripVTControlCharacters(output.slice(catalogueAt)),marker=text.lastIndexOf('Current Model:');return marker>=0&&text.indexOf('editor ready',marker)>=0;});await host('quiet');await host('next');await host('activity');assert.equal((await traces()).filter(row=>row.event==='model').length,0);await host('refresh');assert.ok((await readFile(peerLog,'utf8')).includes('tools/list'));assert.equal((await traces()).filter(row=>row.event==='model').length,0);await host('user');await settledModels(1);await host('retained','cancelled');await host('custom');await settledModels(2);
  terminal.write('INPUT_INITIAL\r');await settledModels(5);terminal.write('SECOND\r');await settledModels(6);await host('selection-retained','cancelled');
  const heldAt=output.length;terminal.write('/host held\r');await waitFor(async()=>(await traces()).some(row=>row.event==='held'));terminal.write('\x03');await commandDone('held','cancelled',heldAt);await waitFor(async()=>(await traces()).some(row=>row.event==='stopped'&&row.count===6));assert.equal((await traces()).filter(row=>row.event==='model').length,6);
  const refusedAt=output.length;terminal.write('/trust refuse\r');await waitFor(()=>{const text=stripVTControlCharacters(output.slice(refusedAt)),marker=text.lastIndexOf('Refus enregistré');return marker>=0&&text.indexOf('editor ready',marker)>=0;});await host('user','refused');await host('refresh','refused');assert.equal((await traces()).filter(row=>row.event==='model').length,6);
  const allowedAt=output.length;terminal.write('/trust allow\r');await waitFor(()=>{const text=stripVTControlCharacters(output.slice(allowedAt)),marker=text.lastIndexOf('Projet approuvé');return marker>=0&&text.indexOf('editor ready',marker)>=0;});
  const stopAt=output.length;terminal.write('STOP\r');await waitFor(async()=>{const text=stripVTControlCharacters(output.slice(stopAt)),marker=text.lastIndexOf('Tool execution interrupted.');return (await traces()).some(row=>row.event==='stopped'&&row.count===7)&&marker>=0&&text.indexOf('editor ready',marker)>=0;});terminal.write('AFTER_STOP\r');await settledModels(8);
  const providerAt=output.length;terminal.write('PROVIDER_PROBE\r');await waitFor(()=>{const text=stripVTControlCharacters(output.slice(providerAt)),marker=text.lastIndexOf('MAIN_NATIVE_OVERLAY'),ready=text.lastIndexOf('editor ready');return marker>=0&&ready>marker&&ready>text.lastIndexOf('editor busy')&&ready>text.lastIndexOf('editor streaming');});await waitFor(async()=>(await traces()).some(row=>row.event==='provider-restored'));
  }
  if(markdownScenario){
   if(mode==='fullscreen'){
    const frame='PANEL_FRAME_1 host-main';await waitFor(()=>output.includes(frame));const offset=output.length;terminal.write('redraw-only');await waitFor(()=>output.slice(offset).includes('redraw-only'));assert.ok(output.slice(offset).includes(frame));assert.ok(!/PANEL_FRAME_(?!1 )\d+ /.test(output));terminal.write('\x15');
   }
   if(mode==='regular')terminal.write('\x1b[5~');await waitFor(()=>stripVTControlCharacters(output).includes('COLD_VISIBLE_RAW'));assert.ok(!/COLD_(PRIVATE|HIDDEN|ABANDONED)_NOT_DISPLAYED|CUSTOM_DISPLAY_ONLY COLD_VISIBLE_RAW/.test(output));if(mode==='regular')terminal.write('\x1b[6~');
   assert.ok(!/WORKING_FRAME_ONLY|COLD_PRIVATE_REASONING_FIXTURE/.test(stripVTControlCharacters(output)));
   assert.ok(stripVTControlCharacters(output).includes('HIDDEN_THINKING_FRAME'));
   assert.equal((await traces()).filter(row=>row.event==='hidden-thinking-frame').length,1);
   const firstResponseAt=output.length;
   await host('display-start');assert.ok(stripVTControlCharacters(output).includes('CUSTOM_DISPLAY_ONLY NATIVE_CUSTOM_SOURCE'));const customAt=output.length;terminal.write(mode==='fullscreen'?'\x0c':'\x1b[5~');await waitFor(()=>stripVTControlCharacters(output.slice(customAt)).includes('CUSTOM_DISPLAY_ONLY NATIVE_CUSTOM_SOURCE'));if(mode!=='fullscreen')terminal.write('\x1b[6~');terminal.write('NATIVE_DISPLAY_FIRST\r');
   await waitFor(()=>stripVTControlCharacters(output).includes('WORK_A WORKING_FRAME_ONLY'));
   if(mode==='fullscreen')await waitFor(()=>stripVTControlCharacters(output).includes('WORK_B WORKING_FRAME_ONLY'));
   else assert.ok(!stripVTControlCharacters(output).includes('WORK_B WORKING_FRAME_ONLY'));
   await writeFile(workingGate,'go');await waitFor(async()=>(await traces()).some(row=>row.event==='navigation-settled'&&row.phase==='NATIVE_DISPLAY_FIRST')&&stripVTControlCharacters(output).includes('DISPLAY_MARKDOWN')&&stripVTControlCharacters(output).includes('[Tool output collapsed]'));
   assert.ok(!stripVTControlCharacters(output.slice(firstResponseAt)).includes('DISPLAY_TOOL_MARKDOWN'));
   assert.ok(stripVTControlCharacters(output).includes('WORKING_FRAME_ONLY'));
   assert.ok(stripVTControlCharacters(output.slice(firstResponseAt)).includes('HIDDEN_THINKING_FRAME'));
   assert.ok(!stripVTControlCharacters(output).includes('PRIVATE_REASONING_FIXTURE'));
   assert.equal((await traces()).filter(row=>row.event==='hidden-thinking-frame').length,2);
   for(const stage of ['call','progress'])assert.ok(stripVTControlCharacters(output).includes('STAGE_VIEW_'+stage));
   assert.ok(!stripVTControlCharacters(output.slice(firstResponseAt)).includes('STAGE_VIEW_result'));
   const readyFrame=()=>mode!=='fullscreen'||stripVTControlCharacters(output.slice(output.lastIndexOf('\x1b[2J\x1b[H'))).includes('editor ready');
   await waitFor(readyFrame);
   const at=output.length;terminal.write(mode==='fullscreen'?'\x0c':'\x1b[5~');await waitFor(()=>/HIDDEN_THINKING_FRAME\s+\*\*DISPLAY_MARKDOWN/.test(stripVTControlCharacters(output.slice(at))));
   assert.equal((await traces()).filter(row=>row.event==='hidden-thinking-frame').length,2);
   if(mode!=='fullscreen')terminal.write('\x1b[6~');assert.ok(!stripVTControlCharacters(output.slice(at)).includes('WORKING_FRAME_ONLY'));await host('display-passive');
   const expandedAt=output.length;terminal.write(mode==='fullscreen'?'\x0c':'\x1b[5~');
   await waitFor(()=>stripVTControlCharacters(output.slice(expandedAt)).includes('STAGE_VIEW_result'));
   if(mode!=='fullscreen')terminal.write('\x1b[6~');
   const nextAt=output.length;terminal.write('NATIVE_DISPLAY_NEXT\r');await waitFor(async()=>(await traces()).some(row=>row.event==='navigation-settled'&&row.phase==='NATIVE_DISPLAY_NEXT'));await waitFor(readyFrame);assert.ok((await traces()).some(row=>row.event==='working-hidden'));assert.ok(!/WORKING_FRAME_ONLY|Réponse en cours/.test(stripVTControlCharacters(output.slice(nextAt))));assert.ok(stripVTControlCharacters(output).includes('CUSTOM_DISPLAY_ONLY NATIVE_CONTINUATION_SOURCE'));await host('display-remove');const removedAt=output.length;terminal.write(mode==='fullscreen'?'\x0c':'\x1b[5~');await waitFor(()=>{const offset=mode==='fullscreen'?output.lastIndexOf('\x1b[2J\x1b[H'):removedAt;if(offset<removedAt)return false;const text=stripVTControlCharacters(output.slice(offset));return text.includes('Mock AI Response')&&!text.includes('DISPLAY_MARKDOWN')&&!text.includes('DISPLAY_TOOL_MARKDOWN')&&!text.includes('HIDDEN_THINKING_FRAME');});if(mode!=='fullscreen')terminal.write('\x1b[6~');await host('display-final');
   const titleAt=output.length;
   terminal.write('/chrome-on\r');await waitFor(()=>output.slice(titleAt).includes('\x1b]2;NATIVE_TAB_1\x1b\\'));
   assert.ok(!output.slice(titleAt).includes('INVALID_TITLE'));
   if(mode==='fullscreen'){
    const frame=()=>stripVTControlCharacters(output.slice(output.lastIndexOf('\x1b[2J\x1b[H')));
    await waitFor(()=>frame().startsWith(' NATIVE_HEAD_1') && frame().includes('NATIVE_FOOT_1'));
    assert.ok(!frame().includes('editor ready'));
    terminal.write('without submit');await waitFor(()=>frame().includes('without submit'));assert.ok(frame().startsWith(' NATIVE_HEAD_1'));assert.ok(frame().includes('NATIVE_FOOT_1'));
    assert.ok(!output.slice(titleAt).includes('NATIVE_TAB_2'));
    terminal.write('\x15/chrome-off\r');await waitFor(()=>frame().includes('editor ready') && !frame().includes('NATIVE_HEAD_') && !frame().includes('NATIVE_FOOT_'));
   }else{
    const typingAt=output.length;terminal.write('without submit');await waitFor(()=>output.slice(typingAt).includes('without submit'));
    assert.ok(!output.slice(titleAt).includes('NATIVE_TAB_2'));
    terminal.write('\x15/chrome-off\r');
   }
   await waitFor(()=>/\x1b\]2;AiHarness CLI v[^\x1b]+\x1b\\/.test(output.slice(titleAt)));
   await waitFor(readyFrame);
   for(let attempt=0;attempt<2;attempt++){
    const at=output.length;terminal.write('/model mock/mock-model-v1\r');
    await waitFor(()=>{const text=stripVTControlCharacters(output.slice(at)),set=text.lastIndexOf('Set model to mock/mock-model-v1');return set>=0&&text.indexOf('editor ready',set)>=0;});
   }
   assert.deepEqual((await traces()).filter(row=>row.event==='selection-model'),[
    {event:'selection-model',sessionId:'host-main',provider:'mock',model:'mock-model-v1',previousProvider:'markdown-host',previousModel:'mock-model-v1'},
   ]);
  }else if(reloadScenario){
   await host('reload-before');const before=(await traces()).find(row=>row.event==='reload-before');
   const transitions=async()=>(await traces()).filter(row=>['reload-activated','reload-deactivated','unsubscribed-reload'].includes(row.event));
   for(const [choice,label] of [['refuse','Refus enregistré'],['allow','Projet approuvé']]){const at=output.length;terminal.write('/trust '+choice+'\r');await waitFor(()=>{const text=stripVTControlCharacters(output.slice(at)),marker=text.lastIndexOf(label);return marker>=0&&text.indexOf('editor ready',marker)>=0;});if(choice==='refuse')await host('reload-now','refused');}
   const originalEntry=await readFile(entry,'utf8');await writeFile(entry,'export default invalid syntax');const rejectedAt=output.length;terminal.write('/host reload-now\r');await commandDone('reload-now','accepted',rejectedAt);await waitFor(()=>stripVTControlCharacters(output.slice(rejectedAt)).includes('Reloaded '));assert.equal((await traces()).filter(row=>row.event==='factory').length,1);assert.deepEqual(await transitions(),[]);await writeFile(entry,originalEntry);
   const activeTheme=async name=>{const at=output.length;terminal.write('/settings\r');await waitFor(()=>{const text=stripVTControlCharacters(output.slice(at)),marker=text.lastIndexOf('Active theme: '+name);return marker>=0&&text.indexOf('editor ready',marker)>=0;});};
   await host('theme-apply');await activeTheme('owned-palette');await host('theme-stale');
   const at=output.length;terminal.write('/host reload-now\r');await waitFor(async()=>(await traces()).some(row=>row.event==='reload-held'));terminal.write('MUST_NOT_RUN\r');await waitFor(()=>stripVTControlCharacters(output.slice(at)).includes('Session navigation is processing.'));assert.equal((await traces()).filter(row=>row.event==='reload-physical').length,0);terminal.write('\x03');await writeFile(path.join(root,'reload-release'),'release');
   const reloadReady=since=>waitFor(()=>{const text=stripVTControlCharacters(output.slice(since)),marker=text.lastIndexOf('Reloaded '),ready=text.lastIndexOf('editor ready');return marker>=0&&ready>marker&&ready>text.lastIndexOf('editor busy')&&ready>text.lastIndexOf('editor streaming');});
   await reloadReady(at);await host('reload-after');const after=(await traces()).find(row=>row.event==='reload-after');assert.notEqual(after.factory,before.factory);assert.ok((await traces()).some(row=>row.event==='command'&&row.operation==='reload-now'&&row.status==='cancelled'));
   const expected=(event,factory)=>({event,factory,sessionId:before.sessionId,reason:'reload'});
   const first=[expected('reload-deactivated',before.factory),expected('reload-activated',after.factory)];
   assert.equal(after.sessionId,before.sessionId);assert.deepEqual(await transitions(),first);await activeTheme('dark');
   terminal.write('NATIVE_RELOAD_AFTER\r');await waitFor(async()=>(await traces()).some(row=>row.event==='navigation-settled'&&row.phase==='NATIVE_RELOAD_AFTER'));const physical=(await traces()).filter(row=>row.event==='reload-physical');assert.equal(physical.length,1);assert.equal(physical[0].content,'NATIVE_RELOAD_AFTER');assert.equal(physical[0].factory,after.factory);
   const ordinaryAt=output.length;terminal.write('/reload\r');await reloadReady(ordinaryAt);
   await waitFor(async()=>(await transitions()).some(row=>row.event==='reload-activated'&&row.factory!==after.factory));
   const newest=(await traces()).filter(row=>row.event==='factory').at(-1).factory;assert.notEqual(newest,after.factory);
   const second=[...first,expected('reload-deactivated',after.factory),expected('reload-activated',newest)];
   assert.deepEqual(await transitions(),second);
   await writeFile(entry,"export default ()=>{throw Error('Rejected reload factory');};");
   const rollbackAt=output.length;terminal.write('/reload\r');await reloadReady(rollbackAt);
   await waitFor(async()=>(await traces()).filter(row=>row.event==='factory').at(-1).factory!==newest);
   assert.notEqual((await traces()).filter(row=>row.event==='factory').at(-1).factory,newest);
   assert.deepEqual(await transitions(),second);
   assert.equal(await readFile(path.join(agent,'settings.json'),'utf8'),settingsBytes);
  }else if(!completionScenario){
  if(forkScenario){
   await host('nav-veto-on');await host('nav-veto-new','refused');await host('nav-veto-switch','refused');
   for(const [command,label] of [['/new Must not be stored','Session creation cancelled.'],['/switch veto-target','Session switch cancelled.']]){
    const at=output.length;terminal.write(command+'\r');await waitFor(()=>{const text=stripVTControlCharacters(output.slice(at)),marker=text.lastIndexOf(label);return marker>=0&&text.indexOf('editor ready',marker)>=0;});
   }
   await host('nav-veto-off');
   const rows=(await traces()).filter(row=>row.event==='session-before-select');
   assert.deepEqual(rows.map(row=>[row.sessionId,row.reason,row.targetSessionId]),[
    ['host-main','new',undefined],['host-main','switch','veto-target'],['host-main','new',undefined],['host-main','switch','veto-target'],
   ]);
  }
  await host('nav-new');await host('nav-context');const navigationAt=output.length;terminal.write('NATIVE_NAV_NEW_PROMPT\r');await waitFor(async()=>(await traces()).some(row=>row.event==='navigation-settled')&&stripVTControlCharacters(output.slice(navigationAt)).includes('editor ready'));terminal.write('NATIVE_TREE_ABANDONED\r');await waitFor(async()=>(await traces()).some(row=>row.event==='navigation-settled'&&row.phase==='NATIVE_TREE_ABANDONED'));if(forkScenario)await host('nav-tree-veto','refused');await host('nav-tree');terminal.write('NATIVE_TREE_AFTER\r');await waitFor(async()=>(await traces()).some(row=>row.event==='navigation-settled'&&row.phase==='NATIVE_TREE_AFTER'));if(forkScenario){await host('nav-fork');terminal.write('_FORK\r');await waitFor(async()=>(await traces()).some(row=>row.event==='navigation-settled'&&row.phase==='NATIVE_TREE_AFTER_FORK'));await host('nav-fork-copy');terminal.write('_COPY\r');await waitFor(async()=>(await traces()).some(row=>row.event==='navigation-settled'&&row.phase==='NATIVE_TREE_AFTER_FORK_COPY'));}await host('nav-clone');await host('nav-clone-context');terminal.write('NATIVE_CLONE_AFTER\r');await waitFor(async()=>(await traces()).some(row=>row.event==='navigation-settled'&&row.phase==='NATIVE_CLONE_AFTER'));await host('nav-return');await host('nav-verify');
  if(forkScenario){
   const [startup,...events]=(await traces()).filter(row=>row.event==='session-activated');
   assert.deepEqual(startup,{event:'session-activated',reason:'startup',sessionId:'host-main'});
   const created=(await traces()).find(row=>row.event==='navigation-created').sessionId;
   assert.deepEqual(events.map(row=>row.reason),['new','fork','clone','switch']);
   assert.equal(events[0].sessionId,created);assert.equal(events[0].previousSessionId,'host-main');
   for(let i=1;i<events.length;i++){assert.equal(events[i].previousSessionId,events[i-1].sessionId);assert.notEqual(events[i].sessionId,events[i].previousSessionId);}
   assert.equal(events.at(-1).sessionId,'host-main');
   const transitions=(await traces()).filter(row=>(row.event==='session-deactivated'||row.event==='session-activated')&&row.reason!=='startup');
   assert.deepEqual(transitions,events.flatMap(row=>[
    {event:'session-deactivated',sessionId:row.previousSessionId,reason:row.reason,nextSessionId:row.sessionId},row,
   ]));
  }
  }
  terminal.write(forkScenario?'/quit\r':'\x04');await waitFor(()=>Boolean(exit));assert.equal(exit.exitCode,0,output);
  if(forkScenario)assert.deepEqual((await traces()).filter(row=>row.reason==='quit'||row.event==='host-shutdown'),[
   {event:'session-deactivated',reason:'quit',sessionId:'host-main'},{event:'host-shutdown'},
  ]);
 }else{
  assert.deepEqual(await headless(['MAIN_INPUT_HANDLE','INPUT_INITIAL','SECOND']),{code:0,signal:null},stderr);assert.equal(stderr,'');
  if(mode==='print')assert.equal(output.trim(),'MAIN_HOST_ANSWER');else{const records=output.trim().split('\n').map(line=>JSON.parse(line));assert.equal(records.filter(row=>row.type==='agent_settled').length,2);assert.equal(records.filter(row=>row.type==='message_end'&&row.message.role==='user').length,3);assert.equal(records.filter(row=>row.type==='message_end'&&row.message.role==='custom').length,2);assert.doesNotMatch(output,/NEXT_TOOL|MAIN_JOURNAL_DETAILS/);assert.ok(records.filter(row=>row.type==='message_end'&&row.message.role==='custom').every(row=>row.message.blocks?.some(block=>block.type==='image')));}
  assert.deepEqual(await headless(['STOP']),{code:1,signal:null},stderr);assert.match(stderr,/interromp|interrupt/i);
  const providerArgs=args.map((value,index)=>args[index-1]==='--model'?'mock/mock-model-v1':args[index-1]==='--session-id'?'provider-main':value);
  assert.deepEqual(await headless(['PROVIDER_PROBE'],providerArgs),{code:0,signal:null},stderr);assert.equal(stderr,'');
  if(mode==='print')assert.equal(output.trim(),'MAIN_NATIVE_OVERLAY');else assert.ok(output.split('\n').filter(Boolean).map(line=>JSON.parse(line)).some(row=>row.type==='message_end'&&row.message.role==='assistant'&&row.message.content.some(block=>block.type==='text'&&block.text==='MAIN_NATIVE_OVERLAY')));
 }
 const manager=new SessionManager({store:new JsonlSessionStore(sessions)});await manager.loadAllSessions();const entries=await manager.getRawEntries('host-main'),session=manager.get('host-main');
 if(!focused){
 const observations=await traces();
 assert.deepEqual(observations.filter(row=>row.event==='selection-model'&&row.provider==='hostmain-selected'&&row.model==='selected'),[
   {event:'selection-model',sessionId:'host-main',provider:'hostmain-selected',model:'selected',previousProvider:'hostmain',previousModel:'fixture'},
 ]);
 assert.ok(observations.some(row=>row.event==='selection-thinking'&&row.sessionId==='host-main'&&row.level!==row.previousLevel));
 if(tty){assert.equal(session.commands.length,1);assert.equal(session.commands[0].output,'MAIN_NATIVE_SHELL');assert.equal(session.commands[0].command,'native-shell-probe');}
 assert.deepEqual(entries.filter(row=>row.type==='message'&&row.role==='user').map(row=>row.content),tty?['USER','INITIAL','STEER','SECOND','STOP','AFTER_STOP','PROVIDER_PROBE']:['INITIAL','STEER','SECOND','STOP']);
 const hidden=entries.find(row=>row.type==='custom_message'&&row.customType==='proof:nexttool');assert.equal(hidden.display,false);assert.deepEqual(hidden.details,{note:'MAIN_JOURNAL_DETAILS'});assert.doesNotMatch(output,/NEXT_TOOL|MAIN_JOURNAL_DETAILS/);
 assert.ok(entries.filter(row=>row.type==='custom_message').every(row=>row.blocks?.some(block=>block.type==='image')));assert.equal(entries.filter(row=>row.type==='custom_message').length,tty?6:3);assert.equal(session.usage.totalTokens,tty?18:10);assert.ok(entries.some(row=>row.type==='message'&&row.role==='tool'&&row.name===(tty?'deferred_stop':'stop_tool')&&row.isError));
 assert.ok((await traces()).some(row=>row.event==='input-handled'&&row.source===(tty?'terminal':mode)));assert.ok((await traces()).some(row=>row.event==='input-replaced'&&row.source===(tty?'terminal':mode)));
 assert.equal((await traces()).filter(row=>row.event==='model').length,tty?8:5);assert.ok(!JSON.stringify(entries).includes('LIMIT_MARKER'));assert.ok(!JSON.stringify(entries).includes('HELD_ADMISSION'));assert.ok(!JSON.stringify(entries).includes('NEVER_RESTORE'));
 const providerRows=await traces(),providerScope=providerRows.find(row=>row.event==='provider-admitted');assert.ok(providerScope);assert.equal(providerScope.source,tty?'terminal':mode);assert.ok(providerRows.some(row=>row.event==='provider-physical'&&row.sessionId===providerScope.sessionId));assert.ok(providerRows.some(row=>row.event==='provider-restored'&&row.sessionId===providerScope.sessionId));const providerSession=manager.get(providerScope.sessionId);assert.equal(providerSession.messages.filter(message=>message.role==='user').at(-1).content,'PROVIDER_PROBE');assert.equal(providerSession.usage.totalTokens,tty?18:2);
 }
 if(completionScenario)assert.deepEqual(entries.filter(row=>row.type==='message'&&row.role==='user').map(row=>row.content),['ticket:holdX','ticket:released','NEWER_OPERATOR_DRAFT','raw-editor','Q!zabQ!','aq']);
 assert.equal(await readFile(path.join(agent,'settings.json'),'utf8'),settingsBytes);
 await rm(root,{recursive:true,force:true});console.log(JSON.stringify({result:completionScenario?'EXTENSION_HOST_COMPLETION_MAIN_OK':markdownScenario?'EXTENSION_HOST_MARKDOWN_MAIN_OK':reloadScenario?'EXTENSION_HOST_RELOAD_MAIN_OK':forkScenario?'EXTENSION_HOST_FORK_MAIN_OK':'EXTENSION_HOST_MAIN_OK',mode,idle:tty,queued:!focused,custom:!focused,stop:!focused,retirement:true,fork:forkScenario}));
}finally{child?.kill('SIGKILL');if(terminal&&!exit)terminal.kill();}
