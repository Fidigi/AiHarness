import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { createServer } from 'node:http';
import path from 'node:path';
import { EncryptedCredentialStore, executeShellCommand, ExtensionRegistry, MockProvider, OpenAiProvider, ProviderCredentialService, type AgentRunSnapshot, type ExtensionAPI, type ExtensionHostUsage } from '@ai-harness/core';
import { start, stop } from '../index.js';
import { createRuntimeServices, type RuntimeServices } from '../runtime/services.js';

let root: string, cwd: string, data: string, base: string, services: RuntimeServices;
let enrollOAuthSecret:(value:string)=>void;
const headers = { Authorization: 'Bearer extension-admin', 'Content-Type': 'application/json' };
const post = (route: string, body: unknown) => fetch(`${base}/api/${route}`, { method: 'POST', headers, body: JSON.stringify(body) });
beforeAll(async () => {
  vi.stubEnv('AI_HARNESS_AUTH_TOKEN', 'extension-user'); vi.stubEnv('AI_HARNESS_ADMIN_TOKEN', 'extension-admin');
  vi.stubEnv('AI_HARNESS_MASTER_KEY','synthetic-http-chooser-master');
  root = await mkdtemp(path.join(os.tmpdir(), 'aih-ext-http-')); cwd = path.join(root, 'work'); data = path.join(root, 'data');
  await mkdir(cwd); await mkdir(path.join(data, 'extensions'), { recursive: true });
  await writeFile(path.join(data, 'extensions', 'review.mjs'), `export default api => {
    api.registerTool({name:'host_deferred',description:'Owned deferred effect',exposure:'deferred',execute:async()=>({content:'HTTP_DEFERRED_EXECUTED'})});
    api.registerTool({name:'host_hidden',description:'Never declared',exposure:'hidden',execute:async()=>{throw Error('Hidden promoted');}});
    api.registerTool({name:'host_script',description:'Script only',exposure:'codemode',parameters:{type:'object',properties:{topic:{type:'string'}}},execute:async()=>({content:'HTTP_CODEMODE_EXECUTED'})});
    let retained,retainedSelection;
    api.registerCommand('host_select',{description:'Apply owned selection',handler:async(args,ctx)=>JSON.stringify(await ctx.hostControl.selection.apply(JSON.parse(args)))});
    api.registerCommand('host_selection',{description:'Read owned selection',handler:async(_args,ctx)=>JSON.stringify(await ctx.hostControl.selection.read())});
    api.registerCommand('host_selection_late',{description:'Retired selection',handler:async()=>JSON.stringify(await retainedSelection.read())});
    api.registerTool({name:'host_select_tool',description:'Choose next physical request',execute:async(_args,ctx)=>{
      retainedSelection=ctx.hostControl.selection;
      for(const change of [{kind:'model',provider:'mock',model:'mock-model'},{kind:'thinking',level:'max'},{kind:'tools',names:['review_probe','host_deferred','host_hidden','host_script','unknown']}]){const result=await retainedSelection.apply(change);if(result.status!=='accepted')throw Error('Owned selection refused '+change.kind);}
      return{content:JSON.stringify(await retainedSelection.read())};
    }});
    api.registerCommand('host_send',{description:'Native host send',handler:async(args,ctx)=>JSON.stringify(await ctx.hostControl.send(JSON.parse(args)))});
    api.registerCommand('host_stop',{description:'Native host stop',handler:async(_args,ctx)=>JSON.stringify(await ctx.hostControl.stop())});
    api.registerTool({name:'host_model_send',description:'Send model-owned quiet context',execute:async(_input,ctx)=>({content:JSON.stringify(await ctx.hostControl.send({kind:'custom',type:'review:tool',content:'HOST_TOOL_CONTEXT',triggerTurn:false}))})});
    api.registerTool({name:'host_model_stop',description:'Stop own model run',execute:async(_input,ctx)=>({content:JSON.stringify(await ctx.hostControl.stop())})});
    api.registerCommand('host_capture',{description:'Capture',handler:(_args,ctx)=>{retained=ctx.hostControl;return 'captured';}});
    api.registerCommand('host_late',{description:'Late',handler:async()=>JSON.stringify(await retained.send({kind:'user',content:'STALE'}))});
    api.registerCommand('component_probe',{description:'Native component',handler:async(args,ctx)=>JSON.stringify(await ctx.requestTerminalComponent(control=>{
      let count=0; return { render:size=>[args==='oversize'?'x'.repeat(16385):'COMPONENT '+count+' WIDTH '+size.columns+' <script>unsafe()</script>\\x1b]52;c;discard\\x07'],
        handleInput:data=>{if(data==='j')count++;if(data==='\\r')control.complete(count);control.requestRender();} };
    },{title:'Native component'}))});
    api.registerTool({name:'review_probe',description:'Review',execute:input=>({content:input.value})});
    api.before('before:provider', data=>({messages:data.messages.map(message=>message.role==='user' ? {...message,content:'MODEL_ONLY:' + message.content} : message)}));
    api.registerTool({name:'component_model',description:'Native model component',execute:async(_input,ctx)=>({content:JSON.stringify(await ctx.requestTerminalComponent(control=>({render:()=>['MODEL_COMPONENT'],handleInput:()=>control.complete('model-value')}),{title:'Model component'}))})});
    api.before('before:tool', data=>data.tool==='review_probe'?{input:{value:'HOOK_INPUT'}}:undefined);
    api.before('before:message', data=>({content:'OWNED:' + data.content}));
    api.before('before:tool:result', data=>{if(data.tool!=='review_probe')return;if(data.result.content!=='HOOK_INPUT')throw new Error('Transformed tool input did not execute');return {result:{content:'REPLACED',details:{reviewed:true},usage:{totalTokens:4}}};});
    api.before('before:tool:result', ()=>{throw new Error('PRIVATE_HOOK_FAILURE');});
    api.before('before:turn:end', async data=>{
      await data.context.sessionManager.appendCustomEntry(data.sessionId,'review:state',{round:data.round,private:'PRIVATE_HTTP_STATE'});
    });
    api.before('before:agent:settle', data=>data.round===1 ? {continuation:{type:'review:http',content:'HTTP_CONTINUATION'}} : undefined);
  };`);
  const server = await start({ port: 0, host: '127.0.0.1', dataDir: data, allowedRoots: [root], defaultCwd: cwd,
    runtimeServicesFactory: async (proxy, options) => { enrollOAuthSecret=value=>proxy.getCredentialRedactor().add(value); services = await createRuntimeServices(proxy, options); return services; } });
  base = `http://127.0.0.1:${server.port}`;
  const credentialInitialization = vi.spyOn(services.sessionManager, 'loadAllSessions');
  expect((await fetch(`${base}/api/plugins/release-notes?cwd=${encodeURIComponent(cwd)}`, { headers })).status).toBe(200);
  expect((await post('plugins/release-notes/initialize', { cwd })).status).toBe(200);
  expect(await(await fetch(`${base}/api/provider-registry/extension-oauth`,{headers})).json()).toEqual([]);
  expect((await fetch(`${base}/api/provider-registry/extension-oauth`,{method:'HEAD',headers})).status).toBe(200);
  expect(credentialInitialization).not.toHaveBeenCalled(); // Passive catalogue and notes do not initialize credentials.
  expect((await fetch(`${base}/api/workspaces/default`, { headers })).status).toBe(200);
  expect(credentialInitialization).toHaveBeenCalled(); // Ordinary ingress still initializes normally.
  await services.trustManager.trust(cwd);
});
afterAll(async () => { await stop(); vi.restoreAllMocks(); vi.unstubAllEnvs(); await rm(root, { recursive: true, force: true }); });

it('records one external receipt in trusted commands and totals it without touching provider billing', async () => {
  const source = await (await post('sessions',{cwd})).json();
  const peer = await (await post('sessions',{cwd})).json();
  await services.sessionManager.addMessage(source.id,{role:'assistant',content:'Measured prior answer',usage:{totalTokens:3,costUsd:0.125}});
  const receipt = {id:'http-external',usage:{totalTokens:7,costUsd:0.25}};
  let retained: ExtensionHostUsage | undefined;
  await services.extensionRegistry.load('external-receipt',api=>api.registerCommand('external-receipt',{
    description:'Owned cost receipt', async handler(args,ctx) {
      const record = ctx.hostControl!.recordExternalUsage!;
      if (args==='old') return (await retained!({...receipt,id:'too-late'})).status;
      if (args==='bad') return (await record({...receipt,usage:{costUsd:-1}})).status;
      if (args==='conflict') return (await record({...receipt,usage:{costUsd:1}})).status;
      retained = record;
      return (await record(receipt)).status;
    },
  }));
  const billed = vi.spyOn(services,'recordUsage');
  const stream = vi.spyOn(services.resolveProvider('mock')!,'streamChat');
  const command = async (id:string,args='') => {
    const reply = await post(`agent/sessions/${id}/commands/external-receipt`,{args});
    expect(reply.status).toBe(200);
    return (await reply.json()).output;
  };
  const info = async (id:string) => {
    const response = await fetch(`${base}/api/sessions/${id}/info`,{headers});
    expect(response.status).toBe(200);
    return response.json();
  };
  try {
    await services.trustManager.untrust(cwd);
    expect(await command(source.id)).toBe('refused');
    await services.trustManager.trust(cwd);
    expect(await command(source.id,'bad')).toBe('refused');
    expect(await command(source.id)).toBe('accepted');
    expect(await command(source.id)).toBe('accepted');
    expect(await command(source.id,'conflict')).toBe('refused');
    expect(await command(peer.id,'old')).toBe('cancelled');
    const diagnostic = await info(source.id);
    expect(diagnostic).toMatchObject({usage:{totalTokens:10,costUsd:0.375},counts:{total:1},contextUsedTokens:3});
    expect(JSON.stringify(diagnostic)).not.toContain(receipt.id);
    expect((await info(peer.id)).usage).toBeUndefined();
    const journal = await services.sessionManager.getRawEntries(source.id);
    expect(journal.filter(row=>row.type==='custom')).toMatchObject([{customType:'extension.external_usage',data:receipt}]);
    expect(services.agentRuntime.getSessionRun(source.id)).toBeUndefined();
    expect(billed).not.toHaveBeenCalled(); expect(stream).not.toHaveBeenCalled();
  } finally {
    await services.trustManager.trust(cwd);
    billed.mockRestore(); stream.mockRestore();
    await services.extensionRegistry.unload('external-receipt');
  }
});

it('completes only the addressed registered argument, rechecking trust and registration without invoking the handler', async () => {
  const name = 'owned-argument', secret = 'SYNTHETIC_COMPLETION_SECRET';
  enrollOAuthSecret(secret);
  const session = await (await post('sessions',{cwd})).json();
  const route = `agent/sessions/${session.id}/command-completion/${name}`;
  const palette = async () => {
    const response = await fetch(`${base}/api/agent/palette?${new URLSearchParams({cwd,sessionId:session.id})}`,{headers});
    expect(response.status).toBe(200);
    return (await response.json()).find((row:{name:string})=>row.name===name);
  };
  let entered!: () => void, release!: () => void;
  const ready = new Promise<void>(resolve => { entered=resolve; });
  const held = new Promise<void>(resolve => { release=resolve; });
  const handler = vi.fn(()=>'unexpected command');
  const complete = vi.fn(async ({text}:{text:string}) => {
    if (text==='held') { entered(); await held; }
    if (text==='private') return secret;
    if (text==='controls') return '\u001b[0m';
    if (text==='large') return 'é'.repeat(2049);
    return '-exact';
  });
  const register = (api:ExtensionAPI) => api.registerCommand(name,{description:'Owned argument',handler,completeArgument:complete});
  const stream = vi.spyOn(services.resolveProvider('mock')!,'streamChat');
  await services.extensionRegistry.load('argument-owner',register);
  try {
    const {completionId} = await palette();
    expect(completionId).toMatch(/^[a-f0-9-]{36}$/u);
    expect(complete).not.toHaveBeenCalled();
    const send = (text:string,cursor=text.length,scope=cwd) => post(route,{cwd:scope,completionId,text,cursor});
    expect((await send('é',2)).status).toBe(400);
    expect((await send('é',1,path.dirname(cwd))).status).toBe(204);
    expect((await send(secret)).status).toBe(204);
    expect(complete).not.toHaveBeenCalled();
    const result = await send('é tail',1);
    expect(result.status).toBe(200);
    expect(await result.json()).toEqual({insertion:'-exact'});
    const [args] = complete.mock.calls[0]!;
    expect(args).toEqual({text:'é tail',cursor:1,sessionId:session.id,cwd,signal:expect.any(AbortSignal)});
    expect(Object.isFrozen(args)).toBe(true);
    for (const bad of ['private','controls','large']) expect((await send(bad)).status).toBe(204);
    const pending = send('held');
    await ready;
    await services.trustManager.untrust(cwd);
    release();
    expect((await pending).status).toBe(204);
    await services.trustManager.trust(cwd);
    await services.extensionRegistry.unload('argument-owner');
    await services.extensionRegistry.load('argument-owner',register);
    expect((await palette()).completionId).not.toBe(completionId);
    expect((await send('stale registration')).status).toBe(204);
    expect(complete).toHaveBeenCalledTimes(5);
    expect(handler).not.toHaveBeenCalled();
    expect(stream).not.toHaveBeenCalled();
    expect(services.agentRuntime.getSessionRun(session.id)).toBeUndefined();
    expect(services.sessionManager.get(session.id)?.messages).toEqual([]);
  } finally {
    release(); stream.mockRestore();
    await services.trustManager.trust(cwd);
    await services.extensionRegistry.unload('argument-owner');
  }
});

it('distinguishes configured, resolved and historical post-hook prompts without running hooks on reads', async () => {
  const file = path.join(cwd, 'AGENTS.md'), previous = await readFile(file).catch(() => undefined);
  enrollOAuthSecret('PROMPT_INSPECTION_SECRET');
  await writeFile(file, 'PROJECT_PROMPT_INSPECTION PROMPT_INSPECTION_SECRET');
  const session = await (await post('sessions', { cwd })).json();
  await services.configurationStore.patch('session', { systemPrompt: '', model: 'mock-model' }, session.id);
  let hooks = 0;
  await services.extensionRegistry.load('prompt-inspection', api => api.before('before:provider', event => {
    hooks++;
    return { options: { ...event.options, systemPrompt: 'POST_HOOK_PROMPT PROMPT_INSPECTION_SECRET' } };
  }));
  const provider = services.resolveProvider('mock')!;
  const physical: string[] = [];
  const stream = vi.spyOn(provider, 'streamChat').mockImplementation(async (_messages, _delta, complete, _error, options) => {
    physical.push(options?.systemPrompt ?? ''); complete?.({ content: 'Prompt inspected' });
  });
  const inspect = async () => {
    const response = await fetch(`${base}/api/agent/sessions/${session.id}/capabilities`, { headers });
    expect(response.status).toBe(200); return await response.json();
  };
  try {
    const before = await inspect();
    expect(before.systemPrompt).toBe('');
    expect(before.promptInspection).toMatchObject({ sessionId: session.id, configured: '', resolvedPreview: expect.stringContaining('PROJECT_PROMPT_INSPECTION [REDACTED]') });
    expect(before.promptInspection.historical).toBeUndefined(); expect(hooks).toBe(0); expect(physical).toEqual([]);
    const run = async () => {
      const response = await post('agent/runs', { sessionId: session.id, cwd, provider: 'mock', input: 'Inspect prompt', maxRetries: 0 });
      expect(response.status).toBe(202); const { run } = await response.json();
      expect((await services.agentRuntime.wait(run.id))?.phase).toBe('completed');
    };
    await run();
    const after = await inspect(), count = hooks;
    expect(after.promptInspection.historical).toMatchObject({ stage: 'post-hook-pre-dispatch', provider: 'mock', model: 'mock-model',
      branchLeafId: services.sessionManager.get(session.id)!.activeLeafId, systemPrompt: 'POST_HOOK_PROMPT [REDACTED]' });
    expect(physical.every(text => text === 'POST_HOOK_PROMPT [REDACTED]')).toBe(true);
    expect(after.promptInspection.resolvedPreview).not.toContain('POST_HOOK_PROMPT');
    await services.configurationStore.patch('session', { model: 'next-model', systemPrompt: 'NEXT_CONFIG' }, session.id);
    const switched = await inspect();
    expect(switched.promptInspection.configured).toBe('NEXT_CONFIG');
    expect(switched.promptInspection.historical).toEqual(after.promptInspection.historical);
    expect(hooks).toBe(count);
    await services.extensionRegistry.unload('prompt-inspection');
    await run();
    const next = await inspect();
    expect(next.promptInspection.historical.model).toBe('next-model');
    expect(next.promptInspection.historical.systemPrompt).toContain('NEXT_CONFIG');
    expect(JSON.stringify([before, after, switched, next])).not.toContain('PROMPT_INSPECTION_SECRET');
  } finally {
    stream.mockRestore(); await services.extensionRegistry.unload('prompt-inspection');
    if (previous) await writeFile(file, previous); else await rm(file, { force: true });
  }
});

it('publishes inert accepted Markdown over authenticated state, preserves raw journal/context and withdraws without executing reads',async()=>{
 const provider=services.resolveProvider('mock')!,seen:string[]=[],rendered:Array<{kind:string;text:string}>=[],toolResults:string[]=[];let calls=0;
 const stream=vi.spyOn(provider,'streamChat').mockImplementation(async(messages,_chunk,complete)=>{seen.push(JSON.stringify(messages));calls++;complete?.(calls===1?{content:'',toolCalls:[{id:'http-markdown-tool',name:'review_probe',input:{}}]}:{content:'HTTP_RAW_MARKDOWN',usage:{promptTokens:1,completionTokens:1,totalTokens:2}});});
 await services.extensionRegistry.load('http-markdown',api=>{api.registerMarkdownRenderer(event=>{rendered.push({kind:event.kind,text:event.text});return '**HTTP_DISPLAY_ONLY** '+event.text+' <script>inert</script>';});api.registerToolRenderer('review_probe','result',event=>{toolResults.push(event.callId);return 'SPECIFIC_HTTP_TOOL '+event.text;});});
 try{
  const created=await post('agent/runs',{cwd,provider:'mock',input:'HTTP Markdown',toolPreset:'full',autoCompaction:false,maxRetries:0});expect(created.status).toBe(202);const {run}=await created.json();expect((await services.agentRuntime.wait(run.id))?.phase).toBe('completed');
  const read=()=>fetch(`${base}/api/agent/sessions/${run.sessionId}/state`,{headers});const first=await read();expect(first.status).toBe(200);const state=await first.json();expect(state.markdown.cwd).toBe(cwd);expect(state.markdown.items.length).toBeGreaterThanOrEqual(2);expect(rendered.some(event=>event.kind==='tool'&&event.text==='REPLACED')).toBe(true);
  const source=services.sessionManager.get(run.sessionId)!;for(const item of state.markdown.items){expect(source.messages.some(message=>message.id===item.messageId)).toBe(true);expect(item.text).toContain('HTTP_DISPLAY_ONLY');}expect(JSON.stringify(source.messages)).not.toContain('HTTP_DISPLAY_ONLY');expect(seen.every(value=>!value.includes('HTTP_DISPLAY_ONLY'))).toBe(true);
  const tool=source.messages.find(message=>message.role==='tool')!;expect(toolResults).toEqual(['http-markdown-tool']);expect(state.markdown.items.find((item:{messageId:string})=>item.messageId===tool.id)?.text).toContain('SPECIFIC_HTTP_TOOL **HTTP_DISPLAY_ONLY** REPLACED');expect(JSON.stringify([source.messages,seen])).not.toContain('SPECIFIC_HTTP_TOOL');
  tool.toolCallId='changed-correlation';try{const changed=await(await read()).json();expect(changed.markdown.items.some((item:{messageId:string})=>item.messageId===tool.id)).toBe(false);}finally{tool.toolCallId='http-markdown-tool';}
  expect(toolResults).toHaveLength(1);
  const before=[calls,rendered.length];await read();await read();expect([calls,rendered.length]).toEqual(before);const revision=state.markdown.revision;await services.extensionRegistry.unload('http-markdown');const retired=await(await read()).json();expect(retired.markdown.items).toEqual([]);expect(retired.markdown.revision).not.toBe(revision);expect(calls).toBe(before[0]);
  expect((await fetch(`${base}/api/agent/sessions/${run.sessionId}/state`)).status).toBe(401);
 }finally{stream.mockRestore();await services.extensionRegistry.unload('http-markdown');}
});

