import { execFile } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';

it.each(['direct', 'manifest', 'package'] as const)('emitted Server %s discovery, trust, HTTP reload, real tools and workspace retirement share TypeScript admission', async discovery => {
  const entry = pathToFileURL(path.resolve('packages/server/dist/index.js')).href;
  const servicesEntry = pathToFileURL(path.resolve('packages/server/dist/runtime/services.js')).href;
  const { stdout, stderr } = await promisify(execFile)(process.execPath, ['--input-type=module', '--eval', `
    import assert from 'node:assert/strict'; import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
    import os from 'node:os';import path from 'node:path';
    import {ExtensionRegistry,MockProvider,OpenAiProvider} from '@ai-harness/core';import {createServer} from 'node:http';
    import {start,stop} from ${JSON.stringify(entry)};import {createRuntimeServices} from ${JSON.stringify(servicesEntry)};
    process.env.AI_HARNESS_AUTH_TOKEN='typed-admin';process.env.AI_HARNESS_ADMIN_TOKEN='typed-admin';
    const root=await mkdtemp(path.join(os.tmpdir(),'aih-typed-server-'));const cwd=path.join(root,'workspace');const next=path.join(root,'next');const data=path.join(root,'data');const marker=path.join(root,'marker');
    const manifestMode=${JSON.stringify(discovery === 'manifest')};const packageMode=${JSON.stringify(discovery === 'package')};
    const packageRoot=path.join(root,'package-sources');
    const directory=workspace=>packageMode?path.join(packageRoot,path.basename(workspace)):path.join(workspace,'.ai-harness/extensions',...(manifestMode?['package']:[]));
    const file=workspace=>path.join(directory(workspace),...(manifestMode||packageMode?['src']:[]),'entry.ts');const helper=path.join(path.dirname(file(cwd)),'support/value.ts');
    let services,hostProxy;
    try {
      for(const workspace of [cwd,next]){await mkdir(workspace,{recursive:true});await mkdir(path.dirname(file(workspace)),{recursive:true});}await mkdir(path.dirname(helper),{recursive:true});
      if(manifestMode||packageMode)for(const workspace of [cwd,next]){await writeFile(path.join(directory(workspace),'package.json'),JSON.stringify({name:'typed-package',version:'1.0.0',aiHarness:{extensions:['src/entry.ts'],skills:[],prompts:[],themes:[]}}));await writeFile(path.join(directory(workspace),'index.mjs'),'throw new Error("Undeclared index executed");');}
      await writeFile(helper,'export const value: string = "first";');
      await writeFile(file(cwd), 'import type {ExtensionAPI} from "@ai-harness/core"; import {BUILTIN_EXTENSION_NAMES} from "@ai-harness/core"; import {value} from "./support/value"; import {appendFileSync} from "node:fs"; enum Phase {Ready=7}; appendFileSync('+JSON.stringify(marker)+',"imported"); export default (api:ExtensionAPI)=>{api.registerCommand("typed-scope-proof",{description:"Check origin",handler:()=>value});api.registerTool({name:"typed_server_tool",description:value,parameters:{type:"object"},execute:()=>({content:value+":"+Phase.Ready+":"+Object.isFrozen(BUILTIN_EXTENSION_NAMES)})});};');
      await mkdir(path.join(data,'extensions'),{recursive:true});
      const peer=path.join(cwd,'compiled-peer.mjs'),peerLog=path.join(root,'peer.jsonl');await writeFile(peer,await readFile(${JSON.stringify(path.resolve('packages/core/src/mcp/fixtures/resource-server.mjs'))}));
      await writeFile(path.join(data,'extensions','component.mjs'),'export default api=>{api.registerOption("compiled-catalogue",{type:"string",description:"Compiled catalogue",default:"native"});api.registerMcpServer("compiled-refresh",'+JSON.stringify({command:process.execPath,args:[peer],env:{MCP_RICH_TOOL:'yes',MCP_RESOURCE_LOG:peerLog}})+');api.before("before:shell",async event=>{if(event.command!=="compiled-shell-probe")return;const fs=await import("node:fs/promises");await fs.writeFile(event.cwd+"/compiled-shell-effect","owned");await event.write("COMPILED_NATIVE_SHELL");return{result:{exitCode:0}};});api.before("before:input",event=>{if(event.input.content==="COMPILED_INPUT_HANDLE")return{handled:true};if(event.input.content==="COMPILED_USER_INPUT")return{input:{content:"COMPILED_USER",blocks:[media]}};});const media={type:"image",mediaType:"image/png",url:"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAYAAACzzX7wAAAAEklEQVR4nGN4JqLRgA8z0F4BAIunNEEAnTvfAAAAAElFTkSuQmCC"};api.registerTool({name:"compiled_deferred",description:"Compiled explicitly selected codemode tool",exposure:"codemode",parameters:{type:"object"},execute:async()=>({content:"COMPILED_DEFERRED"})});let retained;api.registerCommand("compiled-component",{description:"Compiled headless host",handler:async(_args,ctx)=>JSON.stringify(await ctx.requestTerminalComponent(control=>({render:()=>["COMPILED_UI"],handleInput:()=>control.complete("compiled")}),{title:"Compiled UI"}))});api.registerCommand("compiled-host",{description:"Compiled session host",handler:async(operation,ctx)=>{if(operation==="activity"){const cached=await ctx.hostControl.context.read();if(cached.status!=="accepted"||cached.state.tokens!==ctx.sessionManager.estimateContextTokens(ctx.currentSessionId)||cached.state.contextWindow!==(ctx.sessionManager.getCompactionContextWindow(ctx.currentSessionId)??null))throw Error("Incorrect cached compiled context");if(!cached.state.catalogue.commands.some(row=>row.name==="compiled-host")||!cached.state.catalogue.options.some(row=>row.name==="compiled-catalogue")||!cached.state.catalogue.models.length||!Object.isFrozen(cached.state.catalogue.models))throw Error("Incorrect compiled catalogue");if(typeof cached.state.settings?.autoCompaction!=="boolean"||!Object.isFrozen(cached.state.settings))throw Error("Incorrect compiled host settings");const result=await ctx.hostControl.activity.read();if(result.status!=="accepted"||!result.state.idle||result.state.steering!==0||result.state.followUp!==0||result.state.nextTurn!==1)throw Error("Incorrect compiled activity");return JSON.stringify({status:"accepted"});}if(operation==="refresh")return JSON.stringify(await ctx.hostControl.refreshMcp());if(operation==="select"){for(const change of [{kind:"model",provider:"mock",model:"mock-model"},{kind:"thinking",level:"max"},{kind:"tools",names:["compiled_deferred"]}]){const result=await ctx.hostControl.selection.apply(change);if(result.status!=="accepted")return JSON.stringify(result);}const state=await ctx.hostControl.selection.read();const meta=state.state?.toolMetadata.find(row=>row.name==="compiled_deferred");if(state.status!=="accepted"||meta?.description!=="Compiled explicitly selected codemode tool"||meta.exposure!=="codemode"||meta.parameters?.type!=="object"||!meta.extensionId)throw Error("Incorrect compiled tool metadata");return JSON.stringify({status:"accepted"});}if(operation==="retained")return JSON.stringify(retained?await retained.send({kind:"user",content:"STALE"}):{status:"refused"});retained=ctx.hostControl;const messages={quiet:{kind:"custom",type:"compiled:quiet",content:"COMPILED_QUIET"},next:{kind:"custom",type:"compiled:next",content:"COMPILED_NEXT",delivery:"nextTurn"},user:{kind:"user",content:"COMPILED_USER_INPUT"},custom:{kind:"custom",type:"compiled:idle",content:"COMPILED_CUSTOM",triggerTurn:true},steer:{kind:"user",content:"COMPILED_STEER",delivery:"steer"},follow:{kind:"custom",type:"compiled:follow",content:"COMPILED_FOLLOW",delivery:"followUp",display:false,details:{note:"COMPILED_PRIVATE_DETAILS"}},activequiet:{kind:"custom",type:"compiled:activequiet",content:"COMPILED_ACTIVE_QUIET",triggerTurn:false},ghost:{kind:"custom",type:"compiled:ghost",content:"COMPILED_DROP_NEXT",delivery:"nextTurn"}};return JSON.stringify(operation==="stop"?await retained.stop():await retained.send({...messages[operation],blocks:[media]}));}});};');
      await writeFile(path.join(data,'extensions','provider.mjs'),'import {MockProvider} from "@ai-harness/core";export default api=>{let remove;api.registerCommand("compiled-provider",{description:"Live compiled provider",handler:operation=>{if(operation==="off"){remove();return "removed";}remove=api.registerProvider("mock",{overlay:true,defaultConfig:{model:"compiled-overlay"},create:(config,original)=>{if(!original)throw Error("Native base missing");const provider=new MockProvider(config);provider.getPublishedModels=()=>[{id:"compiled-overlay",name:"Compiled live model",contextWindow:65536,capabilities:{imageInput:false,reasoning:false,toolCalls:true}}];provider.streamChat=async(_messages,chunk,complete,_error,options)=>{if(options.model!=="compiled-overlay")throw Error("Live compiled model not selected");await chunk("COMPILED_PROVIDER_TRANSPORT");complete({content:"COMPILED_PROVIDER_TRANSPORT",model:"compiled-overlay"});};return provider;}});return "published";}});};');
      const selectionLog=path.join(root,'selection.jsonl');
      await writeFile(path.join(data,'extensions','selection.mjs'),'import {appendFileSync} from "node:fs";export default api=>{api.on("selection:model",receipt=>{if(!Object.isFrozen(receipt))throw Error("Mutable receipt");appendFileSync('+JSON.stringify(selectionLog)+',JSON.stringify(receipt)+String.fromCharCode(10));});};');
      const config={port:0,host:'127.0.0.1',dataDir:data,defaultCwd:cwd,allowedRoots:[cwd,next,...(packageMode?[packageRoot]:[])],runtimeServicesFactory:async(proxy,options)=>(hostProxy=proxy,services=await createRuntimeServices(proxy,options))};
      let server=await start(config);
      assert(services.extensionRegistry instanceof ExtensionRegistry);
      let base='http://127.0.0.1:'+server.port;const headers={Authorization:'Bearer typed-admin','Content-Type':'application/json'};
      const post=(url,body)=>fetch(base+'/api/'+url,{method:'POST',headers,body:JSON.stringify(body)});
      assert.equal(services.extensionRegistry.getTools().some(tool=>tool.name==='typed_server_tool'),false);
      assert.equal((await fetch(base+'/api/plugins?cwd='+encodeURIComponent(cwd),{headers})).status,200);await assert.rejects(readFile(marker),{code:'ENOENT'});
      assert.equal((await fetch(base+'/api/plugins/reload',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({cwd})})).status,401);await assert.rejects(readFile(marker),{code:'ENOENT'});
      await services.trustManager.trust(cwd);await services.trustManager.trust(next);
      if(packageMode){
        await writeFile(file(next),'export default () => {};');
        for(const workspace of [cwd,next]){
          const installed=await post('plugins',{cwd:workspace,scope:'project',action:'install',source:directory(workspace)});
          assert.equal(installed.status,200);assert.deepEqual((await installed.json()).packages[0].counts,{extensions:1,skills:0,prompts:0,themes:0});
        }
        assert.equal((await fetch(base+'/api/plugins?cwd='+encodeURIComponent(cwd)+'&refresh=true',{headers})).status,200);
        await assert.rejects(readFile(marker),{code:'ENOENT'});
      }
      let response=await post('plugins/reload',{cwd});assert.equal(response.status,200);assert.deepEqual((await response.json()).reload.errors,[]);
      assert.equal(await readFile(marker,'utf8'),'imported');
      const idleResponse=await post('sessions',{cwd,title:'Compiled idle UI'});assert.equal(idleResponse.status,201);const idle=await idleResponse.json();
      const patchSelection=async model=>await fetch(base+'/api/sessions/'+idle.id,{method:'PATCH',headers,body:JSON.stringify({model})});
      assert.equal((await patchSelection('compiled-logical')).status,200);
      assert.equal((await patchSelection('compiled-logical')).status,200);
      assert.deepEqual((await readFile(selectionLog,'utf8')).trim().split(String.fromCharCode(10)).map(line=>JSON.parse(line).model),['compiled-logical']);
      assert.equal((await patchSelection(null)).status,200);
      if(packageMode){
        const foreign=await (await post('sessions',{cwd:next,title:'Foreign workspace'})).json();
        const runScopeProof=id=>post('agent/sessions/'+id+'/commands/typed-scope-proof',{});
        const local=await runScopeProof(idle.id);assert.equal(local.status,200);assert.equal((await local.json()).output,'first');
        const refused=await runScopeProof(foreign.id);assert.equal(refused.status,409);assert.equal((await refused.json()).code,'EXTENSION_COMMAND_CHANGED');
      }
      const componentReply=post('agent/sessions/'+idle.id+'/commands/compiled-component',{});
      const deadline=Date.now()+5000;let frame;
      while(!(frame=services.agentRuntime.snapshot(idle.id).components?.[0])?.revision){assert(Date.now()<deadline,'Compiled component did not render');await new Promise(resolve=>setTimeout(resolve,10));}
      assert.equal(frame.output,'COMPILED_UI');assert.equal(services.agentRuntime.snapshot(idle.id).run,undefined);
      assert.equal((await post('agent/sessions/'+idle.id+'/components/'+frame.id+'/input',{revision:frame.revision,data:'\\r'})).status,200);
      assert.equal((await (await componentReply).json()).output,JSON.stringify({status:'completed',value:'compiled'}));
      assert.deepEqual(services.agentRuntime.snapshot(idle.id).components,[]);assert.equal(services.sessionManager.get(idle.id).messages.length,0);
      if(${JSON.stringify(discovery === 'direct')}) {
        let displayCalls=0;await services.extensionRegistry.load('compiled-markdown',api=>{api.registerMarkdownRenderer(event=>{displayCalls++;return '**COMPILED_DISPLAY_ONLY** '+event.text;});});
        const displayed=await post('agent/runs',{cwd,provider:'mock',input:'COMPILED_MARKDOWN',toolPreset:'chat-only',autoCompaction:false,maxRetries:0});assert.equal(displayed.status,202);const displayedRun=(await displayed.json()).run;assert.equal((await services.agentRuntime.wait(displayedRun.id)).phase,'completed');
        const displayState=async()=>{const reply=await fetch(base+'/api/agent/sessions/'+displayedRun.sessionId+'/state',{headers});assert.equal(reply.status,200);return reply.json();};const cached=await displayState();assert.equal(cached.markdown.cwd,cwd);assert.equal(cached.markdown.items.length,1);assert(cached.markdown.items[0].text.includes('COMPILED_DISPLAY_ONLY'));assert(!JSON.stringify(cached.session.messages).includes('COMPILED_DISPLAY_ONLY'));await displayState();assert.equal(displayCalls,1);await services.extensionRegistry.unload('compiled-markdown');assert.deepEqual((await displayState()).markdown.items,[]);assert.equal(displayCalls,1);console.log('PUBLIC_EMITTED_SERVER_MARKDOWN_OK');
        const physical=[];let hold,entered,stopEntered,selected=false;
        services.resolveProvider('mock').getPublishedModels=()=>[{id:'mock-model',name:'Synthetic compiled vision',capabilities:{imageInput:true,reasoning:false,toolCalls:true}}];
        services.resolveProvider('mock').streamChat=async(messages,_chunk,complete,_error,options)=>{
          const body=JSON.stringify(messages);physical.push(body);assert(!/COMPILED_DROP_NEXT|COMPILED_PRIVATE_DETAILS/.test(body));
          for(const message of messages)if(message.role==='user'&&/COMPILED_QUIET|COMPILED_NEXT|COMPILED_USER|COMPILED_CUSTOM|COMPILED_STEER|COMPILED_FOLLOW|COMPILED_ACTIVE_QUIET/u.test(message.content))assert(message.blocks?.some(block=>block.type==='image'),'Missing compiled rich model input: '+JSON.stringify(message));
          if(selected){assert.equal(options.model,'mock-model');assert.equal(options.thinking,services.sessionManager.get(idle.id).thinking);assert.deepEqual((options.tools??[]).map(tool=>tool.name),body.includes('COMPILED_AFTER_STOP')?[]:['compiled_deferred']);}
          const last=messages.filter(message=>message.role==='user').at(-1)?.content;
          if(last==='COMPILED_ACTIVE'&&hold){entered();await hold.promise;hold=undefined;}
          if(last==='COMPILED_STOP'){stopEntered();await new Promise(resolve=>{options.signal.addEventListener('abort',resolve,{once:true});if(options.signal.aborted)resolve();});return;}
          complete({content:'COMPILED_HOST_REPLY',usage:{promptTokens:1,completionTokens:1,totalTokens:2}});
        };
        const host=async operation=>{const result=await post('agent/sessions/'+idle.id+'/commands/compiled-host',{args:operation});assert.equal(result.status,200);return JSON.parse((await result.json()).output).status;};
        const wait=()=>services.agentRuntime.wait(services.agentRuntime.getSessionRun(idle.id).id);
        const inputHandled=await post('agent/runs',{sessionId:idle.id,cwd,provider:'mock',input:'COMPILED_INPUT_HANDLE'});assert.equal(inputHandled.status,200);assert.equal((await inputHandled.json()).handled,true);assert.equal(physical.length,0);assert.equal(services.sessionManager.get(idle.id).messages.length,0);assert.equal(services.agentRuntime.getSessionRun(idle.id),undefined);
        const shellStarted=await post('agent/commands',{sessionId:idle.id,cwd,command:'compiled-shell-probe',excludedFromContext:true});assert.equal(shellStarted.status,202);const shell=await shellStarted.json();assert.equal((await services.commandRuntime.wait(shell.id)).output,'COMPILED_NATIVE_SHELL');assert.equal(await readFile(path.join(cwd,'compiled-shell-effect'),'utf8'),'owned');assert.equal(physical.length,0);assert.equal(services.sessionManager.get(idle.id).commands.at(-1).excludedFromContext,true);
        assert.equal(await host('quiet'),'accepted');assert.equal(await host('next'),'accepted');assert.equal((await fetch(base+'/api/models',{headers})).status,200);assert.equal(await host('activity'),'accepted');assert.equal(physical.length,0);assert.equal(services.sessionManager.get(idle.id).messages.length,0);
        await assert.rejects(readFile(peerLog),{code:'ENOENT'});assert.equal(await host('refresh'),'accepted');assert((await readFile(peerLog,'utf8')).includes('tools/list'));assert.equal(physical.length,0);assert.equal(services.agentRuntime.getSessionRun(idle.id),undefined);assert.equal(services.sessionManager.get(idle.id).messages.length,0);
        assert.equal(await host('user'),'accepted');const firstSettled=await wait();assert.equal(firstSettled.phase,'completed',JSON.stringify(firstSettled));assert.equal(physical.length,1);assert(physical[0].includes('COMPILED_QUIET')&&physical[0].includes('COMPILED_NEXT'));
        assert.equal(await host('retained'),'cancelled');assert.equal(await host('custom'),'accepted');await wait();assert.equal(physical.length,2);assert.equal(await host('select'),'accepted');selected=true;
        const activeEntered=new Promise(resolve=>{entered=resolve;});let release;hold={promise:new Promise(resolve=>{release=resolve;})};
        let active=await post('agent/runs',{sessionId:idle.id,cwd,provider:'mock',input:'COMPILED_ACTIVE',toolPreset:'full',autoCompaction:false,maxRetries:0});assert.equal(active.status,202);await activeEntered;
        const inspectCustom = async () => {
          const response = await fetch(base+'/api/agent/sessions/'+idle.id+'/state?visibleCustom=true',{headers});
          assert.equal(response.status,200);
          const state = await response.json();
          assert.doesNotMatch(JSON.stringify(state),/COMPILED_FOLLOW|COMPILED_PRIVATE_DETAILS/);
          return state;
        };
        try {
          for(const operation of ['steer','follow','activequiet'])assert.equal(await host(operation),'accepted');
          await inspectCustom();
        } finally { release(); }
        await wait();assert.equal(physical.length,5);assert(physical[3].includes('COMPILED_STEER')&&physical[3].includes('COMPILED_ACTIVE_QUIET'));assert(physical[4].includes('COMPILED_FOLLOW'));await inspectCustom();
        const stoppedEntered=new Promise(resolve=>{stopEntered=resolve;});active=await post('agent/runs',{sessionId:idle.id,cwd,provider:'mock',input:'COMPILED_STOP',toolPreset:'full',autoCompaction:false,maxRetries:0});assert.equal(active.status,202);await stoppedEntered;assert.equal(await host('ghost'),'accepted');assert.equal(await host('stop'),'accepted');assert.equal((await wait()).phase,'stopped');
        active=await post('agent/runs',{sessionId:idle.id,cwd,provider:'mock',input:'COMPILED_AFTER_STOP',toolPreset:'chat-only',autoCompaction:false,maxRetries:0});assert.equal(active.status,202);await wait();assert.equal(physical.length,7);
        await services.trustManager.refuse(cwd);try{assert.equal(await host('user'),'refused');assert.equal(physical.length,7);}finally{await services.trustManager.trust(cwd);}
        assert.equal(services.sessionManager.get(idle.id).messages.filter(message=>message.role==='user').length,5);assert.equal(services.sessionManager.get(idle.id).usage.totalTokens,12);
        await stop();server=await start(config);base='http://127.0.0.1:'+server.port;
        const snapshot=await inspectCustom();assert.equal(snapshot.session.messages.filter(message=>message.role==='user').length,5);assert.equal(snapshot.session.usage.totalTokens,12);
        const custom=(await services.sessionManager.getRawEntries(idle.id)).filter(entry=>entry.type==='custom_message');
        assert.equal(custom.length,5);assert(custom.every(entry=>entry.blocks?.some(block=>block.type==='image')));
        const hidden=custom.find(entry=>entry.customType==='compiled:follow');
        assert.equal(hidden.display,false);assert.equal(hidden.content,'COMPILED_FOLLOW');assert.deepEqual(hidden.details,{note:'COMPILED_PRIVATE_DETAILS'});
        assert.equal(await host('retained'),'refused');
        console.log('PUBLIC_EMITTED_SERVER_HOST_CONTROL_OK');
         const providerOriginal=services.resolveProvider('mock'),providerSession=await (await post('sessions',{cwd,title:'Compiled provider'})).json();
         const publication=await post('agent/sessions/'+providerSession.id+'/commands/compiled-provider',{args:'on'});assert.equal(publication.status,200);assert.equal((await publication.json()).output,'published');
         assert.notEqual(services.resolveProvider('mock'),providerOriginal);const catalogue=await fetch(base+'/api/models',{headers});assert.equal(catalogue.status,200);assert((await catalogue.text()).includes('compiled-overlay'));
         const providerRequest=await post('agent/runs',{cwd,sessionId:providerSession.id,provider:'mock',model:'compiled-overlay',toolPreset:'chat-only',input:'COMPILED_PROVIDER_INPUT',autoCompaction:false,maxRetries:0});assert.equal(providerRequest.status,202);assert.equal((await services.agentRuntime.wait((await providerRequest.json()).run.id)).phase,'completed');assert(services.sessionManager.get(providerSession.id).messages.some(message=>message.content==='COMPILED_PROVIDER_TRANSPORT'));
         const withdrawal=await post('agent/sessions/'+providerSession.id+'/commands/compiled-provider',{args:'off'});assert.equal(withdrawal.status,200);assert.equal((await withdrawal.json()).output,'removed');assert.equal(services.resolveProvider('mock'),providerOriginal);assert(!JSON.stringify(await services.modelCatalog.getCatalog(false)).includes('compiled-overlay'));
         console.log('PUBLIC_EMITTED_SERVER_PROVIDER_OK');
        const wireReceipts=[];let wireApi,wireRequest=0,wireHeaders=0,wireResponse=0,wireEvent=0;
        const wire=createServer(async(request,response)=>{
          let body='';for await(const chunk of request)body+=chunk;
          assert.equal(request.headers.authorization,'Bearer COMPILED_WIRE_NEW');assert.equal(JSON.parse(body).metadata.nativeWire,'COMPILED_BODY');wireReceipts.push(body);
          if(JSON.parse(body).stream!==true){response.setHeader('content-type','application/json');response.end(JSON.stringify({choices:[{message:{content:'COMPILED_AUX_SUMMARY COMPILED_WIRE_NEW'},finish_reason:'stop'}],usage:{prompt_tokens:2,completion_tokens:1,total_tokens:3}}));return;}
          response.setHeader('content-type','text/event-stream');response.end('data: '+JSON.stringify({vendor:'COMPILED_RAW',choices:[{delta:{content:'COMPILED_NATIVE_WIRE COMPILED_WIRE_NEW'},finish_reason:'stop'}]})+'\\n\\ndata: [DONE]\\n\\n');
        });await new Promise(resolve=>wire.listen(0,'127.0.0.1',resolve));
        await services.extensionRegistry.load('compiled-wire',api=>{wireApi=api;});
        const wireRemove=wireApi.registerProvider('mock',{overlay:true,defaultConfig:{model:'gpt-4o',apiKey:'COMPILED_WIRE_ORIGINAL'},create:config=>new OpenAiProvider({...config,type:'openai',transport:'sse',baseUrl:'http://127.0.0.1:'+wire.address().port})});
        wireApi.before('before:provider:request',event=>{wireRequest++;return{payload:{...event.payload,metadata:{nativeWire:'COMPILED_BODY'}}};});
        wireApi.before('before:provider:headers',event=>{assert.equal(event.headers.authorization,'Bearer COMPILED_WIRE_ORIGINAL');wireHeaders++;return{headers:{...event.headers,authorization:'Bearer COMPILED_WIRE_NEW'}};});
        wireApi.on('provider:transport:response',event=>{assert.equal(event.status,200);wireResponse++;});
        wireApi.on('provider:transport:event',event=>{assert.equal(event.data.vendor,'COMPILED_RAW');wireEvent++;});
        try {
          const response=await post('agent/runs',{cwd,provider:'mock',model:'gpt-4o',input:'COMPILED_WIRE_INPUT',toolPreset:'chat-only',autoCompaction:false,maxRetries:0});assert.equal(response.status,202);
          const {run}=await response.json();const settled=await services.agentRuntime.wait(run.id);assert.equal(settled.phase,'completed',JSON.stringify(settled));
          assert.deepEqual([wireReceipts.length,wireRequest,wireHeaders,wireResponse,wireEvent],[1,1,1,1,1]);
          const text=JSON.stringify(services.sessionManager.get(run.sessionId));assert(text.includes('COMPILED_NATIVE_WIRE'));assert(!/COMPILED_WIRE_ORIGINAL|COMPILED_WIRE_NEW/.test(text));
           const second=await post('agent/runs',{sessionId:run.sessionId,cwd,provider:'mock',model:'gpt-4o',input:'COMPILED_SECOND_INPUT',toolPreset:'chat-only',autoCompaction:false,maxRetries:0});assert.equal(second.status,202);assert.equal((await services.agentRuntime.wait((await second.json()).run.id)).phase,'completed');
           const compact=await post('agent/sessions/'+run.sessionId+'/compact',{provider:'mock',model:'gpt-4o'});assert.equal(compact.status,200,await compact.clone().text());assert.deepEqual([wireReceipts.length,wireRequest,wireHeaders,wireResponse,wireEvent],[3,3,3,3,2]);assert.equal(services.sessionManager.get(run.sessionId).metadata.compactionSummary,'COMPILED_AUX_SUMMARY [REDACTED]');assert(!/COMPILED_WIRE_ORIGINAL|COMPILED_WIRE_NEW/.test(JSON.stringify(services.sessionManager.get(run.sessionId))));
        } finally {wireRemove();await services.extensionRegistry.unload('compiled-wire');await new Promise(resolve=>{wire.close(resolve);wire.closeAllConnections();});}
        console.log('PUBLIC_EMITTED_SERVER_WIRE_OK');
        let physicalCalls=0,initialCalls=0;
        const destination=new MockProvider({type:'compiled-physical',model:'native'});
        destination.streamChat=async(_messages,_chunk,complete,_error,options)=>{physicalCalls++;assert.equal(options.model,'native');complete({content:'COMPILED_PHYSICAL_REPLY',model:'native',usage:{promptTokens:2,completionTokens:1,totalTokens:3}});};
        hostProxy.setCustomProvider('compiled-physical',destination);
        await services.extensionRegistry.load('compiled-selector',api=>api.registerTool({name:'select_compiled_physical',description:'Select configured physical destination',execute:async(_input,context)=>({content:JSON.stringify(await context.hostControl.selection.apply({kind:'model',provider:'compiled-physical',model:'native'}))})}));
        services.resolveProvider('mock').streamChat=async(_messages,_chunk,complete)=>{initialCalls++;complete({content:'',toolCalls:[{id:'compiled-select',name:'select_compiled_physical',input:{}}]});};
        const switched=await post('agent/runs',{cwd,provider:'mock',model:'mock-model',input:'Change physical destination',toolPreset:'full',autoCompaction:false,maxRetries:0});assert.equal(switched.status,202);const changed=(await switched.json()).run;assert.equal((await services.agentRuntime.wait(changed.id)).phase,'completed');assert.equal(initialCalls,1);assert.equal(physicalCalls,1);
        const changedSession=services.sessionManager.get(changed.sessionId);assert.equal(changedSession.messages.find(message=>message.name==='select_compiled_physical').content,JSON.stringify({status:'accepted'}));assert.equal(changedSession.providerConfig.type,'compiled-physical');assert.equal(changedSession.messages.at(-1).provider,'compiled-physical');assert.equal(changedSession.messages.at(-1).model,'native');assert.equal(changedSession.usage.totalTokens,3);assert.equal(hostProxy.getUsage('compiled-physical').requests,1);
        console.log('PUBLIC_EMITTED_SERVER_PHYSICAL_SELECTION_OK');
      }
      const bindProvider=()=>{services.resolveProvider('mock').streamChat=async(messages,_chunk,complete)=>{
        const result=messages.find(message=>message.role==='tool');
        if(result){assert.match(result.content,/^(first|second):7:true$/);complete({content:'done'});}
        else complete({content:'',toolCalls:[{id:'typed-call',name:'typed_server_tool',input:{}}]});
      };};bindProvider();
      const ask=async(expected)=>{const result=await post('agent/runs',{cwd,provider:'mock',input:'Use the typed tool.',toolPreset:'full',autoCompaction:false});assert.equal(result.status,202);const {run}=await result.json();assert.equal((await services.agentRuntime.wait(run.id)).phase,'completed');const tools=services.sessionManager.get(run.sessionId).messages.filter(message=>message.role==='tool');assert.equal(tools.length,1);assert.equal(tools[0].content,expected);};
      await ask('first:7:true');
      if(packageMode){
        const saved=await readFile(path.join(data,'plugins.json'));
        await stop();server=await start(config);base='http://127.0.0.1:'+server.port;
        assert(services.extensionRegistry.getTools().some(tool=>tool.name==='typed_server_tool'));
        assert.equal(await readFile(marker,'utf8'),'importedimported');
        assert.deepEqual(await readFile(path.join(data,'plugins.json')),saved);
        bindProvider();await ask('first:7:true');
      }
      await writeFile(helper,'export const value: string = "second";');response=await post('plugins/reload',{cwd});assert.deepEqual((await response.json()).reload.errors,[]);await ask('second:7:true');
      if(!manifestMode&&!packageMode){
        const localFile=path.join(directory(cwd),'session-generation.ts'), trace=path.join(root,'session-generation.log');
        const module=tag=>'import type {ExtensionAPI} from "@ai-harness/core";import {appendFileSync} from "node:fs";'
          +'const tag: string='+JSON.stringify(tag)+';const record=(event:string,id:string)=>appendFileSync('+JSON.stringify(trace)+',tag+" "+event+" "+id+"\\\\n");'
          +'export default (api:ExtensionAPI)=>{api.on("session:activate",event=>record(event.reason,event.sessionId));'
          +'api.before("before:session:branch",event=>{if(event.operation==="navigate")record("navigate",event.sourceSessionId);});'
          +'api.registerCommand("compiled-generation",{description:"Compiled addressed reload",handler:async(args,ctx)=>{const action=args==="reload"?{kind:"reload" as const}:{kind:"navigate" as const,entryId:args};return tag+":"+(await ctx.hostControl!.session!.apply(action)).status;}});};';
        await writeFile(localFile,module('shared'));
        assert.deepEqual((await (await post('plugins/reload',{cwd})).json()).reload.errors,[]);
        const sources=[];
        for(let i=0;i<2;i++){
          const created=await post('sessions',{cwd});assert.equal(created.status,201);const {id}=await created.json();
          const seed=await post('sessions/'+id+'/messages',{role:'user',content:'Retained'});assert.equal(seed.status,201);const {id:leaf}=await seed.json();
          assert.equal((await post('sessions/'+id+'/messages',{role:'assistant',content:'Abandoned'})).status,201);
          sources.push({id,leaf});
        }
        const [source,peer]=sources;
        const invoke=async(id,args)=>{const reply=await post('agent/sessions/'+id+'/commands/compiled-generation',{args,acceptSessionReload:true,acceptTreeNavigation:true});assert.equal(reply.status,200);return await reply.json();};
        await writeFile(localFile,module('isolated'));
        assert.deepEqual(await invoke(source.id,'reload'),{output:'shared:accepted',extensionsReloaded:true});
        assert.deepEqual(await invoke(source.id,source.leaf),{output:'isolated:accepted'});
        assert.deepEqual(await invoke(peer.id,peer.leaf),{output:'shared:accepted'});
        assert.equal(await readFile(trace,'utf8'),'isolated reload '+source.id+'\\n'+'isolated navigate '+source.id+'\\n'+'shared navigate '+peer.id+'\\n');
        for(const {id,leaf} of sources){
          assert.equal(services.sessionManager.get(id).activeLeafId,leaf);
          const removed=await fetch(base+'/api/sessions/'+id,{method:'DELETE',headers});assert.equal(removed.ok,true);
        }
        await rm(localFile);bindProvider();
        console.log('PUBLIC_EMITTED_SERVER_ISOLATED_JOURNAL_OK');
      }
      const previous=services.extensionRegistry.getTools().find(tool=>tool.name==='typed_server_tool');
      await writeFile(file(cwd),'const private_source_secret: = "private-value"');response=await post('plugins/reload',{cwd});const failed=await response.json();assert.equal(response.status,200);assert(failed.reload.errors.some(error=>error.message==='TypeScript extension evaluation failed.'));assert(!JSON.stringify(failed).includes('private_source_secret'));assert(!JSON.stringify(failed).includes('private-value'));const retained=services.extensionRegistry.getTools().find(tool=>tool.name==='typed_server_tool');if(packageMode){assert.equal(failed.reload.committed,true);assert.equal(retained,undefined);}else{assert.deepEqual(retained,previous);assert.equal(retained.execute,previous.execute);await ask('second:7:true');}
      if(manifestMode){await writeFile(path.join(directory(cwd),'package.json'),'{ "private_manifest_source" :');response=await post('plugins/reload',{cwd});const metadataFailure=await response.json();assert(metadataFailure.reload.errors.some(error=>error.message==='Extension manifest is invalid or exceeds its limits.'));assert(!JSON.stringify(metadataFailure).includes('private_manifest_source'));assert.equal(services.extensionRegistry.getTools().find(tool=>tool.name==='typed_server_tool').execute,previous.execute);await ask('second:7:true');}
      await writeFile(file(next),'const invalid: = 1');response=await post('plugins/reload',{cwd:next});assert.equal(response.status,200);assert((await response.json()).reload.errors.length>0);assert.equal(services.extensionRegistry.getTools().some(tool=>tool.name==='typed_server_tool'),false);assert(services.extensionRegistry.getTools().some(tool=>tool.name==='read'));
      console.log('PUBLIC_TYPESCRIPT_SERVER_OK');
    } finally {await stop();await rm(root,{recursive:true,force:true});}
  `], { timeout: 30_000, maxBuffer: 256_000 });
  expect(stderr).toBe(''); expect(stdout).toContain('PUBLIC_TYPESCRIPT_SERVER_OK');
  if (discovery === 'direct') { expect(stdout).toContain('PUBLIC_EMITTED_SERVER_MARKDOWN_OK');expect(stdout).toContain('PUBLIC_EMITTED_SERVER_HOST_CONTROL_OK'); expect(stdout).toContain('PUBLIC_EMITTED_SERVER_WIRE_OK'); expect(stdout).toContain('PUBLIC_EMITTED_SERVER_ISOLATED_JOURNAL_OK'); }
}, 35_000);
