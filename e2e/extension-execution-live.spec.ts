import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { expect, test } from './fixtures/test-budget';
import { closeSettings, selectInstalledSkill, selectPluginPackage, selectSettingsCategory, showPluginPackages } from './fixtures/settings-navigation';

test.describe.configure({mode:'serial'}); // These cases replace the same host-owned executable generation.
// The scoped filter/toggle chain needs nearly a fresh protected-read window.
// Reserve it before the case; do not retry a request or relax the server limiter.
test.use({protectedReadReserve:290});
for (const lifecycle of ['disable','update-remove','configured','scope-mask','bulk-global','bulk-global-recovery','release-notes','host-control','wire','wire-compact','markdown'] as const) test(`native package Settings ${lifecycle} actions reach real output hooks and withdraw only after reload`, async ({ page }, testInfo) => {
  const wire=lifecycle==='wire'||lifecycle==='wire-compact';
  const bulkRecovery=lifecycle==='bulk-global-recovery',bulkGlobal=lifecycle==='bulk-global'||bulkRecovery;
  await page.goto('/');
  const workspace = await page.request.get('/api/workspaces/default').then(response => response.json()) as { cwd: string; id: string };
  const packageRoot = path.join(workspace.cwd, '.ai-harness/packages/execution-live');
  const extension = path.join(packageRoot, 'code/execution-live.mjs');
  const marker = path.join(packageRoot, 'effects');
  const effects = async () => (await readFile(marker, 'utf8').catch(error => {
    if (error.code === 'ENOENT') return ''; throw error;
  })).trim().split('\n').filter(Boolean);
  const settingsPath=path.join(workspace.cwd,'.ai-harness/settings.json');
  const savedSettings=lifecycle==='configured'?await readFile(settingsPath).catch(error=>{if(error.code==='ENOENT')return undefined;throw error;}):undefined;
  const settingsValue=()=>JSON.parse(savedSettings?.toString()??'{}') as Record<string,unknown>;
  const writeDeclarations=(packages:string[])=>writeFile(settingsPath,JSON.stringify({...settingsValue(),packages}));
  let packageKey: string | undefined;
  let globalKey: string | undefined;
  const scopeFilters={
    global:{extensions:['code/execution-live.mjs'],skills:['content/skills/browser-package-skill'],prompts:['content/prompts/browser-package-prompt.md'],themes:[]},
    project:{extensions:[],skills:[],prompts:['content/prompts/browser-package-prompt.md'],themes:['palettes/browser-palette.json']},
  };
  let packageRemoved = false;
  await mkdir(path.dirname(extension), { recursive: true });
  await writeFile(path.join(packageRoot, 'package.json'), JSON.stringify({
    name:'browser-execution-proof',version:'1.0.0',aiHarness:{extensions:['code/*.mjs','!code/ignored.mjs'],skills:['content/skills/*','!content/skills/ignored'],prompts:['content/prompts/*.md','!content/prompts/ignored.md'],themes:['palettes/*.json','!palettes/ignored.json']},
  }));
  for (const directory of ['content/skills/browser-package-skill','content/skills/ignored','content/prompts','palettes']) {
    await mkdir(path.join(packageRoot,directory),{recursive:true});
  }
  await writeFile(path.join(packageRoot,'code/ignored.mjs'),'throw new Error("Excluded executable ran");');
  await writeFile(path.join(packageRoot,'content/skills/browser-package-skill/SKILL.md'),'---\nname: browser-package-skill\ndescription: Package skill proof\n---\nBROWSER_PACKAGE_SKILL_BODY');
  await writeFile(path.join(packageRoot,'content/skills/ignored/SKILL.md'),'---\nname: ignored\ndescription: Excluded\n---\nEXCLUDED_RESOURCE');
  await writeFile(path.join(packageRoot,'content/prompts/browser-package-prompt.md'),'Native extension continuation proof');
  await writeFile(path.join(packageRoot,'content/prompts/ignored.md'),'EXCLUDED_RESOURCE');
  await writeFile(path.join(packageRoot,'palettes/browser-palette.json'),JSON.stringify({name:'Browser inventory palette',appearance:'dark',colors:{accent:'#123456'}}));
  await writeFile(path.join(packageRoot,'palettes/ignored.json'),'{EXCLUDED_RESOURCE');
  const peer=path.join(packageRoot,'transport/peer.mjs'),peerLog=path.join(packageRoot,'mcp-effects.jsonl');
  if(lifecycle==='host-control'){await mkdir(path.dirname(peer),{recursive:true});await writeFile(peer,await readFile(path.resolve('packages/core/src/mcp/fixtures/resource-server.mjs')));}
  const source = `import {appendFileSync} from 'node:fs';
  import {MockProvider,OpenAiProvider,CredentialRedactor} from '@ai-harness/core';
  import {createServer} from 'node:http';
  const media=${lifecycle==='host-control'?JSON.stringify({type:'image',mediaType:'image/png',url:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAYAAACzzX7wAAAAEklEQVR4nGN4JqLRgA8z0F4BAIunNEEAnTvfAAAAAElFTkSuQmCC'}):'undefined'};
  const record = value => appendFileSync(${JSON.stringify(marker)},value+'\\n');
  record('import');
  export default ${wire?'async ':''}api => {
    record('factory');
    ${wire?`let releaseForeground;const gate=new Promise(done=>releaseForeground=done);let first=true,warmDecisions=0;
    const wire=createServer(async(request,response)=>{
      let body='';for await(const chunk of request)body+=chunk;
      if(request.headers.authorization!=='Bearer BROWSER_NEW_PRIVATE'||JSON.parse(body).model!=='gpt-4o'||JSON.parse(body).metadata.nativeWire!=='BROWSER_PAYLOAD')throw Error('Wrong native wire');
      record('wire-transmitted');const warm=JSON.parse(body).max_tokens===1;if(first){first=false;await gate;}if(warm)record('wire-warm');if(JSON.parse(body).stream!==true){response.setHeader('Content-Type','application/json');response.end(JSON.stringify({choices:[{message:{content:'BROWSER_AUX_SUMMARY BROWSER_NEW_PRIVATE <script>window.headerExecuted=true</script>'},finish_reason:'stop'}],usage:{prompt_tokens:2,completion_tokens:1,total_tokens:3}}));return;}response.setHeader('Content-Type','text/event-stream');
      response.end('data: '+JSON.stringify({vendorField:'BROWSER_RAW_EVENT',warm,usage:{prompt_tokens:2,completion_tokens:1,total_tokens:3},choices:[{delta:{content:warm?'WARM_NOT_A_MESSAGE':'BROWSER_HEADER_RESULT BROWSER_NEW_PRIVATE <script>window.headerExecuted=true</script>'},finish_reason:'stop'}]})+'\\n\\ndata: [DONE]\\n\\n');
    });
    await new Promise(resolve=>wire.listen(0,'127.0.0.1',resolve));wire.unref();
    api.registerProvider('mock',{overlay:true,defaultConfig:{model:'gpt-4o',apiKey:'BROWSER_ORIGINAL_PRIVATE'},create:config=>{const provider=new OpenAiProvider({...config,type:'openai',transport:'sse',baseUrl:'http://127.0.0.1:'+wire.address().port});provider.getPublishedModels=()=>[{id:'gpt-4o',name:'Synthetic browser profile',api:'openai-completions',capabilities:{imageInput:false,reasoning:false,toolCalls:true},promptCache:{short:11},pricing:{inputPerMillion:1,outputPerMillion:1,cacheReadPerMillion:0.1,cacheWritePerMillion:1}}];return provider;}});
    api.before('before:cache:warm',decision=>({action:decision.phase==='streaming'&&++warmDecisions===1?'warm':'stop'}));
    api.before('before:provider:request',event=>{record('wire-payload');return{payload:{...event.payload,metadata:{nativeWire:'BROWSER_PAYLOAD'}}};});
    api.on('provider:transport:response',event=>{if(event.status!==200)throw Error('Wrong actual response');record('wire-response');});
    api.on('provider:transport:event',event=>{if(event.data.vendorField!=='BROWSER_RAW_EVENT')throw Error('Missing raw vendor data');record('wire-event');if(event.data.warm)releaseForeground();});
    api.on('compaction:end',event=>{if(event.automatic===false)record('manual-compaction:'+event.sessionId);});
    api.before('before:provider:headers',event=>{
      if(event.headers.authorization!=='Bearer BROWSER_ORIGINAL_PRIVATE'||event.model!=='gpt-4o')throw Error('Wrong native headers');
      record('wire-headers');return{headers:{...event.headers,authorization:'Bearer BROWSER_NEW_PRIVATE'}};
    });`:''}
    ${lifecycle==='wire-compact'?`
    let rejectCompaction=false,vetoPreparation=false,supplySummary=false;
    api.before('before:session:compaction:prepare',event=>{
      if(vetoPreparation){record('manual-veto:'+event.sessionId);return false;}
      if(supplySummary)return {summary:'BROWSER_PREPARED_SUMMARY'};
    });
    api.before('before:session:compaction',()=>{if(rejectCompaction)return false;});
    api.on('compaction:error',event=>{if(!event.automatic)record('manual-failure:'+event.sessionId+':'+event.cancelled+':'+event.error);});
    api.registerCommand('owned-compact',{description:'Compact the addressed conversation',handler:async(instructions,ctx)=>{
      rejectCompaction=instructions==='Reject this summary';vetoPreparation=instructions==='Do not generate';supplySummary=instructions==='Preserve facts';
      try{const result=await ctx.hostControl.session.apply({kind:'compact',instructions});return vetoPreparation?'preparation-'+result.status:result.status;}
      finally{rejectCompaction=false;vetoPreparation=false;supplySummary=false;}
    }});`:''}
    ${lifecycle==='markdown'?`
    let vetoTree=false;
    api.on('session:tree',event=>{record('tree-committed:'+event.sessionId+':'+event.entryId);});
    api.before('before:session:branch',event=>{
      if(event.operation!=='navigate')return;
      if(vetoTree){record('branch-veto');return false;}
      record('branch-label');return {label:'<b>BROWSER_TREE_LABEL</b>'};
    });
    api.before('before:session:summary',()=>({customInstructions:'BROWSER_BRANCH_FOCUS'}));
    api.registerCommand('veto-tree',{description:'Verify tree veto',handler:async(entryId,ctx)=>{
      vetoTree=true;
      try{return (await ctx.hostControl.session.apply({kind:'navigate',entryId,summarize:true})).status;}
      finally{vetoTree=false;}
    }});
    api.registerTool({name:'markdown_browser_tool',description:'Native browser display tool',execute:async(_input,ctx,signal)=>{const fs=await import('node:fs/promises');const until=async(file)=>{while(!signal.aborted&&!await fs.readFile(file,'utf8').catch(()=>''))await new Promise(done=>setTimeout(done,20));};await until(${JSON.stringify(marker+'.release-progress')});await ctx.onProgress({version:1,content:'BROWSER_ORIGINAL_PROGRESS'});await until(${JSON.stringify(marker+'.release-tool')});return {content:'BROWSER_RAW_TOOL'};}});api.registerProvider('mock',{overlay:true,defaultConfig:{model:'mock-model'},create:config=>{const provider=new MockProvider(config);provider.chat=async(messages,options)=>{if(!JSON.stringify(messages).includes('BROWSER_RAW_ASSISTANT')||!JSON.stringify(messages).includes('Additional focus: BROWSER_BRANCH_FOCUS')||options.tools.length)throw Error('Unexpected branch summary request');record('branch-summary-chat');return{content:'BROWSER_BRANCH_SUMMARY',usage:{promptTokens:2,completionTokens:1,totalTokens:3}};};provider.streamChat=async(messages,chunk,complete)=>{if(JSON.stringify(messages).includes('BROWSER_DISPLAY_ONLY'))throw Error('Display leaked to model context');const tool=messages.some(message=>message.role==='tool'&&String(message.content).includes('BROWSER_RAW_TOOL'));if(!tool)complete({content:'',toolCalls:[{id:'browser-markdown-call',name:'markdown_browser_tool',input:{}}],usage:{promptTokens:1,completionTokens:1,totalTokens:2}});else{await chunk('BROWSER_RAW_ASSISTANT');complete({content:'BROWSER_RAW_ASSISTANT',usage:{promptTokens:1,completionTokens:1,totalTokens:2}});}};return provider;}});const removeProgress=api.registerToolRenderer('markdown_browser_tool','progress',event=>{record('progress-stage');return 'LIVE_PROGRESS '+event.text;});const removeCall=api.registerToolRenderer('markdown_browser_tool','call',event=>{record('call-stage');return 'BROWSER_LIVE_CALL '+event.text+' <script>not-code</script>';});const removeTool=api.registerToolRenderer('markdown_browser_tool','result',event=>{if(event.callId!=='browser-markdown-call')throw Error('Incorrect call binding');record('tool-result-render');return 'BROWSER_EXACT_RESULT '+event.text;});let removeMarkdown=api.registerMarkdownRenderer(event=>{record('display-call');return '**BROWSER_DISPLAY_ONLY** '+event.text+' <script>window.markdownExecuted=true</script><img src="https://invalid.example/display.png">';});api.registerCommand('view-switch',{description:'Switch only the requesting view',handler:async(target,ctx)=>(await ctx.hostControl.session.apply(target==='clone'||target==='new'?{kind:target}:target.startsWith('summarize:')?{kind:'navigate',entryId:target.slice(10),summarize:true}:target.startsWith('tree:')?{kind:'navigate',entryId:target.slice(5)}:target.startsWith('fork:')?{kind:'fork',entryId:target.slice(5)}:{kind:'switch',sessionId:target})).status});api.registerCommand('markdown-off',{description:'Withdraw native presentation',handler:(_args,_ctx,setDraftText,view,paste)=>{view.setTitle(_args==='slow'?'STALE_TAB':'Native <b>tool review</b>');removeMarkdown();removeTool();removeCall();removeProgress();record('display-removed');if(_args==='paste'||_args==='slow'){paste('/literal-paste');paste('\\n!still-inert');}else setDraftText?.('/inert-draft\\n!not-a-shell-command');return _args==='slow'?'SLOW_DRAFT_SETTLED':'DISPLAY_REMOVED';}});`:''}
    ${lifecycle==='host-control'?`api.on('selection:model',event=>{if(!Object.isFrozen(event))throw Error('Mutable selection receipt');record('selected-model:'+event.sessionId+':'+event.model);});`:''}
    let removeProvider;
    api.registerCommand('provider-on',{description:'Publish native provider overlay',handler:()=>{
      removeProvider=api.registerProvider('mock',{overlay:true,defaultConfig:{model:'mock-model'},create:(config,original)=>{
        if(!original)throw Error('Native base missing');const provider=new MockProvider(config);
        provider.getPublishedModels=()=>{record('provider-metadata');return ['mock-model','browser-overlay-model'].map(id=>({id,name:id,contextWindow:65536,capabilities:{imageInput:false,reasoning:false,toolCalls:true}}));};
        provider.streamChat=async(messages,chunk,complete,_error,options)=>{if(options.model!=='browser-overlay-model'||messages.filter(message=>message.role==='user').at(-1)?.content!=='BROWSER_PROVIDER_INPUT')throw Error('Native live selection missing');record('provider-physical');await chunk('BROWSER_NATIVE_PROVIDER <script>window.providerExecuted=true</script>');complete({content:'BROWSER_NATIVE_PROVIDER <script>window.providerExecuted=true</script>',model:'browser-overlay-model'});};return provider;
      }});return JSON.stringify({status:'accepted'});
    }});
    api.registerCommand('provider-off',{description:'Restore native provider',handler:()=>{removeProvider();record('provider-restored');return JSON.stringify({status:'accepted'});}});
    api.before('before:input',event=>{if(event.input.content==='BROWSER_INPUT_HANDLE'){record('input-handled');return{handled:true};}});
    api.before('before:shell',async event=>{
      if(event.command!=='native-shell-probe')return;
      const fs=await import('node:fs/promises');await fs.writeFile(${JSON.stringify(marker+'.shell')},'BROWSER_NODE_OPERATION');
      await event.write('BROWSER_NATIVE_SHELL <script>window.shellExecuted=true</script>');record('shell');return{result:{exitCode:0}};
    });
    ${lifecycle==='host-control'?`api.registerOption('browser-catalogue',{type:'string',description:'Browser catalogue',default:'native'});api.registerMcpServer('browser-refresh',${JSON.stringify({command:process.execPath,args:[peer],env:{MCP_RICH_TOOL:'yes',MCP_RESOURCE_LOG:peerLog}})});api.registerCommand('host-refresh',{description:'Explicit native MCP admission',handler:async(_args,ctx)=>JSON.stringify(await ctx.hostControl.refreshMcp())});`:''}
    api.registerUI({name:'browser-package-proof',render:()=>{${lifecycle==='markdown'?"record('widget-frame');":''}return 'BROWSER_PACKAGE_ACTIVE <script>window.packageWidgetExecuted=true</script>';}});
    api.registerTool({name:'browser_deferred',description:'Explicit browser codemode selection',exposure:'codemode',parameters:{type:'object'},execute:async()=>({content:'BROWSER_DEFERRED'})});
    api.registerCommand('host-activity',{description:'Passive owned activity',handler:async(_args,ctx)=>{if((await ctx.hostControl.session.waitForIdle()).status!=='accepted')throw Error('Idle wait refused');record('idle-wait');const cached=await ctx.hostControl.context.read();if(cached.status!=='accepted'||cached.state.tokens!==ctx.sessionManager.estimateContextTokens(ctx.currentSessionId)||cached.state.contextWindow!==(ctx.sessionManager.getCompactionContextWindow(ctx.currentSessionId)??null))throw Error('Unexpected cached browser context');if(!cached.state.catalogue.commands.some(row=>row.name==='host-activity')||!cached.state.catalogue.options.some(row=>row.name==='browser-catalogue')||!cached.state.catalogue.models.length||!Object.isFrozen(cached.state.catalogue.models))throw Error('Unexpected browser catalogue');if(typeof cached.state.settings?.autoCompaction!=='boolean'||!Object.isFrozen(cached.state.settings))throw Error('Unexpected browser host settings');record('catalogue-read');record('context-read');const result=await ctx.hostControl.activity.read();if(result.status!=='accepted'||!result.state.idle||result.state.steering||result.state.followUp||result.state.nextTurn)throw Error('Unexpected idle browser activity');return JSON.stringify({status:'accepted'});}});
    ${lifecycle==='host-control'?`const projectionSecrets=new CredentialRedactor();const projection=api.registerOAuthProvider('browser-account',{name:'Synthetic Node account',login:()=>{throw Error('Unexpected login');},refreshToken:()=>{throw Error('Unexpected refresh');},getApiKey:()=>{throw Error('Unexpected key');},modifyModels:(rows,account)=>{if(account.accessToken!=='BROWSER_ACCOUNT_PRIVATE')throw Error('Foreign projection');record('account-projected');return rows.filter(row=>row.id==='mock-model');}});`:''}
    api.registerCommand('host-select',{description:'Native owned selection',handler:async(_args,ctx)=>{const selection=ctx.hostControl.selection;let model='mock-model';
      ${lifecycle==='host-control'?`const caller=new AbortController();try{const account=projection.createSession({scope:{sessionId:ctx.currentSessionId,cwd:ctx.cwd},signal:caller.signal,enroll:value=>projectionSecrets.add(value),authorize:async()=> (await ctx.hostControl.activity.read()).status==='accepted'});const rows=await account.projectModels(['not-selected','mock-model'].map(id=>({id,name:id,capabilities:{imageInput:false,reasoning:false,toolCalls:true}})),{version:1,type:'oauth',accessToken:'BROWSER_ACCOUNT_PRIVATE'});if(rows.length!==1)throw Error('Ambiguous projection');model=rows[0].id;}finally{caller.abort();}`:''}
      for(const change of [{kind:'model',provider:'mock',model},{kind:'thinking',level:'max'},{kind:'tools',names:['browser_deferred']}]){const result=await selection.apply(change);if(result.status!=='accepted')return JSON.stringify(result);}const current=await selection.read();if(current.status!=='accepted'||current.state.model!=='mock-model'||current.state.activeTools.join(',')!=='browser_deferred')throw Error('Selection not applied');const meta=current.state.toolMetadata.find(row=>row.name==='browser_deferred');if(meta?.description!=='Explicit browser codemode selection'||meta.exposure!=='codemode'||meta.parameters?.type!=='object'||!meta.extensionId)throw Error('Passive tool metadata missing');return JSON.stringify({status:'accepted'});}});
    let releaseHostUser;const hostUserGate=new Promise(done=>releaseHostUser=done);
    api.registerCommand('host-user',{description:'Native host user send',handler:async(_args,ctx)=>{
      const result=await ctx.hostControl.send({kind:'user',content:'HOST_BROWSER_USER <script>window.hostControlExecuted=true</script>'});
      if(result.status!=='accepted')return JSON.stringify(result);
      const waiter=ctx.hostControl.session.waitForIdle();releaseHostUser();
      if((await waiter).status!=='accepted'||!(await ctx.hostControl.activity.read()).state.idle)throw Error('Command did not observe physical settlement');
      record('busy-wait-settled');return JSON.stringify(result);
    }});
    api.registerCommand('host-custom',{description:'Native host custom send',handler:async(_args,ctx)=>{return JSON.stringify(await ctx.hostControl.send({kind:'custom',type:'review:browser',content:'HOST_BROWSER_CUSTOM',triggerTurn:true,display:false,details:{note:'BROWSER_JOURNAL_DETAILS'},...(media?{blocks:[media]}:{})}));}});
    const removeQuietDisplay=api.registerMessageRenderer('review:quiet',event=>{record('custom-visible-rendered');return 'Display '+event.text;});
    api.registerCommand('quiet-display-off',{description:'Remove exact custom presentation',handler:()=>{removeQuietDisplay();return JSON.stringify({status:'accepted'});}});
    api.registerCommand('host-quiet',{description:'Native host quiet context',handler:async(_args,ctx)=>JSON.stringify(await ctx.hostControl.send({kind:'custom',type:'review:quiet',content:'HOST_BROWSER_QUIET <b>literal</b>',triggerTurn:false}))});
    const sessions = new Set();
    api.before('before:provider', async data => {
      if(media&&data.messages.at(-1)?.content?.startsWith('HOST_BROWSER_USER'))await hostUserGate;
      if(media&&data.messages.some(message=>message.role==='user'&&message.content.includes('HOST_BROWSER_CUSTOM'))){if(data.messages.some(message=>message.blocks?.some(block=>block.type==='image'))||!JSON.stringify(data.messages).includes('selected model does not support image input'))throw Error('Text-only image policy was not retained');record('rich-image-omitted');}
      if (data.messages.some(message => message.role === 'user' && message.content === 'Native extension continuation proof')) sessions.add(data.options.sessionId);
    });
    api.before('before:message', data => sessions.has(data.sessionId)
      ? {content:'NATIVE-EXTENSION-ANSWER <script>window.extensionExecuted=true</script>'} : undefined);
    api.before('before:agent:settle', data => {
      const session = data.context.sessionManager.get(data.sessionId);
      if (data.round === 0 && session.messages.some(message => message.role === 'user' && message.content === 'Native extension continuation proof')) {
        return {continuation:{type:'review:browser',content:'Native extension continuation proof follow-up'}};
      }
    });
    ${wire?`return ()=>new Promise(resolve=>{releaseForeground();wire.close(resolve);wire.closeAllConnections();});`:''}
  };`;
  await writeFile(extension,source);
  if(lifecycle==='release-notes') await writeFile(path.join(packageRoot,'CHANGELOG.md'),'## 3.0.0\nFUTURE_NOTES\n## 2.0.0\nPUBLISHER_BROWSER_NOTE <script>window.notesExecuted=true</script> ![image](https://invalid.example/notes.png)\n## 1.0.0\nINITIAL_NOTES');
  try {
    if(lifecycle==='configured') await writeDeclarations([packageRoot]);
    await expect(page.locator('.workspace-button small')).not.toBeEmpty();
    const warning = page.getByRole('button', { name: /Project not trusted/i });
    if (await warning.isVisible()) {
      await warning.click();
      await page.getByRole('alertdialog', { name: 'Trust this project?' }).getByRole('button', { name: 'Trust project' }).click();
      await expect(page.getByRole('alertdialog')).toHaveCount(0);
    }
    await page.getByRole('button', {name:'Settings',exact:true}).click();
    await selectSettingsCategory(page, 'plugins');
    const section = page.locator('#plugins');
    await expect(section.locator('.plugin-catalog-footer')).toBeVisible();
    expect(await effects()).toEqual([]);
    if(lifecycle!=='configured') {
    await section.getByRole('button', { name: 'Add plugin', exact: true }).click();
    if(lifecycle==='scope-mask'||bulkGlobal) {
      await section.getByLabel('Package source').fill(packageRoot);
      await section.getByLabel('Install scope').selectOption('global');
      const reply=page.waitForResponse(response=>response.url().endsWith('/api/plugins')&&response.request().method()==='POST');
      await section.getByRole('button',{name:'Install',exact:true}).click();
      const response=await reply;expect(response.status()).toBe(200);
      globalKey=(await response.json()).packages.find((pkg:{scope:string})=>pkg.scope==='global').key;
      await expect(section.getByLabel('Package source')).toHaveValue('');
    }
    await section.getByLabel('Package source').fill(packageRoot);
    await section.getByLabel('Install scope').selectOption('project');
    const installReply = page.waitForResponse(response => response.url().endsWith('/api/plugins') && response.request().method() === 'POST');
    await section.getByRole('button', { name: 'Install', exact: true }).click();
    const installed = await installReply;
    expect(installed.status()).toBe(200);
    const catalog = await installed.json() as {packages:Array<{key:string;scope:string;packageName:string;counts:Record<string,number>}>};
    const pkg = catalog.packages.find(item=>item.scope==='project'&&item.packageName==='browser-execution-proof')!;
    packageKey = pkg.key;
    expect(pkg.counts).toEqual({extensions:1,skills:1,prompts:1,themes:1});
    await expect(section.getByLabel('Package source')).toHaveValue('');
    expect(await effects()).toEqual([]); // Real Settings installation/catalogue stays passive.
    if(lifecycle==='scope-mask'||bulkGlobal) {
      // Filter configuration belongs to the native CLI, not the Settings API.
      // Prepare it through the real command, then exercise browser scope toggles.
      const dataDir=testInfo.config.metadata.liveDataDir as string;expect(dataDir).toBeTruthy();
      for(const [scope,key] of [['global',globalKey!],['project',packageKey!]] as const) {
        const filters=scopeFilters[scope];
        const configured=await promisify(execFile)(process.execPath,[path.resolve('packages/cli/dist/index.js'),'package','configure',key,`--${scope}`,'--approve',...Object.entries(filters).map(([kind,paths])=>`--${kind}=${paths.join(',')}`),'--json'],
          {cwd:workspace.cwd,env:{...process.env,AI_HARNESS_AGENT_DIR:dataDir},timeout:20_000});
        expect(configured.stderr).toBe('');
        expect(JSON.parse(configured.stdout).packages.find((pkg:{key:string})=>pkg.key===key).resourceFilters).toEqual(filters);
        for(const action of ['disable','enable']) {
          const toggled=await promisify(execFile)(process.execPath,[path.resolve('packages/cli/dist/index.js'),'package',action,key,`--${scope}`,'--approve','--json'],
            {cwd:workspace.cwd,env:{...process.env,AI_HARNESS_AGENT_DIR:dataDir},timeout:20_000});
          expect(toggled.stderr).toBe('');
          expect(JSON.parse(toggled.stdout).packages.find((pkg:{key:string})=>pkg.key===key)).toMatchObject({enabled:action==='enable',resourceFilters:filters});
        }
      }
      if(bulkGlobal) await promisify(execFile)(process.execPath,[path.resolve('packages/cli/dist/index.js'),'package','disable',packageKey!,'--project','--approve','--json'],
        {cwd:workspace.cwd,env:{...process.env,AI_HARNESS_AGENT_DIR:dataDir},timeout:20_000});
      if(bulkRecovery) await promisify(execFile)(process.execPath,[path.resolve('packages/cli/dist/index.js'),'package','disable',globalKey!,'--global','--approve','--json'],
        {cwd:workspace.cwd,env:{...process.env,AI_HARNESS_AGENT_DIR:dataDir},timeout:20_000});
      expect(await effects()).toEqual([]);
    }
    } else await expect(section.getByRole('article',{name:'browser-execution-proof',exact:true})).toHaveCount(0);
    if (lifecycle === 'release-notes') {
      let modelPosts=0;page.on('request',request=>{if(request.method()==='POST'&&request.url().includes('/api/agent/runs'))modelPosts++;});
      const notes=section.getByRole('region',{name:'Plugin release notes',exact:true});
      await expect(notes.getByText('browser-execution-proof — 1.0.0',{exact:true})).toBeVisible();
      await expect(notes.getByRole('heading')).toContainText('(0 unread)');
      const change=async(version:string)=>{const file=path.join(packageRoot,'package.json'),manifest=JSON.parse(await readFile(file,'utf8'));manifest.version=version;await writeFile(file,JSON.stringify(manifest));
        await section.getByRole('button',{name:'Refresh',exact:true}).click();};
      await change('2.0.0');await expect(notes.getByRole('heading')).toContainText('(1 unread)');
      if(await notes.locator('details').getAttribute('open')===null)await notes.locator('summary').click();
      await expect(notes.locator('pre')).toBeVisible();await expect(notes.locator('pre')).toContainText('PUBLISHER_BROWSER_NOTE <script>');
      await expect(notes.locator('pre')).not.toContainText('FUTURE_NOTES');await expect(notes.locator('script,img')).toHaveCount(0);
      expect(await page.evaluate(()=>Boolean((window as any).notesExecuted))).toBe(false);expect(await effects()).toEqual([]);
      await page.reload();await expect(page.locator('.workspace-button small')).not.toBeEmpty();
      await expect(page.locator('.settings-dialog')).toBeVisible();await selectSettingsCategory(page,'plugins');
      await expect(notes.getByRole('heading')).toContainText('(1 unread)');
      if(await notes.locator('details').getAttribute('open')===null)await notes.locator('summary').click();
      await expect(notes.getByRole('button',{name:'Mark as read',exact:true})).toBeVisible();
      await notes.getByRole('button',{name:'Mark as read',exact:true}).click();await expect(notes.getByRole('heading')).toContainText('(0 unread)');
      await change('1.0.0');await expect(notes.getByRole('heading')).toContainText('(0 unread)');
      await change('3.0.0');await expect(notes.getByRole('heading')).toContainText('(1 unread)');
      expect(modelPosts).toBe(0);expect(await effects()).toEqual([]);return;
    }
    if (lifecycle === 'disable') {
      await selectPluginPackage(page,'project','browser-execution-proof');
      const resources = section.getByRole('article',{name:'browser-execution-proof',exact:true});
      await resources.getByText('Resources and diagnostics').click();
      for (const resource of ['code/execution-live.mjs','content/skills/browser-package-skill','content/prompts/browser-package-prompt.md','palettes/browser-palette.json']) {
        await expect(resources).toContainText(resource);
      }
      await expect(resources).not.toContainText('ignored');
      await selectInstalledSkill(page,'browser-package-skill');
      await page.getByRole('button',{name:'Read instructions for browser-package-skill',exact:true}).click();
      await expect(page.locator('#skill-content-detail')).toContainText('BROWSER_PACKAGE_SKILL_BODY');
      expect(await effects()).toEqual([]);
      await selectPluginPackage(page,'project','browser-execution-proof');
    }
    const reloadFromSettings = async (close = true) => {
      const reply = page.waitForResponse(response => response.url().endsWith('/api/plugins/reload') && response.request().method() === 'POST');
      await section.getByRole('button', { name: 'Reload resources', exact: true }).click();
      const response = await reply;
      expect(response.status(), await response.text()).toBe(200);
      expect((await response.json()).reload).toMatchObject({errors:[],restartRequired:false});
      await expect(section.getByRole('button', { name: 'Reload resources', exact: true })).toBeEnabled();
      if (close) await closeSettings(page);
    };
    let sessionId: string | undefined;
    let userCount = 0, assistantCount = 0;
    let expectedAnswer = 'NATIVE-EXTENSION-ANSWER';
    const runProof = async (active: boolean) => {
      if (!sessionId) await page.getByRole('button', {name:'New chat',exact:true}).click();
      await expect(page.getByRole('button', {name:'Send',exact:true})).toBeVisible();
      const reply = page.waitForResponse(response=>response.url().endsWith('/api/agent/runs') && response.request().method()==='POST');
      const composer = page.getByRole('textbox', {name:'Message composer',exact:true});
      if (userCount === 0 && lifecycle === 'disable') {
        await composer.fill('/browser-package-prompt');
        await expect(page.locator('.composer-menu-results')).toContainText('browser-package-prompt');
        await composer.press('Tab');
        await expect(composer).toHaveValue('/browser-package-prompt ');
        await composer.press('Enter');
        await expect(composer).toHaveValue('Native extension continuation proof');
      } else await composer.fill('Native extension continuation proof');
      await expect(page.getByRole('button', {name:'Send',exact:true})).toBeEnabled();
      await composer.press('Enter');
      const start = await reply;
      expect(start.status()).toBe(202);
      expect(start.request().postDataJSON()).toMatchObject({provider:'mock',input:'Native extension continuation proof'});
      const {session} = await start.json() as {session:{id:string}};
      if (sessionId) expect(session.id).toBe(sessionId);
      sessionId = session.id;
      if(lifecycle==='markdown'){
        try{await expect(page.locator('.tool-call-display')).toContainText('BROWSER_LIVE_CALL markdown_browser_tool(');await expect(page.locator('.tool-call-display script')).toHaveCount(0);await page.reload();await expect(page.locator('.tool-call-display')).toContainText('BROWSER_LIVE_CALL');expect((await effects()).filter(row=>row==='call-stage')).toHaveLength(1);await writeFile(marker+'.release-progress','release');await expect(page.locator('.tool-progress-display')).toHaveText('LIVE_PROGRESS BROWSER_ORIGINAL_PROGRESS');await page.reload();await expect(page.locator('.tool-progress-display')).toHaveText('LIVE_PROGRESS BROWSER_ORIGINAL_PROGRESS');expect((await effects()).filter(row=>row==='progress-stage')).toHaveLength(1);}finally{await writeFile(marker+'.release-progress','release');await writeFile(marker+'.release-tool','release');}
      }
      let state!: {run?:{phase:string};session:{messages:Array<{role:string}>}};
      await expect.poll(async () => {
        const response = await page.request.get(`/api/agent/sessions/${session.id}/state`);
        expect(response.status()).toBe(200);
        state = await response.json();
        return state.run?.phase;
      }).toBe('completed');
      userCount++; assistantCount += active?2:1;
      expect(state.session.messages.filter((message:{role:string})=>message.role==='user')).toHaveLength(userCount);
      expect(state.session.messages.filter((message:{role:string})=>message.role==='assistant')).toHaveLength(assistantCount);
      await expect(page.locator('.message.assistant').last()).toContainText(active?expectedAnswer:'[Mock AI Response]');
      if (active) {
        const widget = page.locator('.extension-widgets details').filter({hasText:'browser-package-proof'});
        if (await widget.getAttribute('open') === null) await widget.locator('summary').click();
        await expect(widget.locator('pre')).toBeVisible();
        await expect(widget.locator('pre')).toContainText('BROWSER_PACKAGE_ACTIVE');
      } else await expect(page.locator('.extension-widgets')).toHaveCount(0);
      await expect(page.locator('.message.assistant script, .extension-widgets script')).toHaveCount(0);
      expect(await page.evaluate(() => (window as unknown as {extensionExecuted?:boolean}).extensionExecuted)).toBeUndefined();
      expect(await page.evaluate(() => (window as unknown as {packageWidgetExecuted?:boolean}).packageWidgetExecuted)).toBeUndefined();
    };
    await reloadFromSettings();
    if(lifecycle==='markdown'){
      let posts=0;page.on('request',request=>{if(request.method()==='POST'&&request.url().endsWith('/api/agent/runs'))posts++;});await runProof(true);await expect(page.locator('.message.assistant').last()).toContainText('BROWSER_DISPLAY_ONLY');const count=(await effects()).filter(value=>value==='display-call').length;expect(count).toBe(2);
      const read=()=>page.request.get(`/api/agent/sessions/${sessionId}/state`);const snapshot=await(await read()).json();expect(snapshot.markdown.items).toHaveLength(2);expect(snapshot.markdown.calls).toBeUndefined();await expect(page.locator('.tool-call-display,.tool-progress-display')).toHaveCount(0);expect(JSON.stringify(snapshot.session.messages)).not.toMatch(/BROWSER_LIVE_CALL|LIVE_PROGRESS/);expect(JSON.stringify(snapshot.session.messages)).toContain('BROWSER_ORIGINAL_PROGRESS');expect(snapshot.session.messages.some((message:{role:string;content:string})=>message.role==='tool'&&message.content==='BROWSER_RAW_TOOL')).toBe(true);await expect(page.locator('.message.tool')).toContainText('BROWSER_EXACT_RESULT');await expect(page.locator('.message.tool')).toContainText('BROWSER_DISPLAY_ONLY');expect((await effects()).filter(value=>value==='tool-result-render')).toHaveLength(1);expect(JSON.stringify(snapshot.session.messages)).not.toContain('BROWSER_DISPLAY_ONLY');await read();await read();expect((await effects()).filter(value=>value==='display-call')).toHaveLength(count);
      await page.reload();await expect(page.locator('.workspace-button small')).not.toBeEmpty();await expect(page.locator('.message.assistant').last()).toContainText('BROWSER_DISPLAY_ONLY');expect((await effects()).filter(value=>value==='display-call')).toHaveLength(count);await expect(page.locator('.message.tool')).toContainText('BROWSER_EXACT_RESULT');expect((await effects()).filter(value=>value==='tool-result-render')).toHaveLength(1);await expect(page.locator('.message.assistant script,.message.assistant img,.message.tool script,.message.tool img')).toHaveCount(0);expect(await page.evaluate(()=>(window as unknown as {markdownExecuted?:boolean}).markdownExecuted)).toBeUndefined();
      await expect(page.locator('.extension-widgets')).toContainText('browser-package-proof');expect((await effects()).filter(v=>v==='widget-frame')).toHaveLength(1);
      const originalTab=await page.title();await page.getByRole('textbox',{name:'Message composer',exact:true}).fill('/markdown-off');await page.getByRole('button',{name:'Send',exact:true}).click();await expect(page.locator('.message.assistant').last()).not.toContainText('BROWSER_DISPLAY_ONLY');await expect(page.locator('.message.assistant').last()).toContainText('NATIVE-EXTENSION-ANSWER');await expect(page.locator('.message.tool')).not.toContainText('BROWSER_EXACT_RESULT');await expect(page.locator('.message.tool')).toContainText('BROWSER_RAW_TOOL');expect((await(await read()).json()).markdown.items).toEqual([]);expect((await effects()).filter(value=>value==='display-call')).toHaveLength(count);const composer=page.getByRole('textbox',{name:'Message composer',exact:true});await expect(composer).toHaveValue('/inert-draft\n!not-a-shell-command');await expect(page).toHaveTitle('Native <b>tool review</b>');expect((await(await read()).json()).session.title).not.toBe('Native <b>tool review</b>');expect(JSON.stringify((await(await read()).json()).session.messages)).not.toContain('inert-draft');
      const pasteReply=page.waitForResponse(r=>r.url().endsWith('/commands/markdown-off')&&r.request().method()==='POST');await composer.fill('/markdown-off paste');await page.getByRole('button',{name:'Send',exact:true}).click();expect((await(await pasteReply).json()).draftIntent.kind).toBe('paste');await expect(composer).toHaveValue('/literal-paste\n!still-inert');await composer.press('X');await expect(composer).toHaveValue('/literal-paste\n!still-inertX');expect(posts).toBe(1);
      // Hold only delivery of a second genuine HTTP reply; edit back to the same empty text (ABA).
      let arrived!:()=>void,release!:()=>void;const ready=new Promise<void>(r=>arrived=r),gate=new Promise<void>(r=>release=r);
      await page.route('**/commands/markdown-off',async route=>{const response=await route.fetch();arrived();await gate;await route.fulfill({response});},{times:1});
      try{await composer.fill('/markdown-off slow');await page.getByRole('button',{name:'Send',exact:true}).click();await ready;await composer.fill('typed during command');await composer.fill('');}finally{release();}
      await expect(page.getByText('SLOW_DRAFT_SETTLED',{exact:true})).toBeVisible();await expect(composer).toHaveValue('');await expect(page).toHaveTitle('Native <b>tool review</b>');expect(posts).toBe(1);
      const created=await page.request.post('/api/sessions',{data:{cwd:workspace.cwd,title:'Destination for view intent'}});expect(created.status()).toBe(201);const target=(await created.json()).id;
      let loading!:()=>void,deliver!:()=>void;const loadingTarget=new Promise<void>(done=>loading=done),targetGate=new Promise<void>(done=>deliver=done);
      const targetPath=`/api/sessions/${target}`;await page.route(url=>url.pathname===targetPath,async route=>{const response=await route.fetch();loading();await targetGate;await route.fulfill({response});},{times:1});
      const delivered=page.waitForResponse(response=>new URL(response.url()).pathname===targetPath);
      try{await composer.fill('/view-switch '+target);await page.getByRole('button',{name:'Send',exact:true}).click();await loadingTarget;await composer.fill('newer source draft');}finally{deliver();}
      expect((await delivered).status()).toBe(200);await expect(composer).toHaveValue('newer source draft');await expect(page).toHaveURL(new RegExp('/chat/'+sessionId+'[?]'));
      await composer.fill('/view-switch '+target);await page.getByRole('button',{name:'Send',exact:true}).click();await expect(page).toHaveURL(new RegExp('/chat/'+target+'[?]'));await expect(page).toHaveTitle(originalTab);expect(posts).toBe(1);await expect(composer).toHaveValue('');await expect(page.locator('.message.user')).toHaveCount(0);
      await composer.fill('NEXT_VIEW_INPUT');await page.getByRole('button',{name:'Send',exact:true}).click();await expect(page.locator('.message.assistant').last()).toContainText('BROWSER_RAW_ASSISTANT');expect(posts).toBe(2);
      const next=await page.request.get(`/api/agent/sessions/${target}/state`);expect((await next.json()).session.messages.some((row:{content:string})=>row.content==='NEXT_VIEW_INPUT')).toBe(true);expect(JSON.stringify((await(await read()).json()).session.messages)).not.toContain('NEXT_VIEW_INPUT');
      const navigateByCommand=async(kind:string)=>{const reply=page.waitForResponse(r=>r.url().endsWith('/commands/view-switch')&&r.request().method()==='POST');await composer.fill('/view-switch '+kind);await page.getByRole('button',{name:'Send',exact:true}).click();const res=await reply;expect(res.status()).toBe(200);const dest=(await res.json()).viewSwitch.targetId;await expect(page).toHaveURL(new RegExp('/chat/'+dest+'[?]'));return dest;};
      const copy=await navigateByCommand('clone');expect(copy).not.toBe(target);await expect(page.locator('.message.user')).toContainText('NEXT_VIEW_INPUT');expect(posts).toBe(2);
      const blank=await navigateByCommand('new');expect(blank).not.toBe(copy);await expect(page.locator('.message.user')).toHaveCount(0);expect(posts).toBe(2);
      await composer.fill('NEW_VIEW_ONLY');await page.getByRole('button',{name:'Send',exact:true}).click();await expect(page.locator('.message.assistant').last()).toContainText('BROWSER_RAW_ASSISTANT');expect(posts).toBe(3);expect(JSON.stringify(await(await page.request.get(`/api/agent/sessions/${copy}/state`)).json())).not.toContain('NEW_VIEW_ONLY');
      const currentTree=(await(await page.request.get(`/api/agent/sessions/${blank}/state`)).json()).session,entry=currentTree.messages.find((row:{content:string})=>row.content==='NEW_VIEW_ONLY');
      const vetoReply=page.waitForResponse(r=>r.url().endsWith('/commands/veto-tree')&&r.request().method()==='POST');
      await composer.fill('/veto-tree '+entry.id);await page.getByRole('button',{name:'Send',exact:true}).click();
      expect(await (await vetoReply).json()).toEqual({output:'refused'});
      expect((await effects()).filter(value=>value==='branch-veto')).toEqual(['branch-veto']);
      expect(await effects()).not.toContain('branch-summary-chat');
      expect((await effects()).filter(value=>value.startsWith('tree-committed:'))).toEqual([]);
      await expect(page.locator('.message.assistant').last()).toContainText('BROWSER_RAW_ASSISTANT');
      const treeReply=page.waitForResponse(r=>r.url().endsWith('/commands/view-switch')&&r.request().method()==='POST');await composer.fill('/view-switch summarize:'+entry.id);await page.getByRole('button',{name:'Send',exact:true}).click();expect(await(await treeReply).json()).toEqual({output:'accepted'});await expect(page.locator('.message.assistant')).toHaveCount(0);await expect(page.locator('.message.user')).toContainText('NEW_VIEW_ONLY');await expect(page).toHaveURL(new RegExp('/chat/'+blank+'[?]'));expect(posts).toBe(3);
      const summarized=(await(await page.request.get(`/api/agent/sessions/${blank}/state`)).json()).session;expect(summarized.metadata.branchSummaries.at(-1)).toMatchObject({id:summarized.activeLeafId,parentEntryId:entry.id,summary:'BROWSER_BRANCH_SUMMARY'});
      expect(summarized.metadata.aiHarnessNavigationLabels).toEqual([{entryId:summarized.activeLeafId,label:'<b>BROWSER_TREE_LABEL</b>'}]);
      expect(summarized.activeNavigationLabel).toBe('<b>BROWSER_TREE_LABEL</b>');
      expect((await effects()).filter(value=>value.startsWith('tree-committed:'))).toEqual([`tree-committed:${blank}:${summarized.activeLeafId}`]);
      const label=page.locator('.chat-toolbar small').filter({hasText:'BROWSER_TREE_LABEL'});
      await expect(label).toContainText('<b>BROWSER_TREE_LABEL</b>');await expect(label.locator('b')).toHaveCount(0);
      await page.reload();await expect(label).toContainText('<b>BROWSER_TREE_LABEL</b>');
      expect((await effects()).filter(value=>value==='branch-label')).toEqual(['branch-label']);expect(posts).toBe(3);
      let holdReply!:()=>void,stagedReply!:()=>void;const heldReply=new Promise<void>(r=>holdReply=r),staged=new Promise<void>(r=>stagedReply=r);
      await page.route('**/commands/markdown-off',async route=>{const response=await route.fetch();stagedReply();await heldReply;await route.fulfill({response});},{times:1});
      try{await composer.fill('/markdown-off slow');await page.getByRole('button',{name:'Send',exact:true}).click();await staged;
        const peer=await page.request.post(`/api/agent/sessions/${blank}/commands/view-switch`,{data:{args:'tree:'+currentTree.activeLeafId,acceptTreeNavigation:true}});expect(await peer.json()).toEqual({output:'accepted'});await expect(page.locator('.message.assistant').last()).toContainText('BROWSER_RAW_ASSISTANT');
      }finally{holdReply();}
      await expect(page.getByText('SLOW_DRAFT_SETTLED',{exact:true})).toBeVisible();await expect(composer).toHaveValue('');await expect(page).toHaveTitle(originalTab);expect(posts).toBe(3);
      const beforeFork=(await(await page.request.get(`/api/agent/sessions/${blank}/state`)).json()).session;const fork=await navigateByCommand('fork:'+entry.id);expect(fork).not.toBe(blank);await expect(composer).toHaveValue('NEW_VIEW_ONLY');await expect(page.locator('.message.user')).toHaveCount(0);expect(posts).toBe(3);
      await composer.fill('AMENDED_FORK_INPUT');await page.getByRole('button',{name:'Send',exact:true}).click();await expect(page.locator('.message.assistant').last()).toContainText('BROWSER_RAW_ASSISTANT');const afterFork=(await(await page.request.get(`/api/agent/sessions/${blank}/state`)).json()).session;expect(afterFork.messages).toEqual(beforeFork.messages);expect(posts).toBe(4);return;
    }
    if(wire) {
      const created=await page.request.post('/api/sessions',{data:{cwd:workspace.cwd}});expect(created.status()).toBe(201);
      const saved=await created.json();await page.goto(`/chat/${saved.id}?cwd=${encodeURIComponent(workspace.cwd)}`);let clientModelPosts=0;page.on('request',request=>{if(request.method()==='POST'&&request.url().endsWith('/api/agent/runs'))clientModelPosts++;});
      const modelInput=page.getByLabel('Select the model',{exact:true});await modelInput.click();
      await expect(page.locator('#model-suggestions option[value="gpt-4o"]')).toHaveCount(1);await modelInput.fill('gpt-4o');
      await expect.poll(async()=>{const response=await page.request.get(`/api/agent/sessions/${saved.id}/state`);expect(response.status()).toBe(200);return(await response.json()).session.model;}).toBe('gpt-4o');
      await page.getByRole('textbox',{name:'Message composer',exact:true}).fill('BROWSER_NATIVE_HEADER_INPUT');
      await page.getByRole('button',{name:'Send',exact:true}).click();
      await expect(page.locator('.message.assistant').last()).toContainText('BROWSER_HEADER_RESULT [REDACTED]');
      await expect.poll(async()=>{const response=await page.request.get(`/api/agent/sessions/${saved.id}/state`);expect(response.status()).toBe(200);return(await response.json()).run?.phase;}).toBe('completed');
      expect(clientModelPosts).toBe(1);expect((await effects()).filter(value=>value==='wire-warm')).toHaveLength(1);
      for(const kind of ['wire-headers','wire-transmitted','wire-payload','wire-response','wire-event'])expect((await effects()).filter(value=>value===kind)).toHaveLength(2);
      await expect(page.locator('.message.assistant')).toHaveCount(1);await expect(page.locator('body')).not.toContainText('WARM_NOT_A_MESSAGE');
      expect(await page.locator('body').textContent()).not.toMatch(/BROWSER_ORIGINAL_PRIVATE|BROWSER_NEW_PRIVATE/);
      const persisted=await page.request.get(`/api/sessions/${saved.id}`);expect(persisted.status()).toBe(200);expect(await persisted.text()).not.toMatch(/BROWSER_ORIGINAL_PRIVATE|BROWSER_NEW_PRIVATE/);
      await page.getByRole('textbox',{name:'Message composer',exact:true}).fill('BROWSER_SECOND_INPUT');
      const secondReply=page.waitForResponse(response=>response.url().endsWith('/api/agent/runs')&&response.request().method()==='POST');
      await page.getByRole('button',{name:'Send',exact:true}).click();
      const admission=await secondReply;expect(admission.status()).toBe(202);
      const {run:secondRun}=await admission.json();expect(secondRun).toMatchObject({id:expect.any(String),sessionId:saved.id});
      await expect(page.locator('.message.assistant')).toHaveCount(2);
      // Wait for this accepted run, not the latest run in the full session projection.
      await expect.poll(async()=>{const response=await page.request.get(`/api/agent/runs/${secondRun.id}`);expect(response.status()).toBe(200);return response.json();}).toMatchObject({id:secondRun.id,sessionId:saved.id,phase:'completed'});
      const owned=lifecycle==='wire-compact', compactPath=owned?'commands/owned-compact':'compact';
      const composer=page.getByRole('textbox',{name:'Message composer',exact:true});
      if(owned){
        await composer.fill('/owned-compact');await expect(page.locator('.composer-menu-results')).toContainText('owned-compact');
        const vetoed=page.waitForResponse(response=>response.url().endsWith(`/sessions/${saved.id}/${compactPath}`)&&response.request().method()==='POST');
        await composer.fill('/owned-compact Do not generate');await page.getByRole('button',{name:'Send',exact:true}).click();
        expect((await (await vetoed).json()).output).toBe('preparation-failed');
        expect((await effects()).filter(value=>value.startsWith('manual-veto:'))).toEqual([`manual-veto:${saved.id}`]);
        expect((await effects()).filter(value=>value==='wire-transmitted')).toHaveLength(3);
        await expect(page.getByText('preparation-failed',{exact:true})).toBeVisible();
        await composer.fill('/owned-compact Reject this summary');
        const rejected=page.waitForResponse(response=>response.url().endsWith(`/sessions/${saved.id}/${compactPath}`)&&response.request().method()==='POST');
        await page.getByRole('button',{name:'Send',exact:true}).click();
        expect((await (await rejected).json()).output).toBe('failed');
        expect((await effects()).filter(value=>value.startsWith('manual-failure:'))).toEqual([`manual-failure:${saved.id}:true:Compaction cancelled`]);
        expect((await effects()).filter(value=>value.startsWith('manual-compaction:'))).toEqual([]);
        await expect(page.getByText('failed',{exact:true})).toBeVisible();
      }
      await composer.fill(`/${owned?'owned-compact':'compact'} Preserve facts`);
      const compactReply=page.waitForResponse(response=>response.url().endsWith(`/sessions/${saved.id}/${compactPath}`)&&response.request().method()==='POST');
      await page.getByRole('button',{name:'Send',exact:true}).click();const compact=await compactReply;
      expect(compact.status()).toBe(200);
      expect((await effects()).filter(value=>value.startsWith('manual-compaction:'))).toEqual([`manual-compaction:${saved.id}`]);
      if(owned){expect(compact.request().postDataJSON()).toMatchObject({acceptCommandCompaction:true});await expect(page.getByText('accepted',{exact:true})).toBeVisible();}
      expect(clientModelPosts).toBe(2);for(const kind of ['wire-payload','wire-headers','wire-response','wire-transmitted'])expect((await effects()).filter(value=>value===kind)).toHaveLength(4);expect((await effects()).filter(value=>value==='wire-event')).toHaveLength(3);
      const compacted=await page.request.get(`/api/sessions/${saved.id}`);expect(compacted.status()).toBe(200);const stored=await compacted.text();expect(stored).toContain(owned?'BROWSER_PREPARED_SUMMARY':'BROWSER_AUX_SUMMARY [REDACTED]');expect(stored).not.toMatch(/BROWSER_ORIGINAL_PRIVATE|BROWSER_NEW_PRIVATE/);expect(await page.locator('body').textContent()).not.toMatch(/BROWSER_ORIGINAL_PRIVATE|BROWSER_NEW_PRIVATE/);
      await expect(page.locator('.message script')).toHaveCount(0);expect(await page.evaluate(()=>(window as unknown as {headerExecuted?:boolean}).headerExecuted)).toBeUndefined();return;
    }
    if(lifecycle==='host-control') {
      const created=await page.request.post('/api/sessions',{data:{cwd:workspace.cwd}});expect(created.status()).toBe(201);
      const saved=await created.json();await page.goto(`/chat/${saved.id}?cwd=${encodeURIComponent(workspace.cwd)}`);
      await expect(page.getByRole('textbox',{name:'Message composer',exact:true})).toBeVisible();let clientModelPosts=0;
      page.on('request',request=>{if(request.method()==='POST'&&request.url().endsWith('/api/agent/runs'))clientModelPosts++;});
      const invoke=async(name:string)=>{
        const reply=page.waitForResponse(response=>response.url().endsWith('/commands/'+name)&&response.request().method()==='POST');
        await page.getByRole('textbox',{name:'Message composer',exact:true}).fill('/'+name);
        await expect(page.locator('.composer-menu-results')).toContainText(name);await page.getByRole('button',{name:'Send',exact:true}).click();
        const response=await reply;expect(response.status(),await response.text()).toBe(200);expect(JSON.parse((await response.json()).output)).toEqual({status:'accepted'});
        return /\/sessions\/([^/]+)\/commands\//.exec(response.url())![1];
      };
      const inputReply=page.waitForResponse(response=>response.url().endsWith('/api/agent/runs')&&response.request().method()==='POST');
      await page.getByRole('textbox',{name:'Message composer',exact:true}).fill('BROWSER_INPUT_HANDLE');await page.getByRole('button',{name:'Send',exact:true}).click();
      const inputResponse=await inputReply;expect(inputResponse.status()).toBe(200);expect(await inputResponse.json()).toMatchObject({handled:true,session:{id:saved.id,messages:[]}});expect(await effects()).toContain('input-handled');
      await expect(page.getByRole('button',{name:'Send',exact:true})).toBeVisible();await expect(page.locator('.message.user')).toHaveCount(0);await expect(page.locator('.message.assistant')).toHaveCount(0);expect(clientModelPosts).toBe(1);
      const shellReply=page.waitForResponse(response=>response.url().endsWith('/api/agent/commands')&&response.request().method()==='POST');
      await page.getByRole('textbox',{name:'Message composer',exact:true}).fill('!!native-shell-probe');await page.getByRole('button',{name:'Send',exact:true}).click();
      expect((await shellReply).status()).toBe(202);await expect(page.locator('.command-run')).toContainText('BROWSER_NATIVE_SHELL');await expect(page.locator('.command-run')).toContainText('exit 0');
      expect(await readFile(marker+'.shell','utf8')).toBe('BROWSER_NODE_OPERATION');expect(await effects()).toContain('shell');expect(clientModelPosts).toBe(1);
      expect(await page.evaluate(()=>(window as unknown as {shellExecuted?:boolean}).shellExecuted)).toBeUndefined();
      const id=await invoke('host-quiet'),state=async()=>{const response=await page.request.get(`/api/agent/sessions/${id}/state`);expect(response.status()).toBe(200);return response.json();};
      expect((await state()).run).toBeUndefined();expect((await state()).session.messages).toEqual([]);
      const visible=page.locator('.extension-custom-message');await expect(visible).toHaveText('Display HOST_BROWSER_QUIET <b>literal</b>');await page.reload();await expect(visible).toHaveText('Display HOST_BROWSER_QUIET <b>literal</b>');expect((await effects()).filter(v=>v==='custom-visible-rendered')).toHaveLength(1);await expect(visible.locator('b')).toHaveCount(0);expect(clientModelPosts).toBe(1);
      expect(await invoke('quiet-display-off')).toBe(id);await expect(visible).toHaveText('HOST_BROWSER_QUIET <b>literal</b>');expect((await effects()).filter(v=>v==='custom-visible-rendered')).toHaveLength(1);
      await expect(readFile(peerLog)).rejects.toMatchObject({code:'ENOENT'});expect(await invoke('host-refresh')).toBe(id);expect(await readFile(peerLog,'utf8')).toContain('tools/list');expect(clientModelPosts).toBe(1);
      await page.getByLabel('Select the model',{exact:true}).click();await expect.poll(()=>page.locator('#model-suggestions option').count()).toBeGreaterThan(0);
      expect(await invoke('host-activity')).toBe(id);expect(await effects()).toContain('idle-wait');expect(await effects()).toContain('catalogue-read');expect(await effects()).toContain('context-read');expect(clientModelPosts).toBe(1);
      expect(await effects()).not.toContain('account-projected');expect(await invoke('host-select')).toBe(id);expect((await effects()).filter(value=>value==='account-projected')).toHaveLength(1);await expect(page.getByLabel('Select the model',{exact:true})).toHaveValue('mock-model');
      expect((await state()).run).toBeUndefined();expect((await state()).session.messages).toEqual([]);
      expect(await invoke('host-user')).toBe(id);expect(await effects()).toContain('busy-wait-settled');await expect.poll(async()=>(await state()).run?.phase).toBe('completed');
      await expect(page.locator('.message.assistant')).toHaveCount(1);await expect(page.locator('.message.assistant').last()).toContainText('[Mock AI Response]');
      await expect(page.locator('.message.user').last()).toContainText('HOST_BROWSER_USER');
      const first=await state();expect(first.run.model).toBe('mock-model');expect(first.session.model).toBe('mock-model');expect(first.session.messages.filter((message:{role:string})=>message.role==='user')).toHaveLength(1);
      expect(await invoke('host-custom')).toBe(id);await expect.poll(async()=>{const current=await state();return current.run?.id!==first.run.id&&current.run?.phase==='completed';}).toBe(true);
      await expect(page.locator('.message.assistant')).toHaveCount(2);expect((await state()).session.messages.filter((message:{role:string})=>message.role==='user')).toHaveLength(1);
      expect(await effects()).toContain('rich-image-omitted');expect(clientModelPosts).toBe(1);await expect(page.locator('.message script')).toHaveCount(0);expect(await page.evaluate(()=>Boolean((window as any).hostControlExecuted))).toBe(false);
      await expect(page.locator('.extension-custom-message').filter({hasText:'HOST_BROWSER_CUSTOM'})).toHaveCount(0);
      expect(JSON.stringify(await state())).not.toMatch(/HOST_BROWSER_CUSTOM|BROWSER_JOURNAL_DETAILS/);
      await page.reload();await expect(page.locator('.message.assistant')).toHaveCount(2);await expect(page.locator('.extension-custom-message').filter({hasText:'HOST_BROWSER_CUSTOM'})).toHaveCount(0);await expect(page.getByLabel('Select the model',{exact:true})).toHaveValue('mock-model');
      expect(await invoke('provider-on')).toBe(id);const metadataCalls=(await effects()).filter(value=>value==='provider-metadata').length;expect(metadataCalls).toBe(1);
      const modelInput=page.getByLabel('Select the model',{exact:true});await modelInput.click();await expect(page.locator('#model-suggestions option[value="browser-overlay-model"]')).toHaveCount(1);expect((await effects()).filter(value=>value==='provider-metadata')).toHaveLength(metadataCalls);
      const selectionReceipt='selected-model:'+id+':browser-overlay-model';expect(await effects()).not.toContain(selectionReceipt);
      await modelInput.fill('browser-overlay-model');await expect.poll(async()=>(await state()).session.model).toBe('browser-overlay-model');
      await expect.poll(async()=>(await effects()).filter(value=>value===selectionReceipt).length).toBe(1);
      await page.getByRole('textbox',{name:'Message composer',exact:true}).fill('BROWSER_PROVIDER_INPUT');await page.getByRole('button',{name:'Send',exact:true}).click();await expect(page.locator('.message.assistant')).toHaveCount(3);await expect(page.locator('.message.assistant').last()).toContainText('BROWSER_NATIVE_PROVIDER');await expect.poll(async()=>(await state()).run?.phase).toBe('completed');expect(await effects()).toContain('provider-physical');expect((await effects()).filter(value=>value===selectionReceipt)).toHaveLength(1);expect(clientModelPosts).toBe(2);
      expect((await effects()).filter(value=>value==='account-projected')).toHaveLength(1);expect(JSON.stringify(await state())).not.toContain('BROWSER_ACCOUNT_PRIVATE');await expect(page.locator('body')).not.toContainText('BROWSER_ACCOUNT_PRIVATE');
      await expect(page.locator('.message script')).toHaveCount(0);expect(await page.evaluate(()=>(window as unknown as {providerExecuted?:boolean}).providerExecuted)).toBeUndefined();
      expect(await invoke('provider-off')).toBe(id);expect(await effects()).toContain('provider-restored');await modelInput.click();await expect(page.locator('#model-suggestions option[value="browser-overlay-model"]')).toHaveCount(0);await modelInput.fill('mock-model');await expect.poll(async()=>(await state()).session.model).toBe('mock-model');return;
    }
    const toggleScope=async(scope:'global'|'project',enabled:boolean)=>{
        const group=(await showPluginPackages(page)).getByRole('group',{name:scope==='global'?'Global':'Project',exact:true});
        const pending=page.waitForResponse(response=>response.url().endsWith('/api/plugins/enabled')&&response.request().method()==='PATCH');
        await group.getByRole('button',{name:`${enabled?'Enable':'Disable'} all (1)`,exact:true}).click();
        const response=await pending;expect(response.status()).toBe(200);
        expect(response.request().postDataJSON().changes).toEqual([{key:scope==='global'?globalKey:packageKey,scope,enabled}]);
        const result=await response.json();expect(result).toMatchObject({reloadRequired:true,outcomes:[{state:'changed'}]});
        for(const [kind,key] of [['global',globalKey],['project',packageKey]] as const) expect(result.catalog.packages.find((pkg:{key:string})=>pkg.key===key).resourceFilters).toEqual(scopeFilters[kind]);
        await expect(section.getByText('Executable extension changes are pending.',{exact:false})).toBeVisible();
    };
    if(lifecycle==='scope-mask') {
      expect(await effects()).toEqual([]);await runProof(false);
      await page.getByRole('button',{name:'Settings',exact:true}).click();await toggleScope('project',false);
      await reloadFromSettings();expect(await effects()).toEqual(['import','factory']);
      await runProof(true); // Filtered global code resumes after the project is disabled.
      await page.getByRole('button',{name:'Settings',exact:true}).click();await selectPluginPackage(page,'project','browser-execution-proof');
      await section.getByRole('article',{name:'browser-execution-proof',exact:true}).getByRole('checkbox').check();
      await expect(section.getByText('Executable extension changes are pending.',{exact:false})).toBeVisible();
      await reloadFromSettings(false);await expect(section.getByText('Executable extension changes are pending.',{exact:false})).toHaveCount(0);
      await closeSettings(page);
    } else if(bulkGlobal) {
      // Retirement and recovery each own a fresh admitted read window. Both keep
      // their existing-session generation/history checks and the real limiter.
      if(bulkRecovery) {
        expect(await effects()).toEqual([]);await runProof(false);
        await page.getByRole('button',{name:'Settings',exact:true}).click();await toggleScope('global',true);
        const beforeRecovery=await effects();await reloadFromSettings(false);
        expect(await effects()).toEqual([...beforeRecovery,'import','factory']);
        await expect(section.getByText('Executable extension changes are pending.',{exact:false})).toHaveCount(0);
        await toggleScope('global',false);
        await reloadFromSettings();
      } else {
        expect(await effects()).toEqual(['import','factory']);await runProof(true);
        await page.getByRole('button',{name:'Settings',exact:true}).click();await toggleScope('global',false);await closeSettings(page);
        await expect(page.locator('.extension-widgets pre')).toContainText('BROWSER_PACKAGE_ACTIVE'); // Bulk metadata alone does not withdraw the admitted widget.
        await page.getByRole('button',{name:'Settings',exact:true}).click();await selectSettingsCategory(page,'plugins');
        await reloadFromSettings();
      }
    } else {
    expect(await effects()).toEqual(['import','factory']);
    const updatedSource = source.replace('NATIVE-EXTENSION-ANSWER','UPDATED-EXTENSION-ANSWER');
    if (lifecycle !== 'disable') await writeFile(extension,updatedSource);
    await runProof(true); // Even edited local bytes do not change the admitted generation by themselves.
    const card = section.getByRole('article', {name:'browser-execution-proof',exact:true});
    if (lifecycle === 'disable') {
      await page.getByRole('button', {name:'Settings',exact:true}).click();
      await selectPluginPackage(page,'project','browser-execution-proof');
      await card.getByRole('checkbox').uncheck();
      await expect(card.getByRole('checkbox')).toBeEnabled();
      await expect(card.getByRole('checkbox')).not.toBeChecked();
      await closeSettings(page);
      await runProof(true); // Catalogue disable alone must not pretend to unload code.
      await page.getByRole('button', {name:'Settings',exact:true}).click();
      await selectPluginPackage(page,'project','browser-execution-proof');
      await reloadFromSettings();
    } else {
      await page.getByRole('button', {name:'Settings',exact:true}).click();
      await selectSettingsCategory(page,'plugins');
      await reloadFromSettings(false);
      expect(await effects()).toEqual(['import','factory','import','factory']);
      expectedAnswer = 'UPDATED-EXTENSION-ANSWER';
      await selectPluginPackage(page,'project','browser-execution-proof');
      if(lifecycle==='configured') {
        await expect(card.getByRole('checkbox')).toBeDisabled();
        await expect(card.getByRole('button',{name:'Remove',exact:true})).toBeDisabled();
        await expect(card).toContainText(settingsPath);
        await writeDeclarations([]);
      } else {
      page.once('dialog',dialog=>dialog.accept());
      const removeReply = page.waitForResponse(response=>response.url().endsWith('/api/plugins') && response.request().method()==='POST' && response.request().postDataJSON().action==='remove');
      await card.getByRole('button',{name:'Remove',exact:true}).click();
      const removed = await removeReply;
      expect(removed.status()).toBe(200);
      expect((await removed.json()).packages.some((item:{key:string})=>item.key===packageKey)).toBe(false);
      packageRemoved = true;
      await expect(card).toHaveCount(0);
      expect(await readFile(extension,'utf8')).toBe(updatedSource);
      }
      await closeSettings(page);
      await runProof(true); // Changed code really executes after reload, even after catalogue removal.
      await page.getByRole('button', {name:'Settings',exact:true}).click();
      await selectSettingsCategory(page,'plugins');
      await reloadFromSettings();
    }
    }
    const retired = await effects();
    await runProof(false);
    expect(await effects()).toEqual(retired);
    await page.reload();
    await expect(page.locator('.message.assistant')).toHaveCount(assistantCount);
    await expect(page.locator('.message.assistant').first()).toContainText(lifecycle==='scope-mask'||bulkRecovery?'[Mock AI Response]':'NATIVE-EXTENSION-ANSWER');
    await expect(page.locator('.message.assistant').last()).toContainText('[Mock AI Response]');
    await expect(page.locator('.extension-widgets')).toHaveCount(0);
    await expect(page.locator('.message.assistant script')).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as {extensionExecuted?:boolean}).extensionExecuted)).toBeUndefined();
  } catch (error) {
    console.error('Package Settings primary failure:', error); throw error;
  } finally {
    try {
      if(lifecycle==='configured') {
        if(savedSettings) await writeFile(settingsPath,savedSettings);else await rm(settingsPath,{force:true});
        await page.request.post('/api/plugins/reload',{data:{cwd:workspace.cwd,projectId:workspace.id}});
      } else if (packageKey || globalKey) {
        if (packageKey && !packageRemoved) await page.request.post('/api/plugins', {data:{action:'remove',scope:'project',key:packageKey,cwd:workspace.cwd,projectId:workspace.id}});
        if(globalKey) await page.request.post('/api/plugins',{data:{action:'remove',scope:'global',key:globalKey,cwd:workspace.cwd,projectId:workspace.id}});
        await page.request.post('/api/plugins/reload', {data:{cwd:workspace.cwd,projectId:workspace.id}});
      }
    } finally { await rm(packageRoot, {recursive:true,force:true}); }
  }
});