it('returns a redacted draft only to the opting-in command request, not state or a replacement owner',async()=>{
 const session=await(await post('sessions',{cwd})).json();const route=`agent/sessions/${session.id}/commands/draft-intent`;
 let started!:()=>void,release!:()=>void;const ready=new Promise<void>(r=>started=r),gate=new Promise<void>(r=>release=r);
 enrollOAuthSecret('PRIVATE_DRAFT_TOKEN');
 await services.extensionRegistry.load('draft-owner',api=>api.registerCommand('draft-intent',{description:'Edit caller draft',handler:async(args,_ctx,set,view,paste)=>{paste?.('before');set?.('/inert PRIVATE_DRAFT_TOKEN');paste?.(' PRIVATE_DRAFT');paste?.('_TOKEN');paste?.('');paste?.('é'.repeat(32769));view?.setTitle('Tab PRIVATE_DRAFT_TOKEN');view?.setTitle('bad\nline');view?.setTitle('é'.repeat(513));if(args==='hold'){started();await gate;}return 'ok';}}));
 try{expect(await(await post(route,{})).json()).toEqual({output:'ok'});expect(await(await post(route,{acceptDraftText:true})).json()).toEqual({output:'ok',draftIntent:{cwd,sessionId:session.id,text:'/inert [REDACTED]'}});
 expect(await(await post(route,{acceptViewTitle:true})).json()).toEqual({output:'ok',titleIntent:{sessionId:session.id,cwd,text:'Tab [REDACTED]'}});expect(services.sessionManager.get(session.id)?.title).not.toBe('Tab [REDACTED]');
 expect(await(await post(route,{acceptEditorPaste:true})).json()).toEqual({output:'ok',draftIntent:{sessionId:session.id,cwd,kind:'paste',text:'before [REDACTED]'}});
 expect(await(await post(route,{acceptEditorPaste:true,acceptDraftText:true})).json()).toEqual({output:'ok',draftIntent:{sessionId:session.id,cwd,text:'/inert [REDACTED] [REDACTED]'}});
 const pending=post(route,{acceptEditorPaste:true,acceptDraftText:true,acceptViewTitle:true,args:'hold'});await ready;await services.extensionRegistry.unload('draft-owner');release();expect(await(await pending).json()).toEqual({output:'ok'});expect(services.agentRuntime.getSessionRun(session.id)).toBeUndefined();expect(JSON.stringify(services.sessionManager.get(session.id))).not.toContain('/inert');
 }finally{release();await services.extensionRegistry.unload('draft-owner');}
});

it('refuses overlapping workspace reloads without redirecting admitted extension discovery',async()=>{
 const peer=path.join(root,'reload-peer'),projectExtensions=(dir:string)=>path.join(dir,'.ai-harness','extensions');
 await mkdir(projectExtensions(cwd),{recursive:true});await mkdir(projectExtensions(peer),{recursive:true});
 const entry=(dir:string)=>path.join(projectExtensions(dir),'reload-proof.mjs');
 for(const [dir,command] of [[cwd,'source-reload-proof'],[peer,'peer-reload-proof']]){
   await writeFile(entry(dir),`export default api=>{api.registerCommand(${JSON.stringify(command)},{description:'Workspace proof',handler:()=> 'loaded'});${dir===cwd?"api.registerCommand('mcp',{description:'Project MCP command',handler:()=> 'owned'});api.registerTool({name:'project_scope_probe',description:'Local tool',execute:()=>({content:'PROJECT_TOOL_EXECUTED'})});api.before('before:agent',event=>event.input==='PROJECT_AGENT_SCOPE'?{input:'PROJECT_AGENT_REPLACEMENT'}:undefined);api.before('before:tool',event=>event.tool==='review_probe'?{cancel:true,reason:'PROJECT_TOOL_VETO'}:undefined);api.before('before:input',event=>event.input.content==='PROJECT_INPUT_SCOPE'?{handled:true}:undefined);api.before('before:shell',event=>event.command==='printf PROJECT_SHELL_NATIVE'?{result:{exitCode:0,output:'PROJECT_SHELL_REPLACEMENT'}}:undefined);":''}};`);
 }
 await services.trustManager.trust(peer);
 const registry=services.extensionRegistry,discover=services.pluginService.getEnabledResourceLocations.bind(services.pluginService);
 let entered!:()=>void,release!:()=>void;
 const ready=new Promise<void>(r=>entered=r),held=new Promise<void>(r=>release=r);
 const localJournal:string[]=[],globalJournal:string[]=[];
 const observe=(rows:string[])=>(api:Parameters<Parameters<typeof registry.load>[1]>[0])=>{
   api.on('session:create',({sessionId})=>{rows.push(`create:${sessionId}`);});
   api.on('session:delete',({sessionId})=>{rows.push(`delete:${sessionId}`);});
 };
 await registry.load('local-journal-observer',observe(localJournal),{cwd,project:true,isTrusted:()=>true});
 await registry.load('global-journal-observer',observe(globalJournal));
 const discovery=vi.spyOn(services.pluginService,'getEnabledResourceLocations').mockImplementationOnce(async(...args)=>{entered();await held;return discover(...args);});
 const pending=post('agent/reload',{cwd});
 try{
   await ready;
   expect(services.captureExtensionWorkspace(cwd)).toBeUndefined();
   const competing=await post('agent/reload',{cwd:peer});
   release();const response=await pending;expect(response.status).toBe(200);expect(await response.json()).toMatchObject({committed:true,errors:[]});
   expect(registry.getCommand('source-reload-proof')).toBeDefined();expect(registry.getCommand('peer-reload-proof')).toBeUndefined();
   expect(competing.status).toBe(409);expect(await competing.json()).toMatchObject({code:'EXTENSION_RELOAD_BUSY'});
   const source=services.captureExtensionWorkspace(cwd)!;expect(source.aborted).toBe(false);
   const local=await services.sessionManager.create({cwd}),foreign=await services.sessionManager.create({cwd:peer});
   const create=async(root:string)=> (await (await post('sessions',{cwd:root})).json()).id as string;
   const remove=async(id:string)=>{expect((await fetch(`${base}/api/sessions/${id}`,{method:'DELETE',headers})).ok).toBe(true);};
   try {
     const one=await create(cwd),two=await create(peer),revoked=await create(cwd);
     expect(one).toBeTruthy();expect(two).toBeTruthy();expect(revoked).toBeTruthy();
     await remove(two);await remove(one);
     await services.trustManager.untrust(cwd);
     try { await remove(revoked); } finally { await services.trustManager.trust(cwd); }
     expect(globalJournal).toEqual([`create:${local.id}`,`create:${foreign.id}`,`create:${one}`,`create:${two}`,`create:${revoked}`,`delete:${two}`,`delete:${one}`,`delete:${revoked}`]);
     expect(localJournal).toEqual([`create:${local.id}`,`create:${one}`,`create:${revoked}`,`delete:${one}`]);
   } finally {await registry.unload('local-journal-observer');await registry.unload('global-journal-observer');}
   const command=(id:string)=>post(`agent/sessions/${id}/commands/source-reload-proof`,{});
   expect(await(await command(local.id)).json()).toEqual({output:'loaded'});
   expect((await command(foreign.id)).status).toBe(409);
   const submit=(sessionId:string,root:string)=>post('agent/runs',{sessionId,cwd:root,provider:'mock',toolPreset:'chat-only',input:'PROJECT_INPUT_SCOPE'});
   const handled=await submit(local.id,cwd);expect(handled.status).toBe(200);expect(await handled.json()).toMatchObject({handled:true});
   expect(local.messages).toEqual([]);expect(services.agentRuntime.getSessionRun(local.id)).toBeUndefined();
   const dispatched=await submit(foreign.id,peer);expect(dispatched.status).toBe(202);
   expect((await services.agentRuntime.wait((await dispatched.json()).run.id))?.phase).toBe('completed');
   expect(foreign.messages.find(message=>message.role==='user')?.content).toBe('PROJECT_INPUT_SCOPE');
   const shell=async(sessionId:string,root:string)=>{
     const response=await post('agent/commands',{sessionId,cwd:root,command:'printf PROJECT_SHELL_NATIVE'});
     expect(response.status).toBe(202);
     return services.commandRuntime.wait((await response.json()).id);
   };
   expect(await shell(local.id,cwd)).toMatchObject({exitCode:0,output:'PROJECT_SHELL_REPLACEMENT'});
   expect(await shell(foreign.id,peer)).toMatchObject({exitCode:0,output:'PROJECT_SHELL_NATIVE'});
   const declarations=new Map<string,string[]>(), localTools:string[]=[], allTools:string[]=[];
   const localObserver='project-tool-observation', globalObserver='global-tool-observation';
   await services.extensionRegistry.load(localObserver,api=>{api.on('tool:call',event=>{localTools.push(event.tool);});},
     {cwd,project:true,isTrusted:()=>services.trustManager.isTrusted(cwd)});
   await services.extensionRegistry.load(globalObserver,api=>{api.on('tool:call',event=>{allTools.push(event.tool);});});
   const stream=vi.spyOn(services.resolveProvider('mock')!,'streamChat').mockImplementation(async(messages,_chunk,complete,_error,options)=>{
     const id=options!.sessionId!;
     declarations.set(id,(options?.tools??[]).map(tool=>tool.name));
     if(!messages.some(message=>message.role==='tool')){
       complete?.({content:'',toolCalls:[{id:'project-test-call',name:'project_scope_probe',input:{}},
         {id:'global-test-call',name:'review_probe',input:{value:'Original'}}]});
     }else complete?.({content:'Scoped tool proof'});
   });
   try{
     for(const session of [local,foreign]){
       const reply=await post('agent/runs',{sessionId:session.id,cwd:session.cwd,provider:'mock',toolPreset:'full',input:'PROJECT_AGENT_SCOPE',autoCompaction:false});
       expect(reply.status).toBe(202);
       expect((await services.agentRuntime.wait((await reply.json()).run.id))?.phase).toBe('completed');
     }
     expect(local.messages.filter(message=>message.role==='user').at(-1)?.content).toBe('PROJECT_AGENT_REPLACEMENT');
     expect(foreign.messages.filter(message=>message.role==='user').at(-1)?.content).toBe('PROJECT_AGENT_SCOPE');
     expect(declarations.get(local.id)).toContain('project_scope_probe');
     expect(local.messages.find(message=>message.name==='project_scope_probe')?.content).toContain('PROJECT_TOOL_EXECUTED');
     expect(declarations.get(foreign.id)).not.toContain('project_scope_probe');
     expect(declarations.get(foreign.id)).toContain('review_probe');
     expect(foreign.messages.find(message=>message.name==='project_scope_probe')).toMatchObject({isError:true});
     expect(JSON.stringify(foreign.messages)).not.toContain('PROJECT_TOOL_EXECUTED');
     expect(local.messages.find(message=>message.name==='review_probe')).toMatchObject({isError:true,content:expect.stringContaining('PROJECT_TOOL_VETO')});
     expect(foreign.messages.find(message=>message.name==='review_probe')).toMatchObject({content:'REPLACED'});
     expect(allTools).toEqual(['project_scope_probe','review_probe']);
     expect(localTools).toEqual(['project_scope_probe']);
   }finally{stream.mockRestore();await services.extensionRegistry.unload(localObserver);await services.extensionRegistry.unload(globalObserver);}
   const names=async(workspace?:string,projectId?:string)=>{
     const query=new URLSearchParams();
     if(workspace)query.set('cwd',workspace);
     if(projectId)query.set('projectId',projectId);
     const response=await fetch(`${base}/api/agent/palette?${query}`,{headers});
     expect(response.status).toBe(200);return (await response.json()).map(({name}:{name:string})=>name);
   };
   const catalogue=async(id:string)=>{
     const snapshot=await services.agentRuntime.createHostControl(id)?.context?.read();
     expect(snapshot?.status).toBe('accepted');return snapshot?.status==='accepted'?snapshot.state.catalogue.commands.map(row=>row.name):[];
   };
   expect(await names(cwd)).toContain('source-reload-proof');
   expect(await names(peer)).not.toContain('source-reload-proof');
   expect(await names()).not.toContain('source-reload-proof');
   expect(await names(cwd,'mismatched-workspace')).not.toContain('source-reload-proof');
   const mcpOwner=async(workspace:string)=>{
     const response=await fetch(`${base}/api/mcp?cwd=${encodeURIComponent(workspace)}`,{headers});
     expect(response.status).toBe(200);return (await response.json()).command.owner;
   };
   expect(await mcpOwner(cwd)).toBe('extension');
   expect(await mcpOwner(peer)).toBe('builtin');
   expect(await catalogue(local.id)).toContain('source-reload-proof');
   expect(await catalogue(foreign.id)).not.toContain('source-reload-proof');
   await services.trustManager.untrust(cwd);
   try{
     expect((await command(local.id)).status).toBe(409);
     expect(await names(cwd)).not.toContain('source-reload-proof');
   }finally{await services.trustManager.trust(cwd);}
   const successor=await post('agent/reload',{cwd:peer});expect(successor.status).toBe(200);expect(await successor.json()).toMatchObject({committed:true,errors:[]});
   expect(source.aborted).toBe(true);expect(registry.getCommand('source-reload-proof')).toBeUndefined();expect(registry.getCommand('peer-reload-proof')).toBeDefined();
   expect(services.captureExtensionWorkspace(peer)?.aborted).toBe(false);
   expect(await names(peer)).toContain('peer-reload-proof');
   expect(await names(cwd)).not.toContain('peer-reload-proof');
 }finally{
   release();await pending;discovery.mockRestore();await rm(entry(cwd),{force:true});await services.reloadResources({cwd});
 }
});

it.each(['import','factory'] as const)('withdraws a Server reload when trust changes during a project module %s',async phase=>{
 const project=path.join(root,`reload-trust-${phase}`),dir=path.join(project,'.ai-harness','extensions');
 const entry=path.join(dir,'held.mjs'),entered=path.join(project,'entered'),release=path.join(project,'release');
 const factory=path.join(project,'factory'),prior=path.join(project,'prior');
 await mkdir(dir,{recursive:true});await services.trustManager.trust(project);
 await writeFile(entry,`import {appendFile} from 'node:fs/promises';export default async api=>{
 await appendFile(${JSON.stringify(prior)},'prior\u0020');api.registerCommand('prior-reload-trust',{description:'Previous generation',handler:()=> 'prior'});};`);
 expect(await(await post('agent/reload',{cwd:project})).json()).toMatchObject({committed:true,errors:[]});
 const lease=services.captureExtensionWorkspace(project)!;
 const hold=`await writeFile(${JSON.stringify(entered)},'entered');while(!await readFile(${JSON.stringify(release)},'utf8').catch(()=>''))await new Promise(r=>setTimeout(r,10));`;
 await writeFile(entry,`import {readFile,writeFile} from 'node:fs/promises';${phase==='import'?hold:''}
 export default async api=>{await writeFile(${JSON.stringify(factory)},'entered');
 api.registerCommand('new-reload-trust',{description:'Candidate generation',handler:()=> 'new'});${phase==='factory'?hold:''}};`);
 const pending=post('agent/reload',{cwd:project});
 try{
   await vi.waitFor(async()=>expect(await readFile(entered,'utf8')).toBe('entered'));
   expect(lease.aborted).toBe(true);
   await services.trustManager.untrust(project);await writeFile(release,'release');
   const response=await pending;expect(response.status).toBe(200);
   expect(await response.json()).toMatchObject({committed:false,loadedExtensions:[],errors:[{path:'<generation>',message:'Extension reload admission changed.'}]});
   expect(services.captureExtensionWorkspace(project)).toBeUndefined();
   expect(services.extensionRegistry.getCommand('prior-reload-trust')).toBeUndefined();
   expect(services.extensionRegistry.getCommand('new-reload-trust')).toBeUndefined();
   expect(await readFile(factory,'utf8').catch(()=>undefined)).toBe(phase==='factory'?'entered':undefined);
   expect(await readFile(prior,'utf8')).toBe('prior ');
 }finally{await writeFile(release,'release');await pending;await services.reloadResources({cwd});}
});

it('does not enter a retired command or its replacement after a held trust lookup',async()=>{
 const {id}=await(await post('sessions',{cwd})).json(),route=`agent/sessions/${id}/commands/preflight-owner`;
 const old=vi.fn(()=> 'old'),replacement=vi.fn(()=> 'new');
 await services.extensionRegistry.load('preflight',api=>api.registerCommand('preflight-owner',{description:'Old',handler:old}));
 let enter!:()=>void,release!:()=>void;const ready=new Promise<void>(r=>enter=r),held=new Promise<void>(r=>release=r);
 const trust=vi.spyOn(services.trustManager,'isTrusted').mockImplementationOnce(async()=>{enter();await held;return true;});
 const pending=post(route,{acceptDraftText:true});
 try{await ready;await services.extensionRegistry.unload('preflight');
  await services.extensionRegistry.load('preflight',api=>api.registerCommand('preflight-owner',{description:'Replacement',handler:replacement}));
  release();const refused=await pending;expect(refused.status).toBe(409);expect(await refused.json()).toMatchObject({code:'EXTENSION_COMMAND_CHANGED'});
  expect(old).not.toHaveBeenCalled();expect(replacement).not.toHaveBeenCalled();
  expect(await(await post(route,{})).json()).toEqual({output:'new'});expect(replacement).toHaveBeenCalledOnce();
 }finally{release();trust.mockRestore();await pending;await services.extensionRegistry.unload('preflight');}
});