test('owned Web command reloads only the addressed session executable',async({page})=>{
  await page.goto('/');
  const workspace=await (await page.request.get('/api/workspaces/default')).json() as {cwd:string;id:string;trusted?:boolean};
  const directory=path.join(workspace.cwd,'.ai-harness','extensions');
  const file=path.join(directory,'browser-session-reload.mjs');
  const marker=path.join(directory,'browser-session-reload-receipts.txt');
  const mcpPeer=path.resolve('packages/core/src/mcp/fixtures/resource-server.mjs');
  const mcpLog=(tag:string)=>path.join(directory,`browser-reload-mcp-${tag}.jsonl`);
  const module=(tag:string)=>`import {MockProvider} from '@ai-harness/core';
  import {appendFile} from 'node:fs/promises';
  export default api=>{
    api.registerProvider('mock',{overlay:true,create:config=>{
      const provider=new MockProvider(config);
      provider.getPublishedModels=()=>[{id:'${tag}-MODEL',name:'Native session model',capabilities:{toolCalls:true,imageInput:false,reasoning:false}}];
      return provider;
    }});
    api.registerMcpServer('${tag.toLowerCase()}',${JSON.stringify({command:process.execPath,args:[mcpPeer],env:{MCP_RICH_TOOL:'yes',MCP_RESOURCE_LOG:mcpLog(tag)}})});
    let activation;
    for(const event of ['session:deactivate','session:activate']) api.on(event,async receipt=>{
      if(event==='session:activate') activation=receipt;
      await appendFile(${JSON.stringify(marker)},['${tag}',event,receipt.sessionId,receipt.reason].join(' ')+'\\n');
    });
    api.before('before:session:branch',async receipt=>{
      if(receipt.operation==='navigate')await appendFile(${JSON.stringify(marker)},['${tag}',receipt.operation,receipt.sourceSessionId,receipt.entryId].join(' ')+'\\n');
    });
    api.registerCommand('browser-session-reload',{description:'Verify isolated reload',handler:async(args,ctx)=>args==='apply'
      ? 'RELOAD_'+(await ctx.hostControl.session.apply({kind:'reload'})).status : args==='activation'
      ? (activation?.reason==='reload' ? 'ACTIVATED_${tag}_'+activation.sessionId : 'NOT_ACTIVATED') : args==='mcp'
      ? 'MCP_${tag}_'+(await ctx.hostControl.refreshMcp()).status : args.startsWith('tree:')
      ? 'TREE_${tag}_'+(await ctx.hostControl.session.apply({kind:'navigate',entryId:args.slice(5)})).status : '${tag}'});
    api.registerCommand('generation-${tag.split('_').at(-1)!.toLowerCase()}',{description:'Generation command',handler:()=> '${tag}'});
  };`;
  const reload=()=>page.request.post('/api/plugins/reload',{data:{cwd:workspace.cwd,projectId:workspace.id}});
  const sessions:string[]=[], leaves:string[]=[];
  await mkdir(directory,{recursive:true});
  try{
    expect((await page.request.post('/api/workspaces/trust',{data:{cwd:workspace.cwd,confirm:true}})).ok()).toBe(true);
    await writeFile(file,module('BROWSER_RELOAD_FIRST'));
    const loaded=await reload();expect(loaded.ok()).toBe(true);expect((await loaded.json()).reload.committed).toBe(true);
    for(const title of ['Reload source','Reload peer']) {
      const created=await page.request.post('/api/sessions',{data:{cwd:workspace.cwd,title}});
      expect(created.status()).toBe(201);const {id}=await created.json();sessions.push(id);
      const seed=await page.request.post(`/api/sessions/${id}/messages`,{data:{role:'user',content:`Keep ${title}`}});
      expect(seed.status()).toBe(201);leaves.push((await seed.json()).id);
      const discarded=await page.request.post(`/api/sessions/${id}/messages`,{data:{role:'assistant',content:`Abandon ${title}`}});
      expect(discarded.status()).toBe(201);
    }
    const visit=async(id:string)=>{
      await page.goto(`/chat/${id}?cwd=${encodeURIComponent(workspace.cwd)}`);
      await expect(page.locator('.workspace-button small')).not.toBeEmpty();
    };
    let modelPosts=0;
    page.on('request',request=>{if(request.method()==='POST'&&request.url().endsWith('/api/agent/runs'))modelPosts++;});
    const command=async(argument:string,output:string)=>{
      const done=page.waitForResponse(reply=>reply.url().endsWith('/commands/browser-session-reload')&&reply.request().method()==='POST');
      await page.getByRole('textbox',{name:'Message composer',exact:true}).fill(`/browser-session-reload ${argument}`);
      await page.getByRole('button',{name:'Send',exact:true}).click();
      const reply=await done;expect(reply.status()).toBe(200);
      expect(await reply.json()).toEqual({output,...(argument==='apply'?{extensionsReloaded:true}:{})});
      await expect(page.getByText(output,{exact:true})).toBeVisible();
    };
    const checkModel=async(tag:string,absent:string)=>{
      await page.getByLabel('Select the model',{exact:true}).click();
      await expect(page.locator(`#model-suggestions option[value="${tag}-MODEL"]`)).toHaveCount(1);
      await expect(page.locator(`#model-suggestions option[value="${absent}-MODEL"]`)).toHaveCount(0);
    };
    await visit(sessions[0]);await command('read','BROWSER_RELOAD_FIRST');
    await writeFile(file,module('BROWSER_RELOAD_SECOND'));
    await command('apply','RELOAD_accepted');
    await expect(page).toHaveURL(new RegExp(`/chat/${sessions[0]}[?]`));
    const composer=page.getByRole('textbox',{name:'Message composer',exact:true});
    const palette=page.getByRole('listbox',{name:'Commands, prompts, and skills'});
    await composer.fill('/generation-');
    await expect(palette).toContainText('/generation-second');
    await expect(palette).not.toContainText('/generation-first');
    await command('read','BROWSER_RELOAD_SECOND');
    await command('activation',`ACTIVATED_BROWSER_RELOAD_SECOND_${sessions[0]}`);
    await checkModel('BROWSER_RELOAD_SECOND','BROWSER_RELOAD_FIRST');
    for(const tag of ['BROWSER_RELOAD_FIRST','BROWSER_RELOAD_SECOND'])await expect(readFile(mcpLog(tag))).rejects.toMatchObject({code:'ENOENT'});
    await command('mcp','MCP_BROWSER_RELOAD_SECOND_accepted');
    expect(await readFile(mcpLog('BROWSER_RELOAD_SECOND'),'utf8')).toContain('tools/list');
    await expect(readFile(mcpLog('BROWSER_RELOAD_FIRST'))).rejects.toMatchObject({code:'ENOENT'});
    await writeFile(file,module('BROWSER_RELOAD_THIRD'));
    await command('apply','RELOAD_cancelled');
    await composer.fill('/generation-');
    await expect(palette).toContainText('/generation-third');
    await expect(palette).not.toContainText('/generation-second');
    await command('read','BROWSER_RELOAD_THIRD');
    await command('activation',`ACTIVATED_BROWSER_RELOAD_THIRD_${sessions[0]}`);
    await checkModel('BROWSER_RELOAD_THIRD','BROWSER_RELOAD_SECOND');
    await command('tree:'+leaves[0],'TREE_BROWSER_RELOAD_THIRD_accepted');
    await expect(page.getByText('Abandon Reload source',{exact:true})).toHaveCount(0);
    await visit(sessions[1]);
    await composer.fill('/generation-');
    await expect(palette).toContainText('/generation-first');
    await expect(palette).not.toContainText('/generation-second');
    await command('read','BROWSER_RELOAD_FIRST');
    await command('activation','NOT_ACTIVATED');
    await checkModel('BROWSER_RELOAD_FIRST','BROWSER_RELOAD_SECOND');
    await command('mcp','MCP_BROWSER_RELOAD_FIRST_accepted');
    expect(await readFile(mcpLog('BROWSER_RELOAD_FIRST'),'utf8')).toContain('tools/list');
    await command('tree:'+leaves[1],'TREE_BROWSER_RELOAD_FIRST_accepted');
    await expect(page.getByText('Abandon Reload peer',{exact:true})).toHaveCount(0);
    await expect(readFile(mcpLog('BROWSER_RELOAD_THIRD'))).rejects.toMatchObject({code:'ENOENT'});
    expect(modelPosts).toBe(0);
    expect((await readFile(marker,'utf8')).trim().split('\n')).toEqual([
      `BROWSER_RELOAD_SECOND session:activate ${sessions[0]} reload`,
      `BROWSER_RELOAD_SECOND session:deactivate ${sessions[0]} reload`,
      `BROWSER_RELOAD_THIRD session:activate ${sessions[0]} reload`,
      `BROWSER_RELOAD_THIRD navigate ${sessions[0]} ${leaves[0]}`,
      `BROWSER_RELOAD_FIRST navigate ${sessions[1]} ${leaves[1]}`,
    ]);
  }finally{
    for(const id of sessions)await page.request.delete(`/api/sessions/${id}`);
    for(const tag of ['BROWSER_RELOAD_FIRST','BROWSER_RELOAD_SECOND','BROWSER_RELOAD_THIRD'])await rm(mcpLog(tag),{force:true});
    await rm(marker,{force:true});await rm(file,{force:true});await reload();
  }
});