it('routes HTTP commands and input through the addressed session registry',async()=>{
 const manager=services.sessionManager,runtime=services.agentRuntime;
 const create=async()=>{const reply=await post('sessions',{cwd});expect(reply.status).toBe(201);return manager.get((await reply.json()).id)!;};
 const local=await create(),peer=await create();
 const isolated=new ExtensionRegistry({providerFactories:'local'}),replacement=new ExtensionRegistry({providerFactories:'local'});
 const old=vi.fn(()=>'isolated'),fresh=vi.fn(()=>'replacement');
 let inputEntered!:()=>void, releaseInput!:()=>void;
 const inputReady=new Promise<void>(r=>inputEntered=r), inputGate=new Promise<void>(r=>releaseInput=r);
 await services.extensionRegistry.load('routing',api=>api.registerCommand('routing-proof',{description:'Shared',handler:()=>'shared'}));
 await isolated.load('routing',api=>{
  api.registerCommand('routing-proof',{description:'Isolated',handler:old});
  api.before('before:input',async event=>{
   if(event.input.content==='held-input'){inputEntered();await inputGate;}
   return {input:{...event.input,content:'ISOLATED:'+event.input.content}};
  });
 },{cwd,project:true,isTrusted:()=>services.trustManager.isTrusted(cwd)});
 await replacement.load('routing',api=>api.registerCommand('routing-proof',{description:'Replacement',handler:fresh}));
 const command=(id:string)=>post(`agent/sessions/${id}/commands/routing-proof`,{});
 try{
  expect(runtime.bindSessionExtensionRegistry(local,isolated)).toBe(true);
  expect(await(await command(local.id)).json()).toEqual({output:'isolated'});
  expect(await(await command(peer.id)).json()).toEqual({output:'shared'});
  for(const [source,input] of [[local,'ISOLATED:proof'],[peer,'proof']] as const){
   const reply=await post('agent/runs',{sessionId:source.id,cwd,provider:'mock',input:'proof',toolPreset:'chat-only',autoCompaction:false});
   expect(reply.status).toBe(202);expect((await runtime.wait((await reply.json()).run.id))?.phase).toBe('completed');
   expect(source.messages.find(row=>row.role==='user')?.content).toBe(input);
  }
  const input=post('agent/runs',{sessionId:local.id,cwd,provider:'mock',input:'held-input',toolPreset:'chat-only',autoCompaction:false});
  await inputReady;
  let enter!:()=>void,release!:()=>void;const ready=new Promise<void>(r=>enter=r),held=new Promise<void>(r=>release=r);
  const trust=vi.spyOn(services.trustManager,'isTrusted').mockImplementationOnce(async()=>{enter();await held;return true;});
  const pending=command(local.id);
  try{
   await ready;expect(runtime.bindSessionExtensionRegistry(local,replacement)).toBe(true);release();
   const response=await pending;expect(response.status).toBe(409);expect(await response.json()).toMatchObject({code:'EXTENSION_COMMAND_CHANGED'});
   expect(old).toHaveBeenCalledOnce();expect(fresh).not.toHaveBeenCalled();
   expect(await(await command(local.id)).json()).toEqual({output:'replacement'});
   expect(await(await command(peer.id)).json()).toEqual({output:'shared'});
   releaseInput();const refused=await input;expect(refused.status).toBe(409);
   expect(local.messages.filter(row=>row.role==='user').map(row=>row.content)).toEqual(['ISOLATED:proof']);
  }finally{release();releaseInput();trust.mockRestore();await Promise.all([pending,input]);}
 }finally{await manager.delete(local.id);await manager.delete(peer.id);await isolated.unloadAll();await replacement.unloadAll();await services.extensionRegistry.unload('routing');}
});

it('reloads only the addressed session from an owned command and retains the prior generation on failure',async()=>{
 const folder=path.join(cwd,'.ai-harness','extensions'), file=path.join(folder,'session-reload-proof.mjs');
 await mkdir(folder,{recursive:true});
 const mcpLog=path.join(root,'session-reload-second-mcp.jsonl');
 const mcpPeer=path.resolve('packages/core/src/mcp/fixtures/resource-server.mjs');
 const providerLog=path.join(root,'session-provider.jsonl'), declarationsLog=path.join(root,'session-model-declarations.txt');
 const lifecycleLog=path.join(root,'session-generation-lifecycle.jsonl');
 const lifecycle=async()=> (await readFile(lifecycleLog,'utf8').catch(()=> '')).trim().split('\n').filter(Boolean);
 const journalLog=path.join(root,'session-generation-hooks.jsonl');
 const selectionLog=path.join(root,'session-generation-selection.jsonl');
 const module=(tag:string)=>`import {MockProvider} from '@ai-harness/core';import {appendFileSync} from 'node:fs';
 export default api=>{
   api.registerProvider('mock',{overlay:true,create:(config,original)=>{
     if(!original)throw Error('Expected native base');
     const model=new MockProvider(config);
     model.getPublishedModels=()=>{appendFileSync(${JSON.stringify(declarationsLog)},'${tag} ');
       return [{id:'model-${tag}',name:'Model ${tag}',capabilities:{toolCalls:true,imageInput:false,reasoning:false}}];};
     model.chat=async()=>({content:'summary-${tag}'});
     model.streamChat=async(_messages,_chunk,complete,_error,options)=>{
       appendFileSync(${JSON.stringify(providerLog)},JSON.stringify({tag:'${tag}',tools:options.tools.map(tool=>tool.name)})+'\\n');
       complete({content:'provider-${tag}'});
     };
     return model;
   }});
   const oauth='synthetic-reload-oauth-${tag}';
   api.registerProvider(oauth,{create:config=>new MockProvider(config)});
   const login=()=>({version:1,type:'oauth',accessToken:'SYNTHETIC_SESSION_OAUTH_${tag}'});
   api.registerOAuthProvider(oauth,{name:'Reload OAuth ${tag}',login,refreshToken:login,getApiKey:credential=>credential.accessToken});
   api.registerMcpServer('reload_${tag}',${JSON.stringify({command:process.execPath,args:[mcpPeer],env:tag==='second'?{MCP_RESOURCE_LOG:mcpLog,MCP_RICH_TOOL:'yes'}:{} })});
   api.registerCommand('session-reload-proof',{description:'Check reload',handler:async(args,ctx)=>args==='reload'
     ? (await ctx.hostControl.session?.apply({kind:'reload'}))?.status ?? 'unavailable'
     : args==='mcp' ? (await ctx.hostControl.refreshMcp()).status
     : args==='tree' ? (await ctx.hostControl.session.apply({kind:'navigate',entryId:ctx.sessionManager.get(ctx.currentSessionId).messages[0].id,summarize:true})).status
     : args==='select' ? (await ctx.hostControl.selection.apply({kind:'model',provider:'mock',model:'model-second'})).status : '${tag}'});
   api.registerCommand('reload-${tag}',{description:'Palette ${tag}',handler:()=> '${tag}'});
   api.on('selection:model',receipt=>appendFileSync(${JSON.stringify(selectionLog)},['${tag}',receipt.sessionId,receipt.model].join(' ')+String.fromCharCode(10)));
   for(const event of ['session:activate','session:deactivate','session:create','session:delete','message:add','compaction:end']){
     api.on(event,({sessionId,reason})=>appendFileSync(${JSON.stringify(lifecycleLog)},['${tag}',event,sessionId,reason].filter(Boolean).join(' ')+'\\n'));
   }
   for(const event of ['before:session:branch','before:session:summary','before:session:compaction']){
     api.before(event,receipt=>{appendFileSync(${JSON.stringify(journalLog)},['${tag}',event,receipt.sessionId??receipt.sourceSessionId].join(' ')+'\\n');});
   }
   api.before('before:input',event=>({input:{...event.input,content:'${tag}:'+event.input.content}}));
 };`;
 const create=async()=>{const reply=await post('sessions',{cwd});expect(reply.status).toBe(201);return (await reply.json()).id as string;};
 const source=await create(),peer=await create();
 const args=(value:string,acceptSessionReload=true)=>({args:value,acceptSessionReload,acceptIdleWait:true,acceptTreeNavigation:true,acceptTreeSummary:true});
 const route=(id:string)=>`agent/sessions/${id}/commands/session-reload-proof`;
 const invoke=async(id:string,value:string,optIn=true)=>{
   const reply=await post(route(id),args(value,optIn));expect(reply.status).toBe(200);return (await reply.json()).output;
 };
 await writeFile(file,module('first'));
 try{
   expect((await services.reloadResources({cwd})).committed).toBe(true);
   const shared=services.captureExtensionWorkspace(cwd);
   await writeFile(file,module('second'));
   expect(await invoke(source,'reload',false)).toBe('refused');
   const user=await fetch(`${base}/api/${route(source)}`,{method:'POST',headers:{...headers,Authorization:'Bearer extension-user'},body:JSON.stringify(args('reload'))});
   expect(user.status).toBe(200);expect((await user.json()).output).toBe('refused');
   expect(await invoke(source,'read')).toBe('first');
   for(const id of [source,peer])expect(await invoke(id,'mcp')).toBe('accepted');
   const prepared=(id:string)=>services.mcpHost.getPreparedTools(id);
   const oldTool='mcp__reload_first__read_mcp_resource', newTool='mcp__reload_second__read_mcp_resource';
   const oldSource=prepared(source), retainedPeer=prepared(peer);
   expect(oldSource.has(oldTool)).toBe(true);expect(retainedPeer.has(oldTool)).toBe(true);
   const execute=(owner:string,tools:typeof oldSource,name=oldTool)=>tools.execute(name,{uri:'fixture://audio'},
     {sessionManager:services.sessionManager,currentSessionId:owner,cwd,notify(){}});
   const retained=async(id:string,tools:typeof oldSource)=>{
     const result=await execute(id,tools);
     return `${base}/api/mcp/content/${id}/${/mcp-content:([a-f0-9-]{36})/u.exec(result.content)![1]}`;
   };
   const localContent=await retained(source,oldSource),peerContent=await retained(peer,retainedPeer);
   let entered!:()=>void,release!:()=>void;
   const ready=new Promise<void>(r=>entered=r),gate=new Promise<void>(r=>release=r);
   const inventory=services.pluginService.getEnabledResourceLocations.bind(services.pluginService);
   const held=vi.spyOn(services.pluginService,'getEnabledResourceLocations').mockImplementationOnce(async(...input)=>{entered();await gate;return inventory(...input);});
   const reload=invoke(source,'reload');
   try{
     await Promise.race([ready,reload.then(value=>{throw Error(`Reload did not start: ${value}`);})]);
     expect(await invoke(source,'reload')).toBe('refused');
     expect(await invoke(peer,'read')).toBe('first');
     expect(await lifecycle()).toEqual([]);
     const competing=await post('agent/runs',{sessionId:source,cwd,provider:'mock',input:'competing',toolPreset:'chat-only'});
     expect(competing.status).toBe(409);expect(await competing.json()).toMatchObject({code:'SESSION_EXTENSION_RELOAD_BUSY'});
     release();expect(await reload).toBe('accepted');
   }finally{release();held.mockRestore();await reload;}
   const activated=`second session:activate ${source} reload`;
   expect(await lifecycle()).toEqual([activated]);
   expect(shared?.aborted).toBe(false);
   expect(await invoke(source,'read')).toBe('second');expect(await invoke(peer,'read')).toBe('first');
   const palette=async(id:string,root=cwd)=>{
     const reply=await fetch(`${base}/api/agent/palette?${new URLSearchParams({cwd:root,sessionId:id})}`,{headers});
     expect(reply.ok).toBe(true);
     return (await reply.json() as {name:string}[]).map(row=>row.name).filter(name=>name.startsWith('reload-'));
   };
   expect(await palette(source)).toEqual(['reload-second']);
   expect(await palette(peer)).toEqual(['reload-first']);
   const models=async(sessionId:string)=>await fetch(`${base}/api/models?${new URLSearchParams({sessionId,refresh:'true'})}`,{headers});
   const capturedDeclarations=await readFile(declarationsLog,'utf8');
   for(const [sessionId,tag] of [[source,'second'],[peer,'first']]){
     const response=await models(sessionId);expect(response.status).toBe(200);
     const catalogue=await response.json();
     expect(catalogue.providers.find((row:{provider:string})=>row.provider==='mock').models
       .filter((row:{id:string})=>row.id.startsWith('model-')).map((row:{id:string})=>row.id)).toEqual([`model-${tag}`]);
   }
   expect(await readFile(declarationsLog,'utf8')).toBe(capturedDeclarations);
   await expect(readFile(providerLog)).rejects.toMatchObject({code:'ENOENT'});
   const oauthRoute='provider-registry/extension-oauth';
   const choices=async(sessionId:string)=>{
     const reply=await fetch(`${base}/api/${oauthRoute}?${new URLSearchParams({sessionId})}`,{headers});
     expect(reply.status).toBe(200);
     return (await reply.json() as {id:string;generation:string}[]).filter(row=>row.id.startsWith('synthetic-reload-oauth-'));
   };
   const [choice,...others]=await choices(source);
   expect(others).toEqual([]);expect(choice?.id).toBe('synthetic-reload-oauth-second');
   expect((await choices(peer)).map(row=>row.id)).toEqual(['synthetic-reload-oauth-first']);
   const enroll=(sessionId:string,confirm:boolean)=>post(`${oauthRoute}/${choice.id}`,{sessionId,confirm,generation:choice.generation});
   expect((await enroll(peer,true)).status).toBe(409);
   expect((await enroll(source,false)).status).toBe(400);
   expect(await palette(source,path.dirname(cwd))).toEqual([]);
   await expect(readFile(mcpLog)).rejects.toMatchObject({code:'ENOENT'});
   expect(prepared(source).has(oldTool)).toBe(false);
   expect(await invoke(source,'mcp')).toBe('accepted');
   expect(prepared(source).has(newTool)).toBe(true);
   expect(prepared(source).has(oldTool)).toBe(false);
   expect(prepared(peer).has(oldTool)).toBe(true);expect(prepared(peer).has(newTool)).toBe(false);
   expect(await readFile(mcpLog,'utf8')).toContain('tools/list');
   expect((await fetch(localContent,{headers})).status).toBe(404);
   expect((await fetch(peerContent,{headers})).status).toBe(200);
   await expect(execute(source,oldSource)).rejects.toThrow();
   expect((await execute(source,prepared(source),newTool)).content).toContain('mcp-content:');
   expect((await execute(peer,retainedPeer)).content).toContain('mcp-content:');
   await services.trustManager.untrust(cwd);
   try {
     expect(await palette(source)).toEqual([]);
     expect((await models(source)).status).toBe(409);
     expect(await choices(source)).toEqual([]);
     expect((await enroll(source,true)).status).toBe(409);
     await services.sessionManager.addMessage(source,{role:'assistant',content:'untrusted event'},{skipAutoCompaction:true});
   } finally {await services.trustManager.trust(cwd);}
   expect(await lifecycle()).toEqual([activated]);
   expect((await enroll(source,true)).status).toBe(201);
   const store=new EncryptedCredentialStore(path.join(data,'credentials.enc'),'synthetic-http-chooser-master');await store.load();
   const credentials=new ProviderCredentialService({store});
   expect(credentials.readStoredCredential(choice.id)).toMatchObject({type:'oauth',accessToken:'SYNTHETIC_SESSION_OAUTH_second'});
   expect(credentials.readStoredCredential('synthetic-reload-oauth-first')).toBeUndefined();
   expect(services.resolveProvider(choice.id)).toBeUndefined();
   for (const [sessionId,tag,tool] of [[source,'second',newTool],[peer,'first',oldTool]]) {
     const reply=await post('agent/runs',{sessionId,cwd,provider:'mock',input:'proof',toolPreset:'full',autoCompaction:false});
     expect(reply.status).toBe(202);expect((await services.agentRuntime.wait((await reply.json()).run.id))?.phase).toBe('completed');
     const messages=services.sessionManager.get(sessionId)?.messages;
     expect(messages?.filter(row=>row.role==='user').map(row=>row.content)).toEqual([`${tag}:proof`]);
     expect(messages?.at(-1)?.content).toBe(`OWNED:provider-${tag}`);
     const physical=JSON.parse((await readFile(providerLog,'utf8')).trim().split('\n').at(-1)!);
     expect(physical.tag).toBe(tag);
     expect(physical.tools.filter((name:string)=>name===oldTool || name===newTool)).toEqual([tool]);
     for(let i=0;i<4;i++)await services.sessionManager.addMessage(sessionId,{role:i%2?'assistant':'user',content:`Compaction seed ${i}`},{skipAutoCompaction:true});
     const compact=await post(`agent/sessions/${sessionId}/compact`,{provider:'mock'});
     expect(compact.status).toBe(200);expect(await compact.json()).toMatchObject({summary:`summary-${tag}`});
     expect(await invoke(sessionId,'tree')).toBe('accepted');
   }
   expect((await readFile(journalLog,'utf8')).trim().split('\n')).toEqual([[source,'second'],[peer,'first']].flatMap(([id,tag])=>
     ['compaction','branch','summary'].map(kind=>`${tag} before:session:${kind} ${id}`)));
   expect(await invoke(source,'select')).toBe('accepted');
   expect(await invoke(peer,'select')).toBe('refused');
   expect(services.sessionManager.get(source)?.model).toBe('model-second');
   expect(services.sessionManager.get(peer)?.model).not.toBe('model-second');
    expect((await readFile(selectionLog,'utf8')).trim()).toBe(`second ${source} model-second`);
   await writeFile(file,`export default api=>{api.registerProvider('mock',{overlay:true,create:()=>{throw Error('candidate provider failed');}});};`);
   expect(await invoke(source,'reload')).toBe('refused');
   expect(await invoke(source,'read')).toBe('second');expect(await invoke(peer,'read')).toBe('first');
   expect(await lifecycle()).toEqual([activated,...(['second','first'] as const).flatMap((tag,i)=>{
     const id=i===0?source:peer;
     return [...Array(6).fill(`${tag} message:add ${id}`),`${tag} compaction:end ${id}`];
   })]);
   const beforeClone=await readFile(journalLog,'utf8'), globalClone=vi.fn();
   await services.extensionRegistry.load('global-clone-observer',api=>{api.before('before:session:branch',globalClone);});
   await services.trustManager.untrust(cwd);
   try {
     for(const sessionId of [source,peer]) {
       const cloned=await post(`sessions/${sessionId}/clone`,{});expect(cloned.status).toBe(201);
       const {id}=await cloned.json();expect(id).not.toBe(sessionId);
       expect((await fetch(`${base}/api/sessions/${id}`,{method:'DELETE',headers})).ok).toBe(true);
     }
     expect(await readFile(journalLog,'utf8')).toBe(beforeClone);
     expect(globalClone).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({sourceSessionId:peer,operation:'clone'}));
   } finally {
     await services.trustManager.trust(cwd);
     await services.extensionRegistry.unload('global-clone-observer');
   }
   const beforeReplacement=await lifecycle();
   await writeFile(file,module('third'));
   const replaced=await post(route(source),args('reload'));
   expect(replaced.status).toBe(200);
   expect(await replaced.json()).toEqual({output:'cancelled',extensionsReloaded:true});
   expect(await invoke(source,'read')).toBe('third');expect(await invoke(peer,'read')).toBe('first');
   for(const id of [source,peer])expect((await fetch(`${base}/api/sessions/${id}`,{method:'DELETE',headers})).ok).toBe(true);
   expect(await lifecycle()).toEqual([...beforeReplacement,`second session:deactivate ${source} reload`,`third session:activate ${source} reload`,
     `third session:delete ${source}`,`first session:delete ${peer}`]);
 }finally{await rm(file,{force:true});await services.sessionManager.delete(source);await services.sessionManager.delete(peer);await services.mcpHost.releaseSession(peer);await services.reloadResources({cwd});}
});

it('never executes registered panels on passive HTTP reads, including before first admission and after withdrawal',async()=>{
 const {id}=await(await post('sessions',{cwd})).json(),route=`${base}/api/agent/sessions/${id}/extensions`,read=async()=>(await fetch(route,{headers})).json();
 const render=vi.fn(({currentSessionId,provider})=>`<b>${currentSessionId}:${provider}</b>`);
 const terminalFrame=vi.fn(()=> 'TERMINAL_ONLY_FRAME');
 await services.extensionRegistry.load('widget',api=>{
   api.registerUI({name:'test-panel',render});
   for(const placement of ['footer','title','working','hidden-thinking'] as const)api.registerUI({name:`${placement}-only`,placement,render:terminalFrame});
 });
 try{expect(await read()).toEqual([]);expect(render).not.toHaveBeenCalled();
  const response=await post('agent/runs',{sessionId:id,cwd,provider:'mock',input:'native widget frame',toolPreset:'chat-only',autoCompaction:false,maxRetries:0});expect(response.status).toBe(202);await services.agentRuntime.wait((await response.json()).run.id);
  for(let i=0;i<2;i++)expect(await read()).toEqual([{name:'test-panel',extensionId:'widget',placement:'status',content:`<b>${id}:mock</b>`}]);
  expect(render).toHaveBeenCalledOnce();await services.trustManager.untrust(cwd);expect(await read()).toEqual([]);await services.trustManager.trust(cwd);
  await services.extensionRegistry.unload('widget');expect(await read()).toEqual([]);expect(render).toHaveBeenCalledOnce();expect(terminalFrame).not.toHaveBeenCalled();
 }finally{await services.trustManager.trust(cwd);await services.extensionRegistry.unload('widget');}
});
it('restores only visible active custom text on explicit passive state reads',async()=>{
 const {id}=await(await post('sessions',{cwd})).json(),manager=services.sessionManager;
 const renderer=vi.fn(()=> 'NEVER_RENDER_ON_GET');await services.extensionRegistry.load('cold-visible',api=>{api.registerMessageRenderer('cold:visible',renderer);});
 try{
  const root=await manager.appendCustomMessage(id,'cold:visible','VISIBLE <b>literal</b>',{display:true,details:{value:'PRIVATE_DETAIL'}});
  await manager.appendCustomMessage(id,'cold:visible','ABANDONED_VISIBLE');await manager.navigateTree(id,root!.id);
  await manager.appendCustomMessage(id,'cold:hidden','HIDDEN_TEXT',{display:false});await manager.appendCustomMessage(id,'cold:large','é'.repeat(280000));
  const route=`${base}/api/agent/sessions/${id}/state`,get=async()=> (await fetch(route+'?visibleCustom=true',{headers})).json();
  expect((await fetch(route+'?visibleCustom=true')).status).toBe(401);expect((await(await fetch(route,{headers})).json()).visibleCustom).toBeUndefined();
  for(let i=0;i<2;i++){const state=await get();expect(state.visibleCustom).toEqual({cwd,items:[{id:root!.id,text:'VISIBLE <b>literal</b>'}]});expect(state.session.messages).toEqual([]);}
  const leaf=manager.get(id)!.activeLeafId!,source=manager.get(id)!;
  let enter!:()=>void,release!:()=>void;const ready=new Promise<void>(r=>enter=r),held=new Promise<void>(r=>release=r);
  const trust=vi.spyOn(services.trustManager,'isTrusted').mockImplementationOnce(async()=>{enter();await held;return true;});
  const pending=get();try{await ready;services.agentRuntime.createHostControl(id);
    for(const target of [root!.id,leaf])expect(await services.agentRuntime.navigateHostTree(source,target,new AbortController().signal,async()=>true,()=>{})).toBe(true);
  }finally{release();trust.mockRestore();}
  expect((await pending).visibleCustom.items).toEqual([]);expect((await get()).visibleCustom.items).toHaveLength(1);
  await services.trustManager.untrust(cwd);expect((await get()).visibleCustom.items).toEqual([]);expect(renderer).not.toHaveBeenCalled();expect(services.agentRuntime.getSessionRun(id)).toBeUndefined();
 }finally{await services.trustManager.trust(cwd);await services.extensionRegistry.unload('cold-visible');}
});

it('publishes passive call and progress frames only while their exact invocation and renderer survive',async()=>{
 const provider=services.resolveProvider('mock')!;let first=true,unregister!:()=>void,entered!:()=>void,release!:()=>void;
 const ready=new Promise<void>(done=>entered=done),gate=new Promise<void>(done=>release=done),renderer=vi.fn(()=> 'LIVE_CALL_ONLY');
 let update!:()=>void,reported!:()=>void;const updateGate=new Promise<void>(r=>update=r),observed=new Promise<void>(r=>reported=r),progressRenderer=vi.fn(()=> 'LIVE_PROGRESS_ONLY');
 const stream=vi.spyOn(provider,'streamChat').mockImplementation(async(_messages,_chunk,complete)=>{complete?.(first?{content:'',toolCalls:[{id:'native-call',name:'held_frame',input:{value:1}}]}:{content:'finished'});first=false;});
 await services.extensionRegistry.load('held-frame',api=>{api.registerToolRenderer('held_frame','call',renderer);unregister=api.registerToolRenderer('held_frame','progress',progressRenderer);api.registerTool({name:'held_frame',description:'Held',execute:async(input,ctx)=>{expect(input).toEqual({value:1});entered();await updateGate;await ctx.onProgress!({version:1,content:'original progress'});reported();await gate;return {content:'raw tool'};}});});
 try{const response=await post('agent/runs',{cwd,provider:'mock',input:'run a tool',toolPreset:'full',autoCompaction:false,maxRetries:0});expect(response.status).toBe(202);const {run}=await response.json();await ready;
 const read=async()=>{const response=await fetch(`${base}/api/agent/sessions/${run.sessionId}/state`,{headers});expect(response.status).toBe(200);return response.json();};
 const state=await read();expect(state.run.activeTool.id).toBe('native-call');expect(state.markdown.calls).toEqual([{presentationId:state.run.activeTool.presentationId,text:'LIVE_CALL_ONLY'}]);await read();expect(renderer).toHaveBeenCalledOnce();update();await observed;
 const next=await read();expect(next.run.activeTool.progress.content).toBe('original progress');expect(next.markdown.calls).toEqual([{presentationId:state.run.activeTool.presentationId,text:'LIVE_PROGRESS_ONLY',sequence:next.run.activeTool.progress.sequence}]);expect(progressRenderer).toHaveBeenCalledOnce();
 unregister();expect((await read()).markdown.calls).toBeUndefined();release();expect((await services.agentRuntime.wait(run.id)).phase).toBe('completed');expect(JSON.stringify(services.sessionManager.get(run.sessionId))).not.toMatch(/LIVE_(CALL|PROGRESS)_ONLY/);
 }finally{update();release();stream.mockRestore();await services.extensionRegistry.unload('held-frame');}
});

it('decorates the exact committed tool and assistant rows even when message listeners append indistinguishable peers',async()=>{
 const session=await services.sessionManager.create({cwd}),provider=services.resolveProvider('mock')!;let turns=0,peer=false;
 const stream=vi.spyOn(provider,'streamChat').mockImplementation(async(_messages,_chunk,complete)=>{turns++;complete?.(turns===1?{content:'',toolCalls:[{id:'same-call',name:'review_probe',input:{}}]}:{content:'final'});});
 const manager=services.sessionManager;
 const duplicate=async(event:{sessionId:string;role:string})=>{
   if(peer||event.sessionId!==session.id||!['assistant','tool'].includes(event.role))return;
   const original=session.messages.at(-1)!;if(original.toolCalls?.length)return;peer=true;
   try{await manager.addMessage(session.id,{role:original.role,name:original.name,toolCallId:original.toolCallId,content:original.content,metadata:{peer:true}});}finally{peer=false;}
 };
 manager.on('message:add',duplicate);await services.extensionRegistry.load('identity-view',api=>{api.registerMarkdownRenderer(event=>'display '+event.text);});
 try{const reply=await post('agent/runs',{sessionId:session.id,cwd,provider:'mock',input:'identity check',toolPreset:'full',autoCompaction:false,maxRetries:0});const {run}=await reply.json();expect((await services.agentRuntime.wait(run.id)).phase).toBe('completed');
 const items=services.agentRuntime.snapshot(session.id).markdown!.items;for(const role of ['assistant','tool']){const matches=session.messages.filter(row=>row.role===role&&!row.toolCalls?.length&&row.content);expect(matches.some(row=>row.metadata?.peer)).toBe(true);expect(items.filter(item=>matches.some(row=>row.id===item.messageId)).map(item=>item.messageId).sort()).toEqual(matches.filter(row=>!row.metadata?.peer).map(row=>row.id).sort());}
 }finally{manager.off('message:add',duplicate);await services.extensionRegistry.unload('identity-view');stream.mockRestore();}
});

it('offers a same-workspace view switch only to the opting-in command, and rechecks its destination before reply',async()=>{
 const create=async()=>(await(await post('sessions',{cwd})).json()).id as string;
 const source=await create(),target=await create(),foreign=await services.sessionManager.create({cwd:root}),child=await create();await services.sessionManager.update(child,{metadata:{subagent:true}});
 const route=`agent/sessions/${source}/commands/view-switch`;
 let entered!:()=>void,release!:()=>void;const ready=new Promise<void>(r=>entered=r),gate=new Promise<void>(r=>release=r);
 await services.extensionRegistry.load('view-owner',api=>api.registerCommand('view-switch',{description:'Switch just this view',handler:async(args,ctx,setDraft)=>{
  setDraft?.('not for another view');
  const child=ctx.hostControl?.session;if(!child)return 'absent';const result=await child.apply({kind:'switch',sessionId:args==='hold'?target:args});
  if(args==='hold'){entered();await gate;}return result.status;
 }}));
 try{expect(await(await post(route,{args:target})).json()).toEqual({output:'absent'});
 for(const id of [source,foreign.id,child,'missing'])expect(await(await post(route,{args:id,acceptViewSwitch:true})).json()).toEqual({output:'refused'});
 expect(await(await post(route,{args:target,acceptViewSwitch:true})).json()).toEqual({output:'accepted',viewSwitch:{sessionId:source,cwd,targetId:target}});
 await services.trustManager.untrust(cwd);try{expect(await(await post(route,{args:target,acceptViewSwitch:true})).json()).toEqual({output:'absent'});}finally{await services.trustManager.trust(cwd);}
 const pending=post(route,{args:'hold',acceptViewSwitch:true,acceptDraftText:true});await ready;await services.sessionManager.delete(target);release();expect(await(await pending).json()).toEqual({output:'accepted'});
 expect(services.agentRuntime.getSessionRun(source)).toBeUndefined();expect(services.sessionManager.get(source)?.messages).toEqual([]);
 }finally{release();await services.extensionRegistry.unload('view-owner');}
});

it('navigates the same journal only on tree opt-in, keeping tool selection but retiring queued work',async()=>{
 const {id}=await(await post('sessions',{cwd})).json(),manager=services.sessionManager,session=manager.get(id)!;
 await manager.addMessage(id,{role:'user',content:'TREE_RETAINED'});const target=session.messages[0].id;
 await manager.addMessage(id,{role:'assistant',content:'TREE_ABANDONED'});
 const old=services.agentRuntime.createHostControl(id)!;
 expect((await old.selection!.apply({kind:'tools',names:['review_probe']})).status).toBe('accepted');
 expect((await old.send({kind:'custom',type:'tree:parked',content:'TREE_PARKED',delivery:'nextTurn'})).status).toBe('accepted');
 let staged!:()=>void,deliver!:()=>void;const stagedReady=new Promise<void>(r=>staged=r),delivery=new Promise<void>(r=>deliver=r);
 const labelHook=vi.fn(() => ({label:'TREE_DISPLAY_LABEL'}));
 await services.extensionRegistry.load('tree',api=>{api.before('before:session:branch',event=>{
  if(event.sourceSessionId===id&&event.operation==='navigate')return labelHook();
 });api.registerCommand('old-draft',{description:'Held reply',handler:async(args,ctx,set,view)=>{set?.('OLD_DRAFT');view?.setTitle('OLD_TITLE');if(args==='now')return ctx.hostControl?'unexpected control':'done';staged();await delivery;return 'done';}});api.registerCommand('tree',{description:'Tree',handler:async(args,ctx)=>{
   const result=await ctx.hostControl!.session!.apply({kind:'navigate',entryId:target,summarize:args==='summary'});return result.status;
 }});});
 const route=`agent/sessions/${id}/commands/tree`, stream=vi.spyOn(services.resolveProvider('mock')!,'streamChat').mockImplementation(async(_messages,_chunk,complete)=>{complete?.({content:'answer'});});
 try{
  expect(await(await post(route,{acceptViewSwitch:true})).json()).toEqual({output:'refused'});
  expect(await(await post(route,{acceptTreeNavigation:true,args:'summary'})).json()).toEqual({output:'refused'});
  const late=post(`agent/sessions/${id}/commands/old-draft`,{acceptDraftText:true,acceptViewTitle:true});await stagedReady;
  let entered!:()=>void,release!:()=>void;const admitted=new Promise<void>(r=>entered=r),gate=new Promise<void>(r=>release=r);
  const save=services.sessionStore.saveSession.bind(services.sessionStore), held=vi.spyOn(services.sessionStore,'saveSession').mockImplementationOnce(async(...args)=>{entered();await gate;return save(...args);});
  const pending=post(route,{acceptTreeNavigation:true});try{await admitted;
    await expect(services.agentRuntime.start({sessionId:id,cwd,provider:'mock',input:'must not race navigation'})).rejects.toThrow('déjà actif');
    expect((await old.send({kind:'custom',type:'late',content:'wrong branch'})).status).toBe('refused');
    expect(await(await post(`agent/sessions/${id}/commands/old-draft`,{args:'now',acceptDraftText:true,acceptViewTitle:true})).json()).toEqual({output:'done'});
  }finally{release();held.mockRestore();}
  expect(await(await pending).json()).toEqual({output:'accepted'});
  deliver();expect(await(await late).json()).toEqual({output:'done'});
  expect(session.activeLeafId).toBe(target);expect(session.messages.map(m=>m.content)).toEqual(['TREE_RETAINED']);expect(stream).not.toHaveBeenCalled();
  expect((await old.activity!.read()).status).toBe('cancelled');expect(JSON.stringify(await manager.getRawEntries(id))).toContain('TREE_ABANDONED');
  const readState=async()=>{const reply=await fetch(`${base}/api/agent/sessions/${id}/state`,{headers});expect(reply.ok).toBe(true);return (await reply.json()).session;};
  expect(await readState()).toMatchObject({activeLeafId:target,activeNavigationLabel:'TREE_DISPLAY_LABEL'});
  const next=await post('agent/runs',{sessionId:id,cwd,provider:'mock',input:'TREE_NEXT',autoCompaction:false,maxRetries:0});expect(next.status).toBe(202);await services.agentRuntime.wait((await next.json()).run.id);
  expect(await readState()).not.toHaveProperty('activeNavigationLabel');expect(labelHook).toHaveBeenCalledOnce();
  const [messages,,,,options]=stream.mock.calls[0]!;expect(JSON.stringify(messages)).toContain('TREE_RETAINED');expect(JSON.stringify(messages)).not.toMatch(/TREE_ABANDONED|TREE_PARKED|TREE_DISPLAY_LABEL/);expect(options?.tools?.map(tool=>tool.name)).toEqual(['review_probe']);
 }finally{deliver();stream.mockRestore();await services.extensionRegistry.unload('tree');}
});

it('requires separate consent for tool-free branch summary work and rechecks trust after the paid call',async()=>{
 const {id}=await(await post('sessions',{cwd})).json(),manager=services.sessionManager,session=manager.get(id)!;
 await manager.addMessage(id,{role:'user',content:'RETAIN_ROOT'});const target=session.activeLeafId!;
 await manager.addMessage(id,{role:'assistant',content:'SUMMARIZE_ABANDONED'});const from=session.activeLeafId!;
 const command=`agent/sessions/${id}/commands/summary-tree`,run=(enabled:boolean)=>post(command,{acceptTreeNavigation:true,acceptTreeSummary:enabled});
 let entered!:()=>void,release!:()=>void;const ready=new Promise<void>(r=>entered=r),held=new Promise<void>(r=>release=r);
 const billed=vi.spyOn(services,'recordUsage');let revoke=true,veto=true;const branch=vi.fn(),tree=vi.fn();
 const chat=vi.spyOn(services.resolveProvider('mock')!,'chat').mockImplementation(async()=>{
   if(revoke){entered();await held;await services.trustManager.untrust(cwd);}return {content:'BOUNDED_BRANCH_SUMMARY',model:'mock-model',usage:{promptTokens:11,completionTokens:3,totalTokens:14}};
 });
 await services.extensionRegistry.load('summary-tree',api=>{
   api.before('before:session:branch',event=>{if(event.operation==='navigate'){branch(event);if(veto)return false;}});
   api.on('session:tree',tree);
   api.registerCommand('summary-tree',{description:'Navigate with summary',handler:async(_args,ctx)=>(await ctx.hostControl!.session!.apply({kind:'navigate',entryId:target,summarize:true,instructions:'Focus on the decision'})).status});
 });
 try{expect(await(await run(false)).json()).toEqual({output:'refused'});expect(chat).not.toHaveBeenCalled();expect(branch).not.toHaveBeenCalled();
   expect(await(await run(true)).json()).toEqual({output:'refused'});
   expect(branch).toHaveBeenCalledExactlyOnceWith({operation:'navigate',sourceSessionId:id,entryId:target,position:'at',externalSource:false,signal:expect.any(AbortSignal)});
   expect(session.activeLeafId).toBe(from);expect(chat).not.toHaveBeenCalled();expect(billed).not.toHaveBeenCalled();
   veto=false;
   const pending=run(true);await ready;
   try{
     await expect(services.agentRuntime.start({sessionId:id,cwd,provider:'mock',input:'must not overtake the branch summary'})).rejects.toThrow('déjà actif');
     expect(await(await run(true)).json()).toEqual({output:'refused'});
   }finally{release();}
   expect((await(await pending).json()).output).not.toBe('accepted');expect(chat).toHaveBeenCalledTimes(1);expect(billed).toHaveBeenCalledExactlyOnceWith('mock','mock-model',expect.objectContaining({totalTokens:14}));expect(session.activeLeafId).toBe(from);
   expect(tree).not.toHaveBeenCalled();
   await services.trustManager.trust(cwd);revoke=false;expect(await(await run(true)).json()).toEqual({output:'accepted'});
   expect(tree).toHaveBeenCalledExactlyOnceWith({sessionId:id,previousEntryId:from,entryId:session.activeLeafId,summaryEntryId:session.activeLeafId});expect(chat).toHaveBeenCalledTimes(2);expect(billed).toHaveBeenCalledTimes(2);
   const [messages,opts]=chat.mock.calls[1];expect(opts).toMatchObject({sessionId:id,tools:[],maxRetries:0});expect(JSON.stringify(messages)).toContain('Focus on the decision');expect(JSON.stringify(messages)).toContain('SUMMARIZE_ABANDONED');expect(JSON.stringify(messages)).not.toContain('RETAIN_ROOT');
   expect((await manager.getRawEntries(id)).filter(row=>row.type==='branch_summary')).toEqual([expect.objectContaining({id:session.activeLeafId,parentEntryId:target,fromEntryId:from,summary:'BOUNDED_BRANCH_SUMMARY',usage:expect.objectContaining({totalTokens:14})})]);expect(session.messages.map(m=>m.content)).toEqual(['RETAIN_ROOT']);
 }finally{release();billed.mockRestore();chat.mockRestore();await services.trustManager.trust(cwd);await services.extensionRegistry.unload('summary-tree');}
});

it('keeps only the source reserved after withdrawal of an already dispatched branch summary',async()=>{
 const {id}=await(await post('sessions',{cwd})).json(),manager=services.sessionManager,runtime=services.agentRuntime;
 await manager.addMessage(id,{role:'user',content:'keep'});const session=manager.get(id)!,target=session.activeLeafId!;
 await manager.addMessage(id,{role:'assistant',content:'summarize'});const original=session.activeLeafId;
 let entered!:()=>void,release!:()=>void;const ready=new Promise<void>(r=>entered=r),held=new Promise<void>(r=>release=r);
 const chat=vi.spyOn(services.resolveProvider('mock')!,'chat').mockImplementation(async()=>{entered();await held;return {content:'Not published'};});
 await services.extensionRegistry.load('held-summary',api=>api.registerCommand('held-summary',{description:'Held branch summary',handler:async(_args,ctx)=>(await ctx.hostControl!.session!.apply({kind:'navigate',entryId:target,summarize:true})).status}));
 const pending=post(`agent/sessions/${id}/commands/held-summary`,{acceptTreeNavigation:true,acceptTreeSummary:true});
 try{
   await ready;await services.extensionRegistry.unload('held-summary');expect(await(await pending).json()).toEqual({output:'cancelled'});
   const settlement=runtime.capturePendingAgentWork(id);expect(settlement).toBeInstanceOf(Promise);
   await expect(runtime.start({sessionId:id,cwd,provider:'mock',input:'blocked'})).rejects.toThrow('déjà actif');
   const peer=await manager.create({cwd});const run=await runtime.start({sessionId:peer.id,cwd,provider:'mock',input:'independent',toolPreset:'chat-only'});await runtime.wait(run.id);
   release();await settlement;expect(runtime.capturePendingAgentWork(id)).toBeUndefined();expect(session.activeLeafId).toBe(original);
 }finally{release();await pending;chat.mockRestore();await services.extensionRegistry.unload('held-summary');}
});

it('creates and clones only on explicit write opt-in, with one destination per command and fresh trust after branch hooks',async()=>{
 const {id}=await(await post('sessions',{cwd})).json();await services.sessionManager.addMessage(id,{role:'user',content:'original prefix'});
 const source=services.sessionManager.get(id)!, originalId=source.messages[0].id;
 const route=`agent/sessions/${id}/commands/create-view`;
 const invoke=async(args:string,allow=true)=>(await post(route,{args,acceptViewSwitch:true,acceptViewCreate:allow})).json();
 let revoke=false;
 await services.extensionRegistry.load('view-create',api=>{
  api.before('before:session:branch',async event=>{if(revoke&&event.operation==='clone')await services.trustManager.untrust(cwd);});
  api.registerCommand('create-view',{description:'Create an independent command view',handler:async(args,ctx)=>{
   const child=ctx.hostControl!.session!;if(args==='race')return JSON.stringify((await Promise.all([child.apply({kind:'new'}),child.apply({kind:'new'})])).map(r=>r.status).sort());
   if(args.startsWith('fork:'))return JSON.stringify(await child.apply({kind:'fork',entryId:args.slice(5)}));
   return (await child.apply({kind:args==='new'?'new':'clone'})).status;
  }});
 });
 try{const before=services.sessionManager.list().length;
  expect(await invoke('clone',false)).toEqual({output:'refused'});expect(services.sessionManager.list()).toHaveLength(before);
  const empty=await invoke('race');expect(JSON.parse(empty.output)).toEqual(['accepted','refused']);expect(services.sessionManager.list()).toHaveLength(before+1);expect(services.sessionManager.get(empty.viewSwitch.targetId)).toMatchObject({cwd,messages:[]});
  const clone=await invoke('clone');expect(clone.output).toBe('accepted');const snapshot=await services.sessionStore.getSessionSnapshot(clone.viewSwitch.targetId);expect(snapshot?.session.messages[0].content).toBe('original prefix');expect(snapshot?.session.messages[0].id).not.toBe(originalId);
  // The exact selected text must be safe for an inert Web draft before any copy is written.
  const forkRequest=(entry:string)=>post(route,{args:'fork:'+entry,acceptViewCreate:true,acceptViewSwitch:true,acceptDraftText:true});
  await services.sessionManager.addMessage(id,{role:'user',content:'oversize '+ 'é'.repeat(32768)});
  const beforeForkIds=(await services.sessionStore.listSessionIds()).sort();
  const oversized=await(await forkRequest(source.messages.at(-1)!.id)).json();expect(oversized.viewSwitch).toBeUndefined();expect(JSON.parse(oversized.output).status).toBe('refused');expect((await services.sessionStore.listSessionIds()).sort()).toEqual(beforeForkIds);
  const forkArgs='fork:'+originalId;
  expect(JSON.parse((await invoke(forkArgs)).output).status).toBe('refused');
  const fork=await(await post(route,{args:forkArgs,acceptViewCreate:true,acceptViewSwitch:true,acceptDraftText:true})).json();
  expect(JSON.parse(fork.output)).toMatchObject({status:'accepted',text:'original prefix',sessionId:fork.viewSwitch.targetId});expect(fork.viewSwitch.text).toBe('original prefix');expect(services.sessionManager.get(fork.viewSwitch.targetId)).toMatchObject({parentId:id,messages:[]});
  const stored=(await services.sessionStore.listSessionIds()).sort();revoke=true;const denied=await invoke('clone');expect(denied.viewSwitch).toBeUndefined();expect(denied.output).not.toBe('accepted');expect(services.sessionManager.list()).toHaveLength(before+3);expect((await services.sessionStore.listSessionIds()).sort()).toEqual(stored);
  expect(source.messages[0].id).toBe(originalId);expect(services.agentRuntime.getSessionRun(id)).toBeUndefined();
 }finally{await services.trustManager.trust(cwd);await services.extensionRegistry.unload('view-create');}
});

it('keeps an accepted native clone but withholds the view reply if source ancestry changes before command settlement',async()=>{
 const {id}=await(await post('sessions',{cwd})).json();await services.sessionManager.addMessage(id,{role:'user',content:'admitted prefix'});
 let accepted!:(id:string)=>void,release!:()=>void;const saved=new Promise<string>(r=>accepted=r),gate=new Promise<void>(r=>release=r);
 await services.extensionRegistry.load('late-view',api=>api.registerCommand('late-clone',{description:'Stage clone',handler:async(_args,ctx,setDraft)=>{
  setDraft?.('discard with stale view');const result=await ctx.hostControl!.session!.apply({kind:'clone'});if(result.status!=='accepted')throw Error('Clone not admitted.');accepted(result.sessionId);await gate;return 'done';
 }}));
 try{const pending=post(`agent/sessions/${id}/commands/late-clone`,{acceptViewCreate:true,acceptViewSwitch:true,acceptDraftText:true});const copy=await saved;
 await services.sessionManager.addMessage(id,{role:'user',content:'new source context'});release();expect(await(await pending).json()).toEqual({output:'done'});
 expect((await services.sessionStore.getSessionSnapshot(copy))?.session.messages.map(row=>row.content)).toEqual(['admitted prefix']);expect(services.sessionManager.get(id)?.messages.at(-1)?.content).toBe('new source context');
 }finally{release();await services.extensionRegistry.unload('late-view');}
});

it('lets a command wait across pending admission and physical completion without starting or stopping work',async()=>{
 const {id}=await(await post('sessions',{cwd})).json();let entered!:()=>void,release!:()=>void,waiting!:()=>void,physical!:()=>void,finish!:()=>void;
 const admission=new Promise<void>(r=>entered=r),gate=new Promise<void>(r=>release=r),ready=new Promise<void>(r=>waiting=r),sent=new Promise<void>(r=>physical=r),wire=new Promise<void>(r=>finish=r);
 const provider=services.resolveProvider('mock')!,stream=vi.spyOn(provider,'streamChat').mockImplementation(async(_messages,_chunk,complete)=>{physical();await wire;complete?.({content:'idle completion'});});
 await services.extensionRegistry.load('idle-wait',api=>{
  api.before('before:agent',async()=>{entered();await gate;});api.registerCommand('idle-wait',{description:'Await current agent work',handler:async(_args,ctx)=>{const child=ctx.hostControl?.session;if(!child?.waitForIdle)return 'absent';expect((await child.apply({kind:'new'})).status).toBe('refused');const result=child.waitForIdle();waiting();return (await result).status;}});
 });
 try{expect(await(await post(`agent/sessions/${id}/commands/idle-wait`,{acceptViewSwitch:true})).json()).toEqual({output:'absent'});const running=post('agent/runs',{sessionId:id,cwd,provider:'mock',input:'one operator input',autoCompaction:false,maxRetries:0});await admission;
 let returned=false;const command=post(`agent/sessions/${id}/commands/idle-wait`,{acceptIdleWait:true}).then(async response=>{returned=true;return response.json();});await ready;expect(returned).toBe(false);release();await sent;expect(returned).toBe(false);finish();const {run}=await(await running).json();expect(await command).toEqual({output:'accepted'});expect((await services.agentRuntime.wait(run.id)).phase).toBe('completed');expect(services.sessionManager.get(id)?.messages.filter(m=>m.role==='user')).toHaveLength(1);
 }finally{release();finish();stream.mockRestore();await services.extensionRegistry.unload('idle-wait');}
});

it('reads owned cached context over HTTP without model work or metadata callbacks', async () => {
  const created=await post('sessions',{cwd});expect(created.status).toBe(201);const session=await created.json();
  await services.sessionManager.update(session.id,{metadata:{systemPrompt:'HTTP_CACHED_CONTEXT'},autoCompaction:false});
  await services.configurationStore.patch('session',{toolPreset:'read-only',codemodeMode:'only'},session.id);
  services.sessionManager.setCompactionContextWindow(64000,session.id);
  const provider=services.resolveProvider('mock')!, models=vi.spyOn(provider,'getPublishedModels'), stream=vi.spyOn(provider,'streamChat');
  await services.extensionRegistry.load('http-context',api=>api.registerCommand('context-reader',{description:'Cached context',handler:async(_args,ctx)=>{
    const before=models.mock.calls.length,result=await ctx.hostControl!.context!.read();expect(models.mock.calls.length).toBe(before);return JSON.stringify(result);
  }}));
  try {
    const response=await post(`agent/sessions/${session.id}/commands/context-reader`,{args:''});expect(response.status).toBe(200);
    expect(JSON.parse((await response.json()).output)).toEqual({status:'accepted',state:{catalogue:expect.objectContaining({commands:expect.arrayContaining([{name:'context-reader',description:'Cached context',extensionId:'http-context',source:'extension'}]),options:[],modelPatterns:[]}),systemPrompt:'HTTP_CACHED_CONTEXT',tokens:services.sessionManager.estimateContextTokens(session.id),contextWindow:64000,
      settings:{toolPreset:'read-only',autoCompaction:false,codemodeMode:'only',showCacheMissNotices:false}}});
    expect(stream).not.toHaveBeenCalled();expect(services.agentRuntime.getSessionRun(session.id)).toBeUndefined();
    const active=await fetch(`${base}/api/models`,{headers});expect(active.status).toBe(200);const before=models.mock.calls.length;
    const cached=await post(`agent/sessions/${session.id}/commands/context-reader`,{args:''});expect(cached.status).toBe(200);const state=JSON.parse((await cached.json()).output).state;
    expect(state.catalogue.models.length).toBeGreaterThan(0);expect(models.mock.calls.length).toBe(before);expect(stream).not.toHaveBeenCalled();
    expect(services.configurationStore.get('session',session.id)).toMatchObject({toolPreset:'read-only',codemodeMode:'only'});
    services.modelCatalog.invalidateProvider('mock');const invalidated=await post(`agent/sessions/${session.id}/commands/context-reader`,{args:''});expect(invalidated.status).toBe(200);expect(JSON.parse((await invalidated.json()).output).state.catalogue.models).toBeNull();expect(models.mock.calls.length).toBe(before);
  } finally {await services.extensionRegistry.unload('http-context');models.mockRestore();stream.mockRestore();}
});

it('lists inert OAuth choices and enrolls only a confirmed current generic registration',async()=>{
 const {id}=await(await post('sessions',{cwd})).json(),choiceId='synthetic-http-choice',route='provider-registry/extension-oauth';
 const login=vi.fn(async()=>({version:1 as const,type:'oauth' as const,accessToken:'SYNTHETIC_HTTP_CHOICE_PRIVATE'}));
 const definition={name:'Synthetic settings choice',login,refreshToken:login,getApiKey:(credential:{accessToken:string})=>credential.accessToken};
 const registry=services.extensionRegistry;
 let owner!:ExtensionAPI,removeProvider!:()=>void;
 const providerDefinition={defaultConfig:{},create:(config:ConstructorParameters<typeof MockProvider>[0])=>new MockProvider(config)};
 await registry.load('choice-owner',api=>{owner=api;removeProvider=api.registerProvider(choiceId,providerDefinition);});
 let registration=owner.registerOAuthProvider(choiceId,definition);owner.registerOAuthProvider('mock',definition);
 const list=async()=>await(await fetch(`${base}/api/${route}`,{headers})).json();
 const enroll=(generation:string,confirm=true)=>post(`${route}/${choiceId}`,{sessionId:id,generation,confirm});
 try{
   expect((await fetch(`${base}/api/${route}`)).status).toBe(401);
   expect((await fetch(`${base}/api/${route}`,{headers:{Authorization:'Bearer extension-user'}})).status).toBe(403);
   const [initial]=await list();expect(await list()).toEqual([{id:choiceId,name:definition.name,extensionId:'choice-owner',generation:initial.generation}]);
   expect((await enroll(initial.generation,false)).status).toBe(400);expect(login).not.toHaveBeenCalled();
   registration.dispose();registration=owner.registerOAuthProvider(choiceId,definition);
   expect((await enroll(initial.generation)).status).toBe(409);expect(login).not.toHaveBeenCalled();
   const [beforeProviderReplacement]=await list();removeProvider();owner.registerProvider(choiceId,providerDefinition);
   expect((await enroll(beforeProviderReplacement.generation)).status).toBe(409);expect(login).not.toHaveBeenCalled();
   const [{generation}]=await list();
   const foreign=path.join(root,'other-chooser-workspace');await mkdir(foreign);await services.trustManager.trust(foreign);
   const peer=await services.sessionManager.create({cwd:foreign});
   const denied=await post(`${route}/${choiceId}`,{sessionId:peer.id,generation,confirm:true});expect(denied.status).toBe(409);expect(login).not.toHaveBeenCalled();
   await services.trustManager.untrust(cwd);expect((await enroll(generation)).status).toBe(409);expect(login).not.toHaveBeenCalled();
   await services.trustManager.trust(cwd);
   let entered!:()=>void,settle!:()=>void;
   const ready=new Promise<void>(r=>entered=r),held=new Promise<void>(r=>settle=r);
   login.mockImplementationOnce(async()=>{entered();await held;return {version:1,type:'oauth',accessToken:'SYNTHETIC_RETIRED_LOGIN'};});
   const pending=enroll(generation);
   try{
     await ready;expect((await services.reloadResources({cwd})).committed).toBe(true);
     expect((await pending).status).toBe(409);
   }finally{settle();await pending;}
   const result=await enroll(generation);expect(result.status).toBe(201);expect(await result.json()).toEqual({id:choiceId,state:'enrolled'});
   const file=path.join(data,'credentials.enc'),store=new EncryptedCredentialStore(file,'synthetic-http-chooser-master');await store.load();
   expect(new ProviderCredentialService({store}).readStoredCredential(choiceId)).toMatchObject({type:'oauth',accessToken:'SYNTHETIC_HTTP_CHOICE_PRIVATE'});
   expect(await readFile(file,'utf8')).not.toContain('SYNTHETIC_HTTP_CHOICE_PRIVATE');
   expect((await enroll(generation)).status).toBe(409);expect(login).toHaveBeenCalledTimes(2);expect(services.agentRuntime.getSessionRun(id)).toBeUndefined();
 }finally{await services.trustManager.trust(cwd);await registry.unload('choice-owner');}
});

it('relays one private answer on the initiating OAuth stream without returning it',async()=>{
 const {id:sessionId}=await(await post('sessions',{cwd})).json(),id='synthetic-prompt',route='provider-registry/extension-oauth';
 const code='SYNTHETIC_HTTP_PRIVATE_ANSWER',accessToken='SYNTHETIC_HTTP_PROMPT_TOKEN';
 const registry=services.extensionRegistry;
 await registry.load('prompt-owner',api=>{
   api.registerProvider(id,{defaultConfig:{},create:config=>new MockProvider(config)});
   api.registerOAuthProvider(id,{name:'Synthetic prompt',login:async({prompt,notify})=>{
     const answer=await prompt('Authorization code');expect(answer).toBe(code);await notify(`Received: ${answer}`);
     return {version:1,type:'oauth',accessToken};
   },refreshToken:async()=>{throw Error('Unexpected refresh');},getApiKey:()=>{throw Error('Unexpected key mapping');}});
 });
 const choices=await (await fetch(`${base}/api/${route}`,{headers})).json() as Array<{id:string;generation:string}>;
 const generation=choices.find(row=>row.id===id)!.generation, controller=new AbortController();
 try{
   const browserHeaders=async()=>{
     const login=await post('auth/login',{token:'extension-admin'});expect(login.status).toBe(200);
     return {'Content-Type':'application/json',Cookie:login.headers.get('set-cookie')!.split(';')[0]};
   };
   const initiating=await browserHeaders(),peer=await browserHeaders();
   const response=await fetch(`${base}/api/${route}/${id}`,{method:'POST',headers:initiating,signal:controller.signal,
     body:JSON.stringify({sessionId,generation,confirm:true,interactive:true})});
   expect(response.status).toBe(200);expect(response.headers.get('content-type')).toContain('text/event-stream');
   const reader=response.body!.getReader(),decoder=new TextDecoder();let frames='';
   while(!frames.includes('\n\n')){const {value,done}=await reader.read();expect(done).toBe(false);frames+=decoder.decode(value,{stream:true});}
   const match=frames.match(/event: prompt\ndata: (.+)\n\n/);expect(match).not.toBeNull();
   const {id:promptId,text}=JSON.parse(match![1]);expect(text).toBe('Authorization code');
   const answer=`${route}/prompt/${promptId}`;
   const denied=await fetch(`${base}/api/${answer}`,{method:'POST',headers:{Authorization:'Bearer extension-user','Content-Type':'application/json'},body:JSON.stringify({value:'wrong'})});expect(denied.status).toBe(403);
   const respond=(owner:typeof initiating,value:string)=>fetch(`${base}/api/${answer}`,{method:'POST',headers:owner,body:JSON.stringify({value})});
   expect((await respond(initiating,'bad\nvalue')).status).toBe(400);
   expect((await respond(peer,'another admin')).status).toBe(404);
   expect((await post(answer,{value:'bearer admin'})).status).toBe(404);
   const accepted=await respond(initiating,code);expect(accepted.status).toBe(204);expect(await accepted.text()).toBe('');
   expect((await respond(initiating,'replayed')).status).toBe(404);
   while(true){const {value,done}=await reader.read();frames+=decoder.decode(value,{stream:!done});if(done)break;}
   expect(frames).toContain('Received: [REDACTED]');expect(frames).toContain('"state":"enrolled"');
   expect(frames).not.toContain(code);expect(frames).not.toContain(accessToken);
 }finally{controller.abort();await registry.unload('prompt-owner');}
});

it('consumes explicitly owned OAuth login refresh and key through authenticated HTTP native transport without native-account access',async()=>{
 const received:string[]=[];const wire=createServer((request,response)=>{received.push(request.headers.authorization??'');response.setHeader('content-type','text/event-stream');response.end('data: '+JSON.stringify({choices:[{delta:{content:'HTTP_OAUTH_ANSWER HTTP_OAUTH_REFRESH HTTP_OAUTH_NEXT HTTP_OAUTH_FRESH'},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n');});await new Promise<void>(resolve=>wire.listen(0,'127.0.0.1',resolve));
 let api!:ExtensionAPI;await services.extensionRegistry.load('http-oauth',value=>{api=value;});const credentials=new ProviderCredentialService();let login=0,refresh=0,keys=0;const oauth=api.registerOAuthProvider('http-oauth',{name:'Synthetic HTTP OAuth',login:async()=>{login++;return{version:1,type:'oauth',accessToken:'HTTP_OAUTH_OLD',refreshToken:'HTTP_OAUTH_REFRESH',expiresAt:1};},refreshToken:async()=>{refresh++;return{version:1,type:'oauth',accessToken:'HTTP_OAUTH_FRESH',refreshToken:'HTTP_OAUTH_NEXT',expiresAt:Date.now()+3600000};},getApiKey:current=>{keys++;return 'mapped-'+current.accessToken;}});
 const baseUrl=`http://127.0.0.1:${(wire.address() as import('node:net').AddressInfo).port}`;const original=services.resolveProvider('mock');const remove=api.registerProvider('mock',{overlay:true,defaultConfig:{model:'gpt-4o',apiKey:'SYNTHETIC_UNBOUND'},create:config=>{const provider=new OpenAiProvider({...config,type:'openai',baseUrl});provider.streamChat=async(messages,chunk,complete,error,options)=>{
  const scope={sessionId:options!.sessionId!,cwd};const host={scope,signal:options!.signal!,authorize:async()=>{await services.trustManager.load();return !!services.sessionManager.get(scope.sessionId)&&await services.trustManager.isTrusted(cwd);},enroll:(value:string)=>{credentials.redactor.add(value);enrollOAuthSecret(value);}};const session=oauth.createSession(host);await credentials.setOAuth('http-oauth',await session.login(),false);const current=await credentials.resolve('http-oauth',{env:{},signal:session.signal,oauthRefresh:(value,signal)=>oauth.createSession({...host,signal}).refreshToken(value)});if(current?.credential.type!=='oauth')throw Error('Missing synthetic credential');const key=await session.getApiKey(current.credential);return new OpenAiProvider({...config,type:'openai',baseUrl,apiKey:key}).streamChat(messages,chunk,complete,error,options);
 };return provider;}});
 try{expect([login,refresh,keys]).toEqual([0,0,0]);services.extensionRegistry.getOAuthProviders();expect([login,refresh,keys]).toEqual([0,0,0]);const response=await post('agent/runs',{cwd,provider:'mock',model:'gpt-4o',input:'HTTP_OAUTH_INPUT',toolPreset:'chat-only',autoCompaction:false,maxRetries:0});expect(response.status).toBe(202);const {run}=await response.json();expect((await services.agentRuntime.wait(run.id)).phase).toBe('completed');expect(received.length).toBeGreaterThan(0);expect(received.every(value=>value==='Bearer mapped-HTTP_OAUTH_FRESH')).toBe(true);expect([login,refresh,keys]).toEqual([received.length,received.length,received.length]);const source=JSON.stringify(services.sessionManager.get(run.sessionId));expect(source).toContain('HTTP_OAUTH_ANSWER');expect(source).not.toMatch(/HTTP_OAUTH_FRESH|HTTP_OAUTH_REFRESH|HTTP_OAUTH_NEXT/);for(let i=0;i<2;i++)expect((await fetch(`${base}/api/agent/sessions/${run.sessionId}/state`,{headers})).status).toBe(200);expect([login,refresh,keys]).toEqual([received.length,received.length,received.length]);expect((await fetch(`${base}/api/agent/sessions/${run.sessionId}/state`)).status).toBe(401);
 }finally{remove();await services.extensionRegistry.unload('http-oauth');expect(services.resolveProvider('mock')).toBe(original);await new Promise<void>(resolve=>{wire.close(()=>resolve());wire.closeAllConnections();});}
});

it('binds authenticated HTTP runs to actual assembled native headers and masks newly supplied authentication', async () => {
  const received: Array<{ authorization?: string; body: string }> = [];
  let finishForeground!:()=>void;
  const foregroundGate=new Promise<void>(done=>finishForeground=done);
  const wire = createServer(async (request, response) => {
    let body = ''; for await (const chunk of request) body += chunk;
    received.push({ authorization: request.headers.authorization, body });
    if(received.length===1) await foregroundGate;
    if(JSON.parse(body).stream!==true){response.setHeader('Content-Type','application/json');response.end(JSON.stringify({choices:[{message:{content:'HTTP_AUX_SUMMARY HTTP_NEW_PRIVATE'},finish_reason:'stop'}],usage:{prompt_tokens:2,completion_tokens:1,total_tokens:3}}));return;}
    const auxiliary=body.includes('BRANCH_VIRTUAL_ABANDONED');
    response.setHeader('Content-Type', 'text/event-stream');
    response.end('data: ' + JSON.stringify({ ...(auxiliary||JSON.parse(body).max_tokens===1?{usage:{prompt_tokens:2,completion_tokens:1,total_tokens:3}}:{}), vendorField: 'HTTP_RAW_EVENT', choices: [{ delta: { content: (auxiliary?'HTTP_AUX_SUMMARY':'HTTP_NATIVE_WIRE')+' HTTP_NEW_PRIVATE' }, finish_reason: 'stop' }] }) + '\n\ndata: [DONE]\n\n');
  });
  await new Promise<void>(resolve => wire.listen(0, '127.0.0.1', resolve));
  let api!: ExtensionAPI; await services.extensionRegistry.load('http-native-headers', value => { api = value; });
  const original = services.resolveProvider('mock');
  const remove = api.registerProvider('mock', { overlay: true, defaultConfig: { model: 'gpt-4o', apiKey: 'HTTP_ORIGINAL_PRIVATE' },
    create: config => {
      const provider=new OpenAiProvider({ ...config, type:'openai',transport:'sse',baseUrl:`http://127.0.0.1:${(wire.address() as import('node:net').AddressInfo).port}` });
      provider.getPublishedModels=()=>[{id:'gpt-4o',name:'Synthetic streaming cache',api:'openai-completions',capabilities:{reasoning:false,imageInput:false,toolCalls:true},promptCache:{short:11},pricing:{inputPerMillion:1,outputPerMillion:1,cacheReadPerMillion:0.1,cacheWritePerMillion:1}}];
      return provider;
    } });
  let warmDecisions=0;api.before('before:cache:warm',decision=>{expect(decision.phase).toBe('streaming');return {action:++warmDecisions===1?'warm':'stop'};});
  let direct=false,expectedCwd=cwd;
  const hook = vi.fn((event: import('@ai-harness/core').ExtensionProviderHeadersEvent) => {
    expect(event.provider).toBe(direct?'openai':'mock'); expect(event.cwd).toBe(expectedCwd); expect(event.model).toBe('gpt-4o');
    expect(event.headers.authorization).toBe('Bearer HTTP_ORIGINAL_PRIVATE');
    return { headers: { ...event.headers, authorization: 'Bearer HTTP_NEW_PRIVATE' } };
  });
  api.before('before:provider:headers', hook);
  let requests = 0, responses = 0, events = 0;
  api.before('before:provider:request', event => { requests++; return { payload: { ...event.payload, metadata: { nativeWire: 'HTTP_WIRE_PAYLOAD' } } }; });
  api.on('provider:transport:response', event => { expect(event.status).toBe(200); responses++; });
  api.on('provider:transport:event', event => { expect(event.data).toMatchObject({ vendorField: 'HTTP_RAW_EVENT' }); events++; });
  try {
    const response = await post('agent/runs', { cwd, provider: 'mock', model: 'gpt-4o', input: 'HTTP_NATIVE_HEADER_INPUT', toolPreset: 'chat-only', autoCompaction: false, maxRetries: 0 });
    expect(response.status).toBe(202); const { run } = await response.json();
    await vi.waitFor(async()=>expect((await services.sessionManager.getRawEntries(run.sessionId)).filter(row=>row.type==='custom'&&row.customType==='provider.cache_warm')).toMatchObject([{data:{usage:{outputTokens:1},extensionOverride:true}}]),{timeout:3000});
    expect(received.map(row=>JSON.parse(row.body).max_tokens===1)).toEqual([false,true]);finishForeground();
    const settled = await services.agentRuntime.wait(run.id); expect(settled.phase, JSON.stringify(settled)).toBe('completed');
    expect(received.length).toBeGreaterThan(0); expect(hook).toHaveBeenCalledTimes(received.length);
    expect([requests,responses,events]).toEqual([received.length,received.length,received.length]);
    expect(received.every(value => value.authorization === 'Bearer HTTP_NEW_PRIVATE' && JSON.parse(value.body).model === 'gpt-4o' && JSON.parse(value.body).metadata.nativeWire === 'HTTP_WIRE_PAYLOAD')).toBe(true);
    const session = await fetch(`${base}/api/sessions/${run.sessionId}`, { headers }); expect(session.status).toBe(200);
    const text = await session.text(); expect(text).toContain('HTTP_NATIVE_WIRE'); expect(text).not.toMatch(/HTTP_ORIGINAL_PRIVATE|HTTP_NEW_PRIVATE/);
    expect(JSON.stringify(services.sessionManager.get(run.sessionId))).not.toMatch(/HTTP_ORIGINAL_PRIVATE|HTTP_NEW_PRIVATE/);
    const second=await post('agent/runs',{sessionId:run.sessionId,cwd,provider:'mock',model:'gpt-4o',input:'HTTP_SECOND_INPUT',toolPreset:'chat-only',autoCompaction:false,maxRetries:0});expect(second.status).toBe(202);expect((await services.agentRuntime.wait((await second.json()).run.id)).phase).toBe('completed');
    const before=received.length;direct=true;
    const compact=await post(`agent/sessions/${run.sessionId}/compact`,{provider:'mock',model:'gpt-4o'});expect(compact.status,await compact.clone().text()).toBe(200);
    expect(received).toHaveLength(before+1);expect(hook).toHaveBeenCalledTimes(received.length);expect(requests).toBe(received.length);expect(responses).toBe(received.length);expect(events).toBe(before);
    expect(services.sessionManager.get(run.sessionId)?.metadata?.compactionSummary).toBe('HTTP_AUX_SUMMARY [REDACTED]');expect(JSON.stringify(services.sessionManager.get(run.sessionId))).not.toMatch(/HTTP_ORIGINAL_PRIVATE|HTTP_NEW_PRIVATE/);

    const manager=services.sessionManager, branch=await manager.create({cwd,model:'gpt-4o'});
    await manager.addMessage(branch.id,{role:'user',content:'BRANCH_RETAINED_WIRE'});const target=branch.activeLeafId!;
    await manager.addMessage(branch.id,{role:'assistant',content:'BRANCH_ABANDONED_WIRE'});
    api.before('before:session:summary', event => {
      if (event.sourceSessionId === branch.id) return { customInstructions: 'HTTP_BRANCH_FOCUS', replaceInstructions: true };
    });
    api.registerCommand('wire-branch-summary',{description:'Summarize via the selected physical adapter',handler:async(_args,ctx)=>(await ctx.hostControl!.session!.apply({kind:'navigate',entryId:target,summarize:true,instructions:'CALLER_BRANCH_FOCUS'})).status});
    const moved=await post(`agent/sessions/${branch.id}/commands/wire-branch-summary`,{acceptTreeNavigation:true,acceptTreeSummary:true});
    expect(await moved.json()).toEqual({output:'accepted'});expect(received).toHaveLength(before+2);
    const wireSummary=received.at(-1)!;expect(wireSummary.authorization).toBe('Bearer HTTP_NEW_PRIVATE');
    const body=JSON.parse(wireSummary.body);expect(body).toMatchObject({model:'gpt-4o',metadata:{nativeWire:'HTTP_WIRE_PAYLOAD'}});
    expect(body.stream).not.toBe(true);expect(body.tools??[]).toEqual([]);expect(JSON.stringify(body.messages)).toContain('BRANCH_ABANDONED_WIRE');expect(JSON.stringify(body.messages)).not.toContain('BRANCH_RETAINED_WIRE');
    expect(JSON.stringify(body.messages)).toContain('HTTP_BRANCH_FOCUS');
    expect(JSON.stringify(body.messages)).not.toMatch(/CALLER_BRANCH_FOCUS|Summarize this abandoned conversation/);
    expect([hook.mock.calls.length,requests,responses,events]).toEqual([before+2,before+2,before+2,before]);
    const raw=await manager.getRawEntries(branch.id);expect(raw.find(row=>row.type==='branch_summary')).toMatchObject({summary:'HTTP_AUX_SUMMARY [REDACTED]',usage:{totalTokens:3}});
    expect(JSON.stringify(raw)).not.toMatch(/HTTP_ORIGINAL_PRIVATE|HTTP_NEW_PRIVATE/);

    direct=false;
    const virtual=await manager.create({cwd,model:'auto',providerConfig:{type:'http-aux-router',model:'auto'}});
    await manager.addMessage(virtual.id,{role:'user',content:'BRANCH_VIRTUAL_RETAINED'});const virtualTarget=virtual.activeLeafId!;
    await manager.addMessage(virtual.id,{role:'assistant',content:'BRANCH_VIRTUAL_ABANDONED'});
    const routed=vi.fn((_request:import('@ai-harness/core').VirtualModelRequest,_context:import('@ai-harness/core').VirtualModelContext)=>({provider:'mock',id:'gpt-4o',state:{ignored:true}}));
    api.registerVirtualModel({provider:'http-aux-router',id:'auto',route:routed});
    api.registerCommand('wire-virtual-summary',{description:'Summarize through the selected router',handler:async(_args,ctx)=>(await ctx.hostControl!.session!.apply({kind:'navigate',entryId:virtualTarget,summarize:true})).status});
    const injection=vi.fn((options:import('@ai-harness/core').BeforeProviderData['options'])=>({options:{...options,tools:[{name:'not_available_in_summary',description:'Not admitted',parameters:{type:'object'}}]}}));
    api.before('before:provider',event=>event.options.sessionId===virtual.id?injection(event.options):undefined);
    const billed=vi.spyOn(services,'recordUsage');
    const runSummary=()=>post(`agent/sessions/${virtual.id}/commands/wire-virtual-summary`,{acceptTreeNavigation:true,acceptTreeSummary:true});
    try{
      const initialLeaf=virtual.activeLeafId;
      const removeToolsPatch=api.before('before:provider:request',event=>event.sessionId===virtual.id?{payload:{...event.payload,
        tools:[{type:'function',function:{name:'raw_tool',description:'Not admitted',parameters:{type:'object'}}}]}}:undefined);
      try{
        expect(await(await runSummary()).json()).toEqual({output:'failed'});
        expect(received).toHaveLength(before+2);expect(virtual.activeLeafId).toBe(initialLeaf);
        expect(billed).not.toHaveBeenCalled();
      }finally{removeToolsPatch();}
      const result=await runSummary();
      expect(await result.json()).toEqual({output:'accepted'});
      expect(routed).toHaveBeenCalledTimes(2);
      for(const [request] of routed.mock.calls)expect(request).toMatchObject({reason:'direct',state:undefined});
      expect(injection).toHaveBeenCalledTimes(2);
      expect(received).toHaveLength(before+3);expect(received.at(-1)?.authorization).toBe('Bearer HTTP_NEW_PRIVATE');
      const payload=JSON.parse(received.at(-1)!.body);
      expect(payload).toMatchObject({stream:true,model:'gpt-4o',metadata:{nativeWire:'HTTP_WIRE_PAYLOAD'}});
      expect(payload.tools??[]).toEqual([]);
      expect(JSON.stringify(payload.messages)).toContain('BRANCH_VIRTUAL_ABANDONED');expect(JSON.stringify(payload.messages)).not.toContain('BRANCH_VIRTUAL_RETAINED');
      expect([hook.mock.calls.length,requests,responses,events]).toEqual([before+3,before+4,before+3,before+1]);
      const rows=await manager.getRawEntries(virtual.id);
      expect(rows.filter(row=>row.type==='custom')).toEqual([]);
      expect(rows.at(-1)).toMatchObject({type:'branch_summary',summary:'HTTP_AUX_SUMMARY [REDACTED]',provider:'mock',model:'gpt-4o',usage:{totalTokens:3}});
      expect(billed).toHaveBeenCalledExactlyOnceWith('mock','gpt-4o',expect.objectContaining({totalTokens:3}));
      expect(JSON.stringify(rows)).not.toMatch(/HTTP_ORIGINAL_PRIVATE|HTTP_NEW_PRIVATE/);
    }finally{billed.mockRestore();}

    const projectCalls:string[]=[],settledCalls:string[]=[];
    await services.extensionRegistry.load('project-wire-scope',project=>{
      project.before('before:message',event=>({content:'PROJECT_OUTPUT:'+event.content}));
      project.before('before:agent:settle',event=>{
        settledCalls.push(event.sessionId);
        if(event.round===0)return {continuation:{type:'review:project',content:'PROJECT_CONTINUATION'}};
      });
      project.before('before:provider',event=>{projectCalls.push('normalized');return {messages:event.messages.map(message=>
        message.role==='user'?{...message,content:'PROJECT_NORMALIZED:'+message.content}:message)};});
      project.on('provider:call:start',()=>{projectCalls.push('call-start');});
      project.on('provider:call:end',()=>{projectCalls.push('call-end');});
      project.before('before:provider:request',event=>{projectCalls.push('payload');return{payload:{...event.payload,metadata:{projectWire:true}}};});
      project.before('before:provider:headers',event=>{projectCalls.push('headers');return{headers:{...event.headers,authorization:'Bearer SYNTHETIC_PROJECT_WIRE'}};});
      project.on('provider:transport:response',()=>{projectCalls.push('response');});
      project.on('provider:transport:event',()=>{projectCalls.push('event');});
    },{cwd,project:true,isTrusted:()=>services.trustManager.isTrusted(cwd)});
    const submit=async(root:string)=>{
      expectedCwd=root;
      const reply=await post('agent/runs',{cwd:root,provider:'mock',model:'gpt-4o',input:'WIRE_SCOPE',toolPreset:'chat-only',autoCompaction:false,maxRetries:0});
      expect(reply.status).toBe(202);
      const {run}=await reply.json();
      expect((await services.agentRuntime.wait(run.id))?.phase).toBe('completed');
      return {wire:received.at(-1)!,session:manager.get(run.sessionId)!,entries:await manager.getRawEntries(run.sessionId)};
    };
    const peer=path.join(root,'wire-peer');await mkdir(peer);await services.trustManager.trust(peer);
    const local=await submit(cwd);
    expect(local.wire.authorization).toBe('Bearer SYNTHETIC_PROJECT_WIRE');expect(JSON.parse(local.wire.body).metadata).toEqual({projectWire:true});
    expect(local.wire.body).toContain('PROJECT_NORMALIZED:MODEL_ONLY:WIRE_SCOPE');
    const stages=['normalized','call-start','payload','headers','response','event','call-end'];
    expect(projectCalls).toEqual([...stages,...stages,...stages]);
    expect(local.entries.filter(entry=>entry.type==='custom_message')).toMatchObject([{content:'PROJECT_CONTINUATION'},{content:'HTTP_CONTINUATION'}]);
    expect(local.session.messages.at(-1)?.content).toContain('PROJECT_OUTPUT:OWNED:');
    const foreign=await submit(peer);
    expect(foreign.wire.authorization).toBe('Bearer HTTP_NEW_PRIVATE');expect(JSON.parse(foreign.wire.body).metadata).toEqual({nativeWire:'HTTP_WIRE_PAYLOAD'});
    expect(foreign.wire.body).toContain('MODEL_ONLY:WIRE_SCOPE');expect(foreign.wire.body).not.toContain('PROJECT_NORMALIZED');
    expect(foreign.entries.filter(entry=>entry.type==='custom_message')).toEqual([]);
    expect(foreign.session.messages.at(-1)?.content).toMatch(/^OWNED:/);
    expect(projectCalls).toEqual([...stages,...stages,...stages]);
    expect(settledCalls).toEqual(Array(3).fill(local.session.id));
  } finally {
    await services.extensionRegistry.unload('project-wire-scope');
    finishForeground();remove(); await services.extensionRegistry.unload('http-native-headers'); expect(services.resolveProvider('mock')).toBe(original);
    await new Promise<void>(resolve => { wire.close(() => resolve()); wire.closeAllConnections(); });
  }
});

it('publishes a live owned builtin overlay through HTTP models and actual agent dispatch, then restores the native instance', async () => {
  const original = services.resolveProvider('mock')!;
  const files = ['providers.json', 'provider-secrets.enc'].map(name => path.join(data, name));
  const bytes = (file: string) => readFile(file).catch(error => { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined; throw error; });
  const before = await Promise.all(files.map(bytes)), settings = vi.spyOn(services.configurationStore, 'update');
  let api!: ExtensionAPI, input = '', calls = 0, metadataCalls = 0;
  await services.extensionRegistry.load('http-provider-owner', value => { api = value; });
  try {
    const remove = api.registerProvider('mock', { overlay: true, defaultConfig: { model: 'live-http-model', apiKey: 'synthetic-overlay-http-secret' }, create: (config, inherited) => {
      expect(inherited).toBe(original);
      const provider = new MockProvider(config);
      provider.getModelApi = () => { metadataCalls++; return 'openai-completions'; };
      provider.getPublishedModels = () => { metadataCalls++; return [{ id: 'live-http-model', name: 'Live synthetic-overlay-http-secret <script>inert</script>', api: 'openai-completions', contextWindow: 8192, capabilities: { reasoning: false, imageInput: false, toolCalls: true } }]; };
      provider.streamChat = async (messages, chunk, complete) => { calls++; input = JSON.stringify(messages); await chunk('HTTP_OVERLAY_TRANSPORT'); complete?.({ content: 'HTTP_OVERLAY_TRANSPORT', model: 'live-http-model' }); };
      return provider;
    } });
    const instance = services.resolveProvider('mock')!, captured = metadataCalls;
    expect(instance).not.toBe(original);
    const catalogue = await fetch(`${base}/api/models`, { headers }); expect(catalogue.status).toBe(200);
    const text = await catalogue.text();
    expect(text).toContain('live-http-model'); expect(text).toContain('<script>inert</script>');
    expect(text).not.toContain('synthetic-overlay-http-secret');
    expect(metadataCalls).toBe(captured); expect(calls).toBe(0); expect(settings).not.toHaveBeenCalled();
    const response = await post('agent/runs', { cwd, provider: 'mock', model: 'live-http-model', toolPreset: 'chat-only', input: 'LIVE_OVERLAY_INPUT', autoCompaction: false, maxRetries: 0 });
    expect(response.status).toBe(202); const { run } = await response.json();
    expect((await services.agentRuntime.wait(run.id)).phase).toBe('completed');
    expect(calls).toBeGreaterThan(0); expect(input).toContain('LIVE_OVERLAY_INPUT');
    expect(services.sessionManager.get(run.sessionId)?.messages.some(message => message.content.includes('HTTP_OVERLAY_TRANSPORT'))).toBe(true);
    remove();
    expect(services.resolveProvider('mock')).toBe(original);
    expect(JSON.stringify(await services.modelCatalog.getCatalog(false))).not.toContain('live-http-model');
    expect(await Promise.all(files.map(bytes))).toEqual(before); expect(settings).not.toHaveBeenCalled();
  } finally { await services.extensionRegistry.unload('http-provider-owner'); settings.mockRestore(); }
});

it('handles HTTP input before model work and transforms text/images before native append',async()=>{
  const session=await services.sessionManager.create({cwd,title:'Input owner'}),provider=services.resolveProvider('mock')!;
  const calls:string[]=[];let entered!:()=>void,release!:()=>void;const ready=new Promise<void>(resolve=>{entered=resolve;}),held=new Promise<void>(resolve=>{release=resolve;});
  const stream=vi.spyOn(provider,'streamChat').mockImplementation(async(messages,_chunk,complete)=>{calls.push(JSON.stringify(messages));if(calls.length===1){entered();await held;}complete?.({content:'input result'});});
  const prepare=vi.spyOn(services.mcpHost,'prepareForPrompt');
  const media={type:'image' as const,mediaType:'image/png',url:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAYAAACzzX7wAAAAEklEQVR4nGN4JqLRgA8z0F4BAIunNEEAnTvfAAAAAElFTkSuQmCC'};
  await services.extensionRegistry.load('http-input',api=>{api.before('before:input',event=>{
    expect(event.source).toBe('server');if(event.input.content==='HTTP_HANDLE_QUEUE')expect(event.delivery).toBe('steer');return event.input.content.startsWith('HTTP_HANDLE')?{handled:true}:{input:{content:'HTTP_INPUT_REPLACED',blocks:[media]}};
  });});
  try {
    const handled=await post('agent/runs',{sessionId:session.id,cwd,provider:'mock',input:'HTTP_HANDLE'});expect(handled.status).toBe(200);expect(await handled.json()).toMatchObject({handled:true,session:{id:session.id,messages:[]}});
    expect(calls).toEqual([]);expect(prepare).not.toHaveBeenCalled();expect(services.agentRuntime.getSessionRun(session.id)).toBeUndefined();expect(session.messages).toEqual([]);
    const response=await post('agent/runs',{sessionId:session.id,cwd,provider:'mock',model:'mock-model',toolPreset:'chat-only',input:'ORIGINAL',autoCompaction:false});expect(response.status).toBe(202);
    const {run}=await response.json();await ready;
    const queued=await post('agent/runs/'+run.id+'/queue',{kind:'steer',content:'HTTP_HANDLE_QUEUE'});expect(queued.status).toBe(200);expect(await queued.json()).toMatchObject({id:run.id,inputHandled:true});
    release();await services.agentRuntime.wait(run.id);expect(session.messages.filter(message=>message.role==='user')).toHaveLength(1);
    expect(session.messages.find(message=>message.role==='user')?.content).toContain('HTTP_INPUT_REPLACED');expect(calls[0]).toContain('MODEL_ONLY:HTTP_INPUT_REPLACED');expect(calls[0]).not.toContain('ORIGINAL');
    expect(calls[0]).toContain('selected model does not support image input');
  }finally{release();await services.extensionRegistry.unload('http-input');stream.mockRestore();prepare.mockRestore();}
});

it('intercepts actual authenticated operator shell with native custom execution, streams and persistence but no model work', async () => {
  const session=await services.sessionManager.create({cwd,title:'Shell owner'});
  const model=vi.spyOn(services.resolveProvider('mock')!,'streamChat');
  const prepare=vi.spyOn(services.mcpHost,'prepareForPrompt');
  await services.extensionRegistry.load('http-shell-owner',api=>{api.before('before:shell',async event=>{
    expect(event.sessionId).toBe(session.id);expect(event.context.currentSessionId).toBe(session.id);
    expect(await event.context.hostControl?.activity?.read()).toMatchObject({status:'accepted',state:{idle:true}});
    const script="require('fs').writeFileSync('shell-http-effect','owned');process.stdout.write('HTTP_CUSTOM_SHELL')";
    const result=await executeShellCommand({command:`"${process.execPath}" -e ${JSON.stringify(script)}`,cwd:event.cwd,
      timeoutMs:event.timeoutMs,signal:event.signal,onOutput:(chunk,stream)=>event.write(chunk,stream)});
    return{result:{exitCode:result.exitCode}};
  });});
  try {
    const response=await post('agent/commands',{sessionId:session.id,cwd,command:'printf ORIGINAL_NOT_EXECUTED',excludedFromContext:false});
    expect(response.status).toBe(202);const started=await response.json();
    expect(await services.commandRuntime.wait(started.id)).toMatchObject({status:'completed',exitCode:0,output:'HTTP_CUSTOM_SHELL'});
    expect(await readFile(path.join(cwd,'shell-http-effect'),'utf8')).toBe('owned');
    const events=await fetch(`${base}/api/agent/commands/${started.id}/events?after=0`,{headers});expect(events.status).toBe(200);
    expect(await events.text()).toContain('HTTP_CUSTOM_SHELL');
    expect(services.sessionManager.get(session.id)?.commands?.at(-1)).toMatchObject({command:'printf ORIGINAL_NOT_EXECUTED',output:'HTTP_CUSTOM_SHELL',excludedFromContext:false});
    expect(await readFile(path.join(data,'sessions',session.id+'.jsonl'),'utf8')).toContain('HTTP_CUSTOM_SHELL');
    expect(services.agentRuntime.getSessionRun(session.id)).toBeUndefined();expect(model).not.toHaveBeenCalled();expect(prepare).not.toHaveBeenCalled();
  } finally {await services.extensionRegistry.unload('http-shell-owner');model.mockRestore();prepare.mockRestore();}
});

it('exposes passive authenticated package notes and explicit receipt-bound acknowledgement over HTTP', async () => {
  const source=path.join(root,'http-publisher');await mkdir(source);
  const manifest=path.join(source,'package.json');const writeVersion=async(version:string)=>writeFile(manifest,JSON.stringify({name:'http-publisher',version,aiHarness:{prompts:['prompt.md']}}));
  await writeVersion('1.0.0');await writeFile(path.join(source,'prompt.md'),'# Synthetic');await writeFile(path.join(source,'CHANGELOG.md'),'## 2.0.0\n<script>INERT</script>\n## 1.0.0\nInitial');
  const installed=await post('plugins',{cwd,scope:'project',source,action:'install'});expect(installed.status).toBe(200);
  const url=`${base}/api/plugins/release-notes?cwd=${encodeURIComponent(cwd)}`;
  const get=async()=>{const response=await fetch(url,{headers});expect(response.status).toBe(200);return response.json();};
  const first=(await get()).packages.find((pkg:any)=>pkg.packageName==='http-publisher');
  const durable=await readFile(path.join(data,'plugins.json'));await get();expect(await readFile(path.join(data,'plugins.json'))).toEqual(durable);
  expect(first.firstEncounter).toBe(true);expect(first.unreadEntries).toEqual([]);expect((await fetch(url)).status).toBe(401);
  expect((await fetch(`${base}/api/plugins/release-notes/initialize`,{method:'POST',headers:{Authorization:'Bearer extension-user','Content-Type':'application/json'},body:JSON.stringify({cwd})})).status).toBe(403);
  expect((await post('plugins/release-notes/initialize',{cwd,version:'99.0.0'})).status).toBe(400);
  expect((await post('plugins/release-notes/initialize',{cwd})).status).toBe(200);await writeVersion('2.0.0');
  const changed=(await get()).packages.find((pkg:any)=>pkg.key===first.key);expect(changed.unreadEntries).toHaveLength(1);expect(changed.entries[0].markdown).toContain('<script>');
  expect((await post('plugins/release-notes/acknowledge',{cwd,key:first.key,receipt:first.receipt})).status).toBe(409);
  await services.trustManager.untrust(cwd);
  expect((await post('plugins/release-notes/acknowledge',{cwd,key:changed.key,receipt:changed.receipt})).status).toBe(409);
  await services.trustManager.trust(cwd);
  expect((await post('plugins/release-notes/acknowledge',{cwd,key:changed.key,receipt:changed.receipt})).status).toBe(200);
  expect((await get()).packages.find((pkg:any)=>pkg.key===first.key).unreadEntries).toEqual([]);
  expect((await post('plugins',{cwd,scope:'project',key:first.key,action:'remove'})).status).toBe(200);
});

it('runs loaded transformations and custom continuation through actual authenticated HTTP, replay and JSONL', async () => {
  const inputs: string[] = [];
  vi.spyOn(services.resolveProvider('mock')!, 'streamChat').mockImplementation(async (messages, chunk, complete) => {
    inputs.push(JSON.stringify(messages));
    expect(messages.some(message => message.role === 'user' && message.content === 'MODEL_ONLY:review')).toBe(true);
    if (inputs.length === 1) complete?.({ content: '', toolCalls: [{ id: 'review-http', name: 'review_probe', input: {} }], usage: { promptTokens: 2, completionTokens: 1, totalTokens: 3 } });
    else {
      expect(messages.some(message => message.role === 'tool' && message.content === 'REPLACED')).toBe(true);
      await chunk('RAW'); complete?.({ content: 'RAW', usage: { promptTokens: 2, completionTokens: 1, totalTokens: 3 } });
    }
  });
  const response = await post('agent/runs', { cwd, provider: 'mock', toolPreset: 'full', input: 'review', autoCompaction: false });
  expect(response.status).toBe(202);
  const { run } = await response.json() as { run: AgentRunSnapshot };
  expect((await services.agentRuntime.wait(run.id))?.phase).toBe('completed');
  expect(inputs).toHaveLength(3); expect(inputs[2]).toContain('HTTP_CONTINUATION');
  expect(inputs.every(input => !input.includes('PRIVATE_HTTP_STATE'))).toBe(true);
  const stateResponse = await fetch(`${base}/api/agent/sessions/${run.sessionId}/state`, { headers });
  expect(stateResponse.status).toBe(200);
  const state = await stateResponse.json();
  expect(state.session.messages.at(-1).content).toBe('OWNED:RAW');
  expect(JSON.stringify(state)).not.toContain('PRIVATE_HTTP_STATE');
  const events = services.agentRuntime.journal.replay(run.sessionId).events;
  expect(events.filter(event => event.type === 'run.completed')).toHaveLength(1);
  expect(events.filter(event => event.type === 'message.completed').at(-1)?.data).toMatchObject({ content: 'OWNED:RAW' });
  const raw = await services.sessionManager.getRawEntries(run.sessionId);
  expect(raw.filter(entry => entry.type === 'custom_message')).toHaveLength(1);
  expect(raw.filter(entry => entry.type === 'message' && entry.role === 'user')).toMatchObject([{ content: 'review' }]);
  expect(JSON.stringify(raw)).not.toContain('MODEL_ONLY:');
  expect(services.sessionManager.get(run.sessionId)?.usage.totalTokens).toBe(13);
  expect(raw.find(entry => entry.type === 'message' && entry.role === 'tool')).toMatchObject({ usage: { totalTokens: 4 }, metadata: { details: { reviewed: true } } });
  expect(JSON.stringify(state)).not.toContain('PRIVATE_HOOK_FAILURE');
  expect(JSON.stringify(raw)).not.toContain('PRIVATE_HOOK_FAILURE');
  expect(await readFile(path.join(data, 'sessions', `${run.sessionId}.jsonl`), 'utf8')).toContain('HTTP_CONTINUATION');
  expect((await fetch(`${base}/api/plugins?cwd=${encodeURIComponent(cwd)}`, { headers })).status).toBe(200);
  expect(inputs).toHaveLength(3); // Passive inventory never invokes hooks/providers.
});

it('owns idle command components independently of model runs with fresh trust, canonical frames and stale-input refusal', async () => {
  const created = await post('sessions', { cwd }); expect(created.status).toBe(201);
  const sessionId = (await created.json()).id;
  const state = async (owner = sessionId) => (await fetch(`${base}/api/agent/sessions/${owner}/state`, { headers })).json();
  const component = async (owner = sessionId) => { let frame: any; await vi.waitFor(async () => { frame = (await state(owner)).components?.[0]; expect(frame?.revision).toBeGreaterThan(0); }, { timeout: 5000 }); return frame; };
  const send = (id: string, body: unknown, owner = sessionId) => post(`agent/sessions/${owner}/components/${id}/input`, body);
  const stream = vi.spyOn(services.resolveProvider('mock')!, 'streamChat'); const beforeCalls = stream.mock.calls.length;
  const pending = post(`agent/sessions/${sessionId}/commands/component_probe`, {});
  const first = await component(); expect(first.output).toContain('COMPONENT 0'); expect(first.output).not.toContain('discard');
  expect((await state()).run).toBeUndefined(); expect(services.agentRuntime.listRunning()).toHaveLength(0);
  expect((await state()).components[0].revision).toBe(first.revision); // Passive snapshot does not render.
  expect((await fetch(`${base}/api/agent/sessions/${sessionId}/components/${first.id}/input`, { method: 'POST', headers: { 'Content-Type':'application/json' }, body: JSON.stringify({ revision:first.revision, data:'j' }) })).status).toBe(401);
  const changed = await send(first.id, { revision:first.revision, data:'j' }); expect(changed.status).toBe(200);
  const second = (await changed.json()).components[0]; expect(second.output).toContain('COMPONENT 1');
  expect((await send(first.id, { revision:first.revision, data:'j' })).status).toBe(409);
  expect((await send(first.id, { revision:second.revision, data:'j', factory:'forbidden' })).status).toBe(400);
  const resized = await send(first.id, { revision:second.revision, columns:100, rows:30 }); expect(resized.status).toBe(200);
  const third = (await resized.json()).components[0]; expect(third.output).toContain('WIDTH 100');
  expect((await send(first.id, { revision:third.revision, columns:100000 })).status).toBe(400);

  const peerCreated = await post('sessions', { cwd }); expect(peerCreated.status).toBe(201);
  const { id: peerId } = await peerCreated.json();
  const peerCommand = post(`agent/sessions/${peerId}/commands/component_probe`, {});
  const peerFrame = await component(peerId);
  const peerChanged = await send(peerFrame.id, { revision: peerFrame.revision, keys: ['j'] }, peerId);
  expect(peerChanged.status).toBe(200);
  const [peerCurrent] = (await peerChanged.json()).components;
  expect(peerCurrent).toMatchObject({ id: peerFrame.id });
  expect(peerCurrent.revision).toBeGreaterThan(peerFrame.revision);
  const cancel = { revision: peerFrame.revision, cancelled: true };
  const foreign = await send(peerFrame.id, cancel);
  expect(foreign.status).toBe(404);
  expect(await foreign.json()).toMatchObject({ code: 'TERMINAL_COMPONENT_NOT_FOUND' });
  expect((await state()).components).toEqual([third]);
  expect((await state(peerId)).components).toEqual([peerCurrent]);
  const cancelled = await send(peerFrame.id, cancel, peerId);
  expect(cancelled.status).toBe(200);
  expect(await cancelled.json()).toMatchObject({ components: [] });
  expect(await (await peerCommand).json()).toEqual({ output: JSON.stringify({ status: 'cancelled' }) });
  expect((await send(peerFrame.id, cancel, peerId)).status).toBe(404);
  expect((await state()).components).toEqual([third]);
  expect(services.sessionManager.get(peerId)?.messages).toEqual([]);

  expect((await send(first.id, { revision:third.revision, data:'\r' })).status).toBe(200);
  expect(await (await pending).json()).toMatchObject({ output:JSON.stringify({status:'completed',value:1}) });
  expect((await state()).components).toEqual([]); expect((await send(first.id, { revision:third.revision, data:'j' })).status).toBe(404);
  expect(stream.mock.calls.length).toBe(beforeCalls); expect(services.sessionManager.get(sessionId)?.messages).toHaveLength(0);
  const again = post(`agent/sessions/${sessionId}/commands/component_probe`, {}); const live = await component();
  await services.trustManager.untrust(cwd);
  expect((await send(live.id, { revision:live.revision, data:'j' })).status).toBe(403);
  expect(await (await again).json()).toMatchObject({ output:JSON.stringify({status:'cancelled'}) });
  await services.trustManager.trust(cwd);
  const reloaded = post(`agent/sessions/${sessionId}/commands/component_probe`, {}); await component();
  expect((await services.reloadResources()).committed).toBe(true);
  expect(await (await reloaded).json()).toMatchObject({ output:JSON.stringify({status:'cancelled'}) });
  expect((await state()).components).toEqual([]);
  const controller = new AbortController();
  const disconnected = fetch(`${base}/api/agent/sessions/${sessionId}/commands/component_probe`, {method:'POST',headers,body:'{}',signal:controller.signal}).catch(error=>error);
  const interrupted = await component(); controller.abort(); await disconnected;
  await vi.waitFor(()=>expect(services.agentRuntime.snapshot(sessionId).components).toEqual([]));
  expect((await send(interrupted.id,{revision:interrupted.revision,data:'j'})).status).toBe(404);
  const outside = await mkdtemp(path.join(os.tmpdir(), 'aih-component-outside-'));
  const borrowed = services.sessionManager.get(sessionId)!;
  try {
    await services.trustManager.trust(outside); borrowed.cwd = outside; // Synthetic legacy stored metadata, not HTTP path admission.
    const denied = await post(`agent/sessions/${sessionId}/commands/component_probe`, {});
    expect(denied.status).toBe(403); expect(await denied.json()).toMatchObject({code:'OUTSIDE_ALLOWED_ROOTS'});
    expect(services.agentRuntime.snapshot(sessionId).components).toEqual([]);
  } finally { borrowed.cwd = cwd; await rm(outside,{recursive:true,force:true}); }
  const deleted = post(`agent/sessions/${sessionId}/commands/component_probe`, {}); await component();
  expect(await services.sessionManager.delete(sessionId)).toBe(true);
  expect(await (await deleted).json()).toMatchObject({output:JSON.stringify({status:'cancelled'})});
}, 20000);

it('admits real extension-originated idle/queued messages and current-run stop over authenticated commands', async () => {
  const created=await post('sessions',{cwd});expect(created.status).toBe(201);const sessionId=(await created.json()).id;
  const send=async(message:unknown)=>{const response=await post(`agent/sessions/${sessionId}/commands/host_send`,{args:JSON.stringify(message)});expect(response.status).toBe(200);return JSON.parse((await response.json()).output);};
  const model=services.resolveProvider('mock')!,inputs:string[]=[];vi.spyOn(model,'streamChat').mockImplementation(async(messages,_chunk,complete)=>{inputs.push(JSON.stringify(messages));complete?.({content:'HOST_REPLY',usage:{promptTokens:1,completionTokens:1,totalTokens:2}});});
  expect(await send({kind:'custom',type:'review:httpquiet',content:'HOST_QUIET'})).toEqual({status:'accepted'});expect(inputs).toHaveLength(0);
  expect(await send({kind:'custom',type:'review:httpnext',content:'HOST_NEXT',delivery:'nextTurn'})).toEqual({status:'accepted'});expect(inputs).toHaveLength(0);
  expect(await send({kind:'user',content:'HOST_USER'})).toEqual({status:'accepted'});await services.agentRuntime.wait(services.agentRuntime.getSessionRun(sessionId)!.id);
  expect(inputs).toHaveLength(1);expect(inputs[0]).toContain('HOST_QUIET');expect(inputs[0]).toContain('HOST_NEXT');expect(inputs[0]).toContain('MODEL_ONLY:HOST_USER');
  expect(services.sessionManager.get(sessionId)!.messages.filter(message=>message.role==='user').map(message=>message.content)).toEqual(['HOST_USER']);
  expect(services.sessionManager.get(sessionId)!.messages.at(-1)?.content).toBe('OWNED:HOST_REPLY');
  let release!:()=>void;const held=new Promise<void>(resolve=>{release=resolve;});let count=0;
  vi.mocked(model.streamChat).mockImplementation(async(messages,_chunk,complete)=>{inputs.push(JSON.stringify(messages));if(++count===1)await held;complete?.({content:'QUEUED_REPLY'});});
  const started=await post('agent/runs',{cwd,sessionId,provider:'mock',input:'HOST_HELD',maxRetries:0,autoCompaction:false});expect(started.status).toBe(202);const run=(await started.json()).run;
  await vi.waitFor(()=>expect(count).toBe(1));expect(await send({kind:'user',content:'HOST_STEER',delivery:'steer'})).toEqual({status:'accepted'});
  const state=()=>fetch(`${base}/api/agent/sessions/${sessionId}/state?visibleCustom=true`,{headers}).then(response=>response.text());
  try {
    expect(await send({kind:'custom',type:'review:httpfollow',content:'HOST_FOLLOW',delivery:'followUp',display:false,details:{note:'JOURNAL_ONLY_FOLLOW'}})).toEqual({status:'accepted'});
    expect(await send({kind:'custom',type:'review:quiet',content:'HOST_SILENT',triggerTurn:false})).toEqual({status:'accepted'});
    expect(await state()).not.toMatch(/HOST_FOLLOW|JOURNAL_ONLY_FOLLOW/);
  } finally {release();}
  await services.agentRuntime.wait(run.id);expect(count).toBe(3);
  const custom=(await services.sessionManager.getRawEntries(sessionId)).filter(entry=>entry.type==='custom_message');
  expect(custom.find(entry=>entry.customType==='review:httpfollow')).toMatchObject({display:false,content:'HOST_FOLLOW',details:{note:'JOURNAL_ONLY_FOLLOW'}});
  expect(inputs.at(-1)).toContain('HOST_FOLLOW');expect(inputs.join('')).not.toContain('JOURNAL_ONLY_FOLLOW');
  expect(await state()).not.toMatch(/HOST_FOLLOW|JOURNAL_ONLY_FOLLOW/);
  expect(await send({kind:'custom',type:'review:httpidle',content:'HOST_PRIVATE_IDLE',triggerTurn:true,display:false,details:{note:'JOURNAL_ONLY_IDLE'}})).toEqual({status:'accepted'});
  await services.agentRuntime.wait(services.agentRuntime.getSessionRun(sessionId)!.id);
  expect(inputs.at(-1)).toContain('HOST_PRIVATE_IDLE');expect(inputs.join('')).not.toContain('JOURNAL_ONLY_IDLE');
  expect(await state()).not.toMatch(/HOST_PRIVATE_IDLE|JOURNAL_ONLY_IDLE/);
  expect(JSON.stringify(services.agentRuntime.journal.replay(sessionId))).not.toMatch(/HOST_FOLLOW|HOST_PRIVATE_IDLE|JOURNAL_ONLY/);
  expect((await services.sessionManager.getRawEntries(sessionId)).find(entry=>entry.type==='custom_message'&&entry.customType==='review:httpidle'))
    .toMatchObject({display:false,details:{note:'JOURNAL_ONLY_IDLE'}});
  expect(services.sessionManager.get(sessionId)!.messages.filter(message=>message.role==='user').map(message=>message.content)).not.toContain('HOST_FOLLOW');
  expect((await post(`agent/sessions/${sessionId}/commands/host_capture`,{})).status).toBe(200);
  const stale=await post(`agent/sessions/${sessionId}/commands/host_late`,{});expect(JSON.parse((await stale.json()).output)).toEqual({status:'cancelled'});
  let finish!:()=>void;const stopped=new Promise<void>(resolve=>{finish=resolve;});vi.mocked(model.streamChat).mockImplementation(async(_messages,_chunk,complete)=>{await stopped;complete?.({content:'NOT_PUBLISHED'});});
  const busy=await post('agent/runs',{cwd,sessionId,provider:'mock',input:'HOST_STOP',maxRetries:0,autoCompaction:false});expect(busy.status).toBe(202);const target=(await busy.json()).run;
  const stopResponse=await post(`agent/sessions/${sessionId}/commands/host_stop`,{});expect(stopResponse.status).toBe(200);expect(JSON.parse((await stopResponse.json()).output)).toEqual({status:'accepted'});
  finish();expect((await services.agentRuntime.wait(target.id))?.phase).toBe('stopped');
  await services.trustManager.untrust(cwd);
  try {const before=inputs.length;expect(await send({kind:'user',content:'DENIED'})).toEqual({status:'refused'});expect(inputs).toHaveLength(before);}
  finally {await services.trustManager.trust(cwd);}
  for(const tool of ['host_model_send','host_model_stop']) {
    let modelCalls=0;vi.mocked(model.streamChat).mockImplementation(async(messages,_chunk,complete)=>{
      if(++modelCalls===1)complete?.({content:'',toolCalls:[{id:'host-tool',name:tool,input:{}}]});
      else {expect(JSON.stringify(messages)).toContain('HOST_TOOL_CONTEXT');complete?.({content:'HOST_TOOL_DONE'});}
    });
    const response=await post('agent/runs',{cwd,provider:'mock',input:'Host tool admission',toolPreset:'full',maxRetries:0,autoCompaction:false});expect(response.status).toBe(202);const active=(await response.json()).run;
    expect((await services.agentRuntime.wait(active.id))?.phase).toBe(tool==='host_model_send'?'completed':'stopped');expect(modelCalls).toBe(tool==='host_model_send'?3:1); // Existing review settle hook adds its bounded custom continuation.
  }
});

it('observes accepted native and owned Server selection changes without new client events',async()=>{
  const manager=services.sessionManager, source=await manager.create({cwd,model:'observation-start',thinking:'off'});
  const model=vi.fn(event=>{expect(Object.isFrozen(event)).toBe(true);expect(manager.get(source.id)?.model).toBe(event.model);});
  const thinking=vi.fn(event=>{expect(Object.isFrozen(event)).toBe(true);expect(manager.get(source.id)?.thinking).toBe(event.level);});
  const stream=services.resolveProvider('mock')!.streamChat;
  const calls=vi.isMockFunction(stream)?stream.mock.calls.length:undefined;
  const patch=(value:unknown)=>fetch(`${base}/api/sessions/${source.id}`,{method:'PATCH',headers,body:JSON.stringify(value)});
  try {
    await services.extensionRegistry.load('selection-observer',api=>{api.on('selection:model',model);api.on('selection:thinking',thinking);});
    expect((await patch({model:'mock-model',thinking:'high'})).status).toBe(200);
    expect((await patch({model:'mock-model',thinking:'high'})).status).toBe(200);
    expect((await patch({thinking:'invalid'})).status).toBe(400);
    const owned=await post(`agent/sessions/${source.id}/commands/host_select`,{args:JSON.stringify({kind:'thinking',level:'off'})});
    expect(owned.status).toBe(200);expect(JSON.parse((await owned.json()).output)).toEqual({status:'accepted'});
    expect(model).toHaveBeenCalledExactlyOnceWith({sessionId:source.id,provider:'mock',model:'mock-model',previousProvider:'mock',previousModel:'observation-start'});
    expect(thinking.mock.calls.map(([event])=>event)).toEqual([
      {sessionId:source.id,level:'high',previousLevel:'off'}, {sessionId:source.id,level:'off',previousLevel:'high'},
    ]);
    if (vi.isMockFunction(stream)) expect(stream.mock.calls).toHaveLength(calls!);
    expect(services.agentRuntime.getSessionRun(source.id)).toBeUndefined();
    expect(services.agentRuntime.journal.replay(source.id).events.map(event=>event.type)).not.toContain('selection:model');
  } finally { await services.extensionRegistry.unload('selection-observer'); }
});

it('applies owned selection to the next physical Server turn without rewriting configuration',async()=>{
  const configured=await readFile(path.join(data,'config.json')).catch(()=>Buffer.alloc(0));let calls=0;const thinkings:unknown[]=[];
  vi.mocked(services.resolveProvider('mock')!.streamChat).mockImplementation(async(_messages,_chunk,complete,_error,options)=>{
    if(++calls===1){expect(options?.model).toBe('starting-model');complete?.({content:'',toolCalls:[{id:'select',name:'host_select_tool',input:{}}]});}
    else{expect(options?.model).toBe('mock-model');thinkings.push(options?.thinking);expect(options?.tools?.map(tool=>tool.name)).toEqual(['review_probe','host_deferred','host_script']);complete?.(calls===2?{content:'',toolCalls:[{id:'deferred',name:'host_deferred',input:{}},{id:'script',name:'host_script',input:{}}]}:{content:'SELECTED_SERVER_REPLY'});}
  });
  const response=await post('agent/runs',{cwd,provider:'mock',model:'starting-model',input:'Select the next request',toolPreset:'full',autoCompaction:false,maxRetries:0});expect(response.status).toBe(202);const{run}=await response.json();
  expect((await services.agentRuntime.wait(run.id))?.phase).toBe('completed');expect(calls).toBe(3);
  const selectedEvents=services.agentRuntime.journal.replay(run.sessionId).events.filter(event=>event.type==='extension.selection');expect(selectedEvents).toHaveLength(3);expect(selectedEvents.every(event=>event.runId===run.id&&JSON.stringify(event.data)==='{}')).toBe(true);
  const command=async(name:string,args='')=>{const response=await post(`agent/sessions/${run.sessionId}/commands/${name}`,{args});expect(response.status).toBe(200);return JSON.parse((await response.json()).output);};
  expect(await command('host_selection_late')).toEqual({status:'cancelled'});
  const selected=await command('host_selection');expect(selected.status).toBe('accepted');
  const checkTools=(state:typeof selected.state)=>{
    expect(state.toolMetadata.find((row:{name:string})=>row.name==='host_script')).toEqual({name:'host_script',description:'Script only',exposure:'codemode',extensionId:expect.any(String),parameters:{type:'object',properties:{topic:{type:'string'}}}});
    expect(state.toolMetadata.map((row:{name:string})=>row.name)).not.toContain('host_hidden');
  };
  checkTools(selected.state);
  const toolReceipt=services.sessionManager.get(run.sessionId)?.messages.find(message=>message.role==='tool'&&message.name==='host_select_tool');
  expect(toolReceipt).toBeDefined();checkTools(JSON.parse(toolReceipt!.content).state);
  expect(selected.state.model).toBe('mock-model');expect(selected.state.activeTools).toEqual(['review_probe','host_deferred','host_script']);expect(services.sessionManager.get(run.sessionId)?.messages.find(message=>message.name==='host_script')?.content).toContain('HTTP_CODEMODE_EXECUTED');expect(services.sessionManager.get(run.sessionId)?.messages.find(message=>message.name==='host_deferred')?.content).toContain('HTTP_DEFERRED_EXECUTED');expect(thinkings).toEqual([selected.state.thinking,selected.state.thinking]);
  expect(await command('host_select',JSON.stringify({kind:'model',provider:'unconfigured',model:'missing'}))).toEqual({status:'refused'});expect(calls).toBe(3);
  expect(await readFile(path.join(data,'config.json')).catch(()=>Buffer.alloc(0))).toEqual(configured);
  const catalogue=services.modelCatalog.getCatalog.bind(services.modelCatalog);let resume!:()=>void,reached=false;
  const gate=new Promise<void>(resolve=>{resume=resolve;});const lookup=vi.spyOn(services.modelCatalog,'getCatalog').mockImplementationOnce(async refresh=>{reached=true;await gate;return catalogue(refresh);});
  const pending=command('host_select',JSON.stringify({kind:'model',provider:'mock',model:'mock-model'}));
  try{await vi.waitFor(()=>expect(reached).toBe(true));const response=await post('agent/runs',{sessionId:run.sessionId,cwd,provider:'mock',input:'Replacement run',toolPreset:'full',autoCompaction:false,maxRetries:0});expect(response.status).toBe(202);const replacement=(await response.json()).run;expect((await services.agentRuntime.wait(replacement.id))?.phase).toBe('completed');}
  finally{resume();lookup.mockRestore();}
  expect(await pending).toEqual({status:'refused'});expect(calls).toBe(4); // The replacement has no tool round, so the round-1 settle hook does not request continuation.
  // Explicit operator policy change is fixture setup, never a write performed by the extension selector.
  await services.configurationStore.patch('session',{enabledModels:[]},run.sessionId);
  expect(await command('host_select',JSON.stringify({kind:'model',provider:'mock',model:'mock-model'}))).toEqual({status:'refused'});expect(calls).toBe(4);
});

it('removes declarations when owned selection changes to a model without tool support',async()=>{
  const capabilities=services.modelCatalog.getCapabilities.bind(services.modelCatalog);const policy=vi.spyOn(services.modelCatalog,'getCapabilities').mockImplementation((provider,model)=>model==='mock-model'?{...capabilities(provider,model),toolCalls:false}:capabilities(provider,model));let calls=0;
  try{
    vi.mocked(services.resolveProvider('mock')!.streamChat).mockImplementation(async(_messages,_chunk,complete,_error,options)=>{
      if(++calls===1)complete?.({content:'',toolCalls:[{id:'select-no-tools',name:'host_select_tool',input:{}}]});
      else{expect(options?.model).toBe('mock-model');expect(options?.tools??[]).toEqual([]);complete?.({content:'NO_TOOLS_REPLY'});}
    });
    const response=await post('agent/runs',{cwd,provider:'mock',model:'starting-model',input:'Select no-tools model',toolPreset:'full',autoCompaction:false,maxRetries:0});expect(response.status).toBe(202);const{run}=await response.json();expect((await services.agentRuntime.wait(run.id))?.phase).toBe('completed');expect(calls).toBe(3);
    const result=services.sessionManager.get(run.sessionId)?.messages.find(message=>message.name==='host_select_tool');expect(JSON.parse(String(result?.content))).toMatchObject({status:'accepted',state:{availableTools:[],activeTools:[],toolMetadata:[]}});
  }finally{policy.mockRestore();}
});

it('routes loaded model-tool components through the headless host and withdraws them on run stop', async () => {
  const stream = vi.spyOn(services.resolveProvider('mock')!, 'streamChat');
  for (const outcome of ['accept','stop']) {
    let calls = 0;
    stream.mockImplementation(async (_messages,_chunk,complete) => {
      calls++;
      complete?.(calls === 1 ? {content:'',toolCalls:[{id:'component-model',name:'component_model',input:{}}]} : {content:'MODEL_DONE'});
    });
    const response = await post('agent/runs',{cwd,provider:'mock',input:'Native component model proof',toolPreset:'full',autoCompaction:false,maxRetries:0});
    expect(response.status).toBe(202); const {run}=await response.json();
    let frame: any;
    await vi.waitFor(()=>{frame=services.agentRuntime.snapshot(run.sessionId).components?.[0];expect(frame?.output).toBe('MODEL_COMPONENT');});
    if(outcome==='accept') expect((await post(`agent/sessions/${run.sessionId}/components/${frame.id}/input`,{revision:frame.revision,data:'\r'})).status).toBe(200);
    else expect((await post(`agent/runs/${run.id}/stop`,{})).status).toBe(202);
    expect((await services.agentRuntime.wait(run.id))?.phase).toBe(outcome==='accept'?'completed':'stopped');
    expect(services.agentRuntime.snapshot(run.sessionId).components).toEqual([]);
    expect((await post(`agent/sessions/${run.sessionId}/components/${frame.id}/input`,{revision:frame.revision,data:'j'})).status).toBe(404);
    if(outcome==='accept') expect(services.sessionManager.get(run.sessionId)?.messages.find(message=>message.role==='tool')?.content).toContain('model-value');
  }
}, 20000);
