// Audit-only real-server journeys. Assertions verify observations, not product parity.
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {chromium} from '/app/node_modules/playwright/index.mjs';
const f=JSON.parse(await fs.readFile('/audit/evidence/fixture.json','utf8')),native=f.platform==='native';
const batch=process.env.AUDIT_BATCH;assert(batch,'explicit batch required');
const out='/audit/evidence/workflows-'+batch;await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']});
const results={platform:f.platform,browser:browser.version(),steps:[]};
const url=s=>native?`${f.base}/chat/${s.id}?cwd=${encodeURIComponent(s.cwd)}`:`${f.base}/?session=${s.id}`;
const wait=async(read,accept,label,ms=30000)=>{const end=Date.now()+ms;while(Date.now()<end){const v=await read();if(accept(v))return v;await new Promise(r=>setTimeout(r,200));}throw Error('Observation timed out: '+label);};
async function step(name,body){
 if(process.env.AUDIT_CASE&&process.env.AUDIT_CASE!==name)return;
 const row={name,passed:false,errors:[],httpErrors:[]};results.steps.push(row);console.log('START',f.platform,name);
 const context=await browser.newContext({viewport:{width:1440,height:900},locale:'en-US',colorScheme:'light',reducedMotion:'reduce'});
 await context.tracing.start({screenshots:true,snapshots:true});
 await context.route('**/*',route=>{const u=new URL(route.request().url());return ['127.0.0.1','localhost'].includes(u.hostname)||['data:','blob:','about:'].includes(u.protocol)?route.continue():route.abort();});
 await context.addInitScript(platform=>{if(window.top!==window||location.origin==='null')return;if(platform==='native'){localStorage.setItem('ai-harness-locale','en');localStorage.setItem('ai-harness-preferences-v4',JSON.stringify({version:4,theme:'light'}));}else localStorage.setItem('pi-theme','light');},f.platform);
 if(native)assert((await context.request.post(f.base+'/api/auth/login',{data:{token:'audit-synthetic-auth'}})).ok());
 const page=await context.newPage();page.setDefaultTimeout(20000);
 page.on('pageerror',e=>row.errors.push(e.message));page.on('console',message=>{if(['warning','error'].includes(message.type()))(row.console??=[]).push(message.text());});page.on('response',r=>{if(r.status()>=400)row.httpErrors.push({status:r.status(),path:new URL(r.url()).pathname});});
 const api=async(method,route,data,expected)=>{const r=await context.request.fetch(f.base+route,{method,...(data===undefined?{}:{data})});const text=await r.text();let value;try{value=JSON.parse(text);}catch{value=text;}row.httpErrors.push(...(r.status()>=400?[{status:r.status(),path:route,expected:expected===r.status()}]:[]));if(expected!==undefined)assert.equal(r.status(),expected,JSON.stringify(value));else assert(r.ok(),route+' '+r.status()+' '+JSON.stringify(value));return value;};
 const provider=async()=>context.request.get(f.providerBase+'/audit/state').then(r=>r.json());
 const shot=async label=>{await page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});await page.screenshot({path:out+'/'+name+'-'+label+'.png',animations:'disabled'});};
 const open=async(s=f.sessions.main)=>{await page.goto(url(s),{waitUntil:'domcontentloaded',timeout:90000});await page.locator(native?'.input-container textarea':'textarea.chat-input-textarea').first().waitFor({state:'visible'});};
 try{await body({row,context,page,api,provider,shot,open});row.passed=true;}
 catch(e){row.error=String(e.stack??e);row.url=page.url();row.text=await page.locator('body').innerText().catch(()=>'(unavailable)');await page.screenshot({path:out+'/'+name+'-failure.png'}).catch(()=>{});}
 await context.tracing.stop({path:out+'/'+name+'.zip'});await context.close();
 await fs.writeFile('/audit/evidence/workflow-'+batch+'-results.json',JSON.stringify(results,null,2));console.log('END',f.platform,name,row.passed?'OBSERVED':'FAILED',row.error?.split('\n')[0]??'');
}
const catalogue=body=>Array.isArray(body)?body:body.sessions;
const state=async(api,s)=>native?api('GET','/api/agent/sessions/'+s.id+'/state'):api('GET','/api/agent/'+s.id);
const active=value=>native?!!value.run&&!['completed','failed','stopped'].includes(value.run.phase):!!(value.state?.isStreaming||value.state?.isPromptRunning||value.state?.isCompacting);
const run=async(api,s,input)=>native?api('POST','/api/agent/runs',{sessionId:s.id,cwd:s.cwd,provider:'audit-loopback',model:'audit-model',input,toolPreset:'full',autoCompaction:false,maxRetries:0}):api('POST','/api/agent/'+s.id,{type:'prompt',message:input});
const stop=async(api,s,start)=>native?api('POST','/api/agent/runs/'+start.run.id+'/stop',{}):api('POST','/api/agent/'+s.id,{type:'abort'});
await step('catalogue-search-organization',async({row,page,api,shot,open})=>{
 const all=catalogue(await api('GET','/api/sessions?messageLimit=0'));
 row.catalogue=all.map(s=>({id:s.id,title:s.title??s.name,cwd:s.cwd,projectRoot:s.projectRoot,branch:s.branch}));
 row.scopedCount=catalogue(await api('GET','/api/sessions?messageLimit=0&cwd='+encodeURIComponent(f.cwd))).length;
 const query=await api('GET','/api/sessions/search?q='+encodeURIComponent('implementation independent'));
 row.multiTermSearch=query;
 await open();await page.getByRole('heading',{name:'Worktree review',exact:true}).first().waitFor();
 if(native){await page.locator('.session-row').first().hover();await page.getByRole('button',{name:'Conversation actions',exact:true}).first().click();}
 else {const session=page.locator(`[data-row-key="session:group:${f.sessions.main.id}"]`);await session.hover();await session.getByRole('button',{name:'More actions',exact:true}).click();}
 await shot('session-menu');await page.keyboard.press('Escape');
 const dir=native?f.root+'/data/sessions':f.agent+'/sessions/audit';
 const hashes=async()=>Object.fromEntries(await Promise.all((await fs.readdir(dir)).filter(n=>n.endsWith('.jsonl')).map(async n=>[n,createHash('sha256').update(await fs.readFile(dir+'/'+n)).digest('hex')])));
 const before=await hashes();
 if(native){let v=await api('GET','/api/sessions/ui-state');let changed=await api('POST','/api/sessions/ui-state',{revision:v.revision,change:{kind:'families',ids:[f.sessions.main.id],pinned:true}});changed=await api('POST','/api/sessions/ui-state',{revision:changed.state.revision,change:{kind:'families',ids:[f.sessions.main.id],archived:true}});row.afterArchive=changed.state.families.find(x=>x.id===f.sessions.main.id);await api('POST','/api/sessions/ui-state',{revision:changed.state.revision,change:{kind:'families',ids:[f.sessions.main.id],pinned:false,archived:false}});}
 else{await api('POST','/api/sessions/ui-state',{action:'set',ids:[f.sessions.main.id],pinned:true});const changed=await api('POST','/api/sessions/ui-state',{action:'set',ids:[f.sessions.main.id],archived:true});row.afterArchive=changed.sessions?.[f.sessions.main.id]??changed;await api('POST','/api/sessions/ui-state',{action:'set',ids:[f.sessions.main.id],archived:false});await api('POST','/api/sessions/ui-state',{action:'set',ids:[f.sessions.main.id],pinned:false});}
 row.organizationJournalUnchanged=JSON.stringify(before)===JSON.stringify(await hashes());assert(row.organizationJournalUnchanged);
});
await step('checkout-draft-handoff',async({row,page,shot,open})=>{
 await open();await page.getByRole('button',{name:native?'New chat':'New',exact:true}).click();
 const input=()=>page.locator(native?'.input-container textarea':'textarea.chat-input-textarea').first();await input().fill('Carry this unsent review draft');
 const image=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j1ioAAAAASUVORK5CYII=','base64');
 await page.locator(native?'.input-container input[type=file]':'fieldset.chat-input-shell input[type=file]').setInputFiles({name:'audit.png',mimeType:'image/png',buffer:image});
 row.beforeDraft=await input().inputValue();row.beforeImages=await page.locator('img[src^="data:"],img[src^="blob:"]').count();
 if(native)await page.getByRole('combobox',{name:'Git worktree',exact:true}).selectOption(f.sessions.a.cwd);
 else{await page.locator('.new-session-context .project-picker-button').last().click();await page.getByRole('menuitemradio',{name:/feature\/a/}).click();}
 await wait(()=>page.url(),u=>u.includes(encodeURIComponent(f.sessions.a.cwd))||u.includes(f.sessions.a.cwd),'checkout URL');
 await input().waitFor({state:'visible'});row.afterDraft=await input().inputValue();row.afterImages=await page.locator('img[src^="data:"],img[src^="blob:"]').count();row.draftCarried=row.beforeDraft===row.afterDraft;row.url=page.url();await shot('selected-a');
});
await step('parallel-runs-targeted-stop',async({row,page,api,provider,shot,open})=>{
 let startA,startB,pendingA,pendingB;
 try{
  pendingA=run(api,f.sessions.a,'AUDIT_WAIT_A');pendingA.catch(()=>{});await wait(provider,v=>v.waiting.includes('AUDIT_WAIT_A'),'A physical request');
  pendingB=run(api,f.sessions.b,'AUDIT_WAIT_B');pendingB.catch(()=>{});await wait(provider,v=>v.waiting.includes('AUDIT_WAIT_B'),'B physical request');
  if(native){startA=await pendingA;startB=await pendingB;}
  await open(f.sessions.a);await page.getByText('Audit running AUDIT_WAIT_A.',{exact:false}).first().waitFor();await shot('both-running');
  row.before={a:await state(api,f.sessions.a),b:await state(api,f.sessions.b)};
  assert(active(row.before.a)&&active(row.before.b));row.stopB=await stop(api,f.sessions.b,startB);
  row.afterB=await wait(()=>state(api,f.sessions.b),s=>!active(s),'B settled');row.aAfterStopB=await state(api,f.sessions.a);assert(active(row.aAfterStopB));
  await contextRelease('AUDIT_WAIT_A');if(!native){await pendingA;await pendingB;}
  row.aSettled=await wait(()=>state(api,f.sessions.a),s=>!active(s),'A settled');row.provider=await provider();
  assert.equal(row.provider.records.filter(x=>x.marker==='AUDIT_WAIT_A').length,1);assert.equal(row.provider.records.filter(x=>x.marker==='AUDIT_WAIT_B').length,1);
 }finally{await contextRelease('AUDIT_WAIT_A');await contextRelease('AUDIT_WAIT_B');}
 function contextRelease(marker){return fetch(f.providerBase+'/audit/release?marker='+marker);}
});
await step('side-chat-draft-restoration',async({row,page,api,provider,shot,open})=>{
 await open();const input=page.locator(native?'.input-container textarea':'textarea.chat-input-textarea').first();
 const before=(await provider()).records.length;
 await input.fill('/side What should be reviewed independently?');await page.getByRole('button',{name:'Send',exact:true}).click();
 if(native){const panel=page.locator('.side-chat-panel');await panel.waitFor();const sideInput=panel.getByRole('textbox',{name:'Side chat message'});await sideInput.waitFor();row.initialDraft=await sideInput.inputValue();row.initialPromptAutoSent=(await provider()).records.length>before;await panel.getByRole('button',{name:'Send',exact:true}).click();await panel.getByText('The implementation is ready for an independent review.',{exact:false}).first().waitFor();await sideInput.fill('Keep this unsent side draft');row.sideId=(await api('GET','/api/sessions/'+f.sessions.main.id+'/side-chats'))[0].id;}
 else{await page.getByRole('tab',{name:/Side chat/}).waitFor();await wait(provider,v=>v.records.length>before,'side request');row.initialPromptAutoSent=true;const sideInput=page.locator('textarea.chat-input-textarea').last();await sideInput.fill('Keep this unsent side draft');}
 await shot('side-pane');await open(f.sessions.b);await open(f.sessions.main);
 if(native){await page.getByRole('button',{name:'Side chats',exact:true}).click();row.restoredDraft=await page.locator('.side-chat-panel textarea').inputValue();}
 else{await page.getByRole('tab',{name:/Side chat/}).waitFor();row.restoredDraft=await page.locator('textarea.chat-input-textarea').last().inputValue();}
 row.draftRestored=row.restoredDraft==='Keep this unsent side draft';await shot('returned');
});
await step('plugin-tool-questionnaire',async({row,page,provider,shot,open})=>{
 await open();const input=page.locator(native?'.input-container textarea':'textarea.chat-input-textarea').first();const before=(await provider()).records.length;
 await input.fill('AUDIT_ASK Ask the synthetic review question.');await page.getByRole('button',{name:'Send',exact:true}).click();
 if(native){const dialog=page.getByRole('dialog',{name:'Audit choice',exact:true});await dialog.waitFor();await shot('waiting');await dialog.getByRole('button',{name:'Confirm',exact:true}).click();}
 else{const approve=page.locator('iframe[data-web-card="audit_question"]').last().contentFrame().getByRole('button',{name:'Approve audit review',exact:true});await approve.waitFor();row.frames=await page.locator('iframe').evaluateAll(nodes=>nodes.map(n=>({sandbox:n.getAttribute('sandbox'),title:n.title})));await shot('waiting');await approve.click();}
 await wait(provider,v=>v.records.length>=before+2,'new physical question continuation');await page.getByText('Audit questionnaire completed.',{exact:false}).first().waitFor();row.calls=(await provider()).records.slice(before);assert.equal(row.calls.length,2);assert(row.calls[1].toolResult);assert(row.calls[0].tools.includes('audit_question'));await shot('answered');
});
await step('plugin-custom-panel',async({row,page,api,provider,shot,open})=>{
 await open();const input=page.locator(native?'.input-container textarea':'textarea.chat-input-textarea').first();const before=(await provider()).records.length;
 await input.fill('/audit-panel');await page.getByRole('button',{name:'Send',exact:true}).click();
 if(native){const dialog=page.getByRole('dialog',{name:'Audit interactive panel',exact:true});await dialog.waitFor();await dialog.getByRole('textbox',{name:'Audit interactive panel',exact:true}).press('j');await dialog.getByText('Counter: 1',{exact:false}).waitFor();row.hostKind='blocking headless terminal component';row.frames=await page.locator('iframe').count();await shot('counter');await dialog.getByRole('textbox',{name:'Audit interactive panel',exact:true}).press('Enter');await dialog.waitFor({state:'hidden'});}
 else{const frame=page.frameLocator('iframe:not([data-web-card="audit_question"])');const add=frame.getByRole('button',{name:'Increment audit counter',exact:true});await add.waitFor();await add.click();await frame.getByText('Counter: 1',{exact:true}).waitFor();row.hostKind='nonblocking custom Web module in shared panel';row.isolation=await frame.locator('body').evaluate(()=>{const probe=fn=>{try{fn();return 'allowed';}catch(e){return e.name;}};return{parentDOM:probe(()=>window.parent.document.body),cookie:probe(()=>document.cookie),csp:document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.content};});await shot('counter');
  const pending=run(api,f.sessions.main,'AUDIT_WAIT_PANEL');pending.catch(()=>{});await wait(provider,v=>v.waiting.includes('AUDIT_WAIT_PANEL'),'run beside custom panel');await stop(api,f.sessions.main);await pending;await frame.getByText('Counter: 1',{exact:true}).waitFor();row.panelSurvivesRunStop=true;await shot('after-stop');await frame.getByRole('button',{name:'Complete audit UI',exact:true}).click();await add.waitFor({state:'hidden'});
 }
 row.providerCalls=(await provider()).records.length-before;if(native)assert.equal(row.providerCalls,0);
});
await step('disposable-worktree-lifecycle',async({row,page,api,shot,open})=>{
 const route=native?'/api/workspaces/worktrees':'/api/worktrees';const created=await api('POST',route,native?{cwd:f.cwd,path:f.root+'/project-worktrees/audit-remove',branch:'audit/remove',createBranch:true}:{cwd:f.cwd,branch:'audit/remove'});
 const target=native?created.cwd:created.path;row.created={cwd:target};assert(target.startsWith(f.root+'/'));
 await fs.writeFile(target+'/audit-dirty.txt','Synthetic uncommitted content\n');
 row.dirtyRefusal=await api('DELETE',route,{cwd:f.cwd,path:target,...(native?{confirm:true}:{})},409);
 row.removed=await api('DELETE',route,{cwd:f.cwd,path:target,force:true,...(native?{confirm:true}:{})});
 row.branchPreserved=execFileSync('git',['-C',f.cwd,'branch','--list','audit/remove'],{encoding:'utf8'}).includes('audit/remove');assert(row.branchPreserved);
 row.worktrees=await api('GET',route+'?cwd='+encodeURIComponent(f.cwd));await open();
 if(native)await page.getByRole('button',{name:'Create a worktree',exact:true}).click();else await page.locator('#session-sidebar-panel-files .project-picker-button').last().click();
 await shot('worktree-menu');
});
await step('settings-surface-inventory',async({row,page,shot,open})=>{
 await open();await page.getByRole('button',{name:'Settings',exact:true}).click();const dialog=page.getByRole('dialog',{name:'Settings',exact:true});await dialog.waitFor();row.categories=[];
 for(const name of native?['General','Models','Skills','Tools','Plugins','Child agents','MCP']:['General','Models','Skills','Sub-agents','Plugins','MCP']){
  if(native)await dialog.locator('.settings-categories').getByRole('link',{name,exact:true}).click();else await dialog.locator('.settings-section-tabs').getByRole('button',{name,exact:true}).click();
  await page.evaluate(async()=>{await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
  row.categories.push({name,text:await dialog.innerText()});await shot(name.toLowerCase().replaceAll(/[^a-z]+/g,'-'));
 }
});
await step('reconnect-without-stop',async({row,page,api,provider,shot,open})=>{
 const s=f.sessions.b;let started,pending;row.initialRequests=(await provider()).records.filter(r=>r.marker==='AUDIT_WAIT_RECONNECT').length;
 try{
  pending=run(api,s,'AUDIT_WAIT_RECONNECT');pending.catch(()=>{});await wait(provider,v=>v.waiting.includes('AUDIT_WAIT_RECONNECT'),'physical reconnect stream');if(native)started=await pending;
  await open(s);await page.getByText('Audit running AUDIT_WAIT_RECONNECT.',{exact:false}).first().waitFor();await page.reload({waitUntil:'domcontentloaded'});
  await page.getByText('Audit running AUDIT_WAIT_RECONNECT.',{exact:false}).first().waitFor();row.activeAfterReload=active(await state(api,s));assert(row.activeAfterReload);
  await page.goto('about:blank');row.activeAfterLeaving=active(await state(api,s));assert(row.activeAfterLeaving);
  await open(s);await page.getByText('Audit running AUDIT_WAIT_RECONNECT.',{exact:false}).first().waitFor();row.physicalRequests=(await provider()).records.filter(r=>r.marker==='AUDIT_WAIT_RECONNECT').length-row.initialRequests;assert.equal(row.physicalRequests,1);await shot('reattached');
  await page.getByRole('button',{name:native?'Stop model':'Stop',exact:true}).click();row.final=await wait(()=>state(api,s),v=>!active(v),'explicit Stop');if(!native)await pending;
 }finally{await fetch(f.providerBase+'/audit/release?marker=AUDIT_WAIT_RECONNECT');}
});
await step('removed-checkout-history',async({row,page,api,shot})=>{
 const route=native?'/api/workspaces/worktrees':'/api/worktrees';const created=await api('POST',route,native?{cwd:f.cwd,path:f.root+'/project-worktrees/audit-history',branch:'audit/history',createBranch:true}:{cwd:f.cwd,branch:'audit/history'});
 const cwd=native?created.cwd:created.path;assert(cwd.startsWith(f.root+'/'));row.cwd=cwd;
 let s;
 if(native){await api('POST','/api/workspaces/trust',{cwd,confirm:true});const v=await api('POST','/api/sessions',{cwd,title:'Removed checkout history'},201);s={id:v.id,cwd};const start=await run(api,s,'Review this disposable checkout before removal.');row.run=start.run;await wait(()=>state(api,s),v=>!active(v),'history response');}
 else{const v=await api('POST','/api/agent/new',{cwd,type:'prompt',message:'Review this disposable checkout before removal.',provider:'audit-loopback',modelId:'audit-model'});s={id:v.sessionId,cwd};}
 row.session=s;row.removal=await api('DELETE',route,{cwd:f.cwd,path:cwd,...(native?{confirm:true}:{})});
 row.catalogueRetainsSession=catalogue(await api('GET','/api/sessions?messageLimit=0')).some(v=>v.id===s.id);assert(row.catalogueRetainsSession);
 row.persisted=await api('GET','/api/sessions/'+s.id);await page.goto(url(s),{waitUntil:'domcontentloaded'});
 await wait(()=>page.locator('body').innerText(),v=>v.includes('The implementation is ready for an independent review.')||/unavailable|missing|no longer|not found/i.test(v),'removed checkout presentation');
 row.text=await page.locator('body').innerText();row.historyReadable=row.text.includes('The implementation is ready for an independent review.');row.url=page.url();await shot('read-only-or-recovery');
});
await step('plugin-status-widget',async({row,page,provider,shot,open})=>{
 await open();const before=(await provider()).records.length;
 if(!native){await page.locator('textarea.chat-input-textarea').first().fill('/audit-note');await page.getByRole('button',{name:'Send',exact:true}).click();await page.getByRole('button',{name:/audit-widget/}).click();await page.getByText('Audit plugin widget ready',{exact:true}).waitFor();await page.getByText('Audit native custom message',{exact:false}).first().waitFor();}
 else{await page.locator('.extension-widgets summary').filter({hasText:'audit-status'}).click();await page.getByText('Audit native plugin ready',{exact:true}).waitFor();}
 row.text=await page.locator('body').innerText();row.tuiCustomRendererVisible=row.text.includes('Audit custom renderer:');row.providerCalls=(await provider()).records.length-before;assert.equal(row.providerCalls,0);await shot('widget');
});
if(!native)await step('plugin-floating-command',async({row,page,provider,shot,open})=>{
 await open();const before=(await provider()).records.length;const input=page.locator('textarea.chat-input-textarea').first();await input.fill('/audit-panel float');await page.getByRole('button',{name:'Send',exact:true}).click();
 const frame=page.frameLocator('iframe:not([data-web-card="audit_question"])');await frame.getByRole('button',{name:'Increment audit counter',exact:true}).click();await frame.getByText('Counter: 1',{exact:true}).waitFor();row.hasStop=await page.getByRole('button',{name:'Stop',exact:true}).isVisible();assert(row.hasStop);await shot('floating');
 await page.getByRole('button',{name:'Stop',exact:true}).click();await frame.getByRole('button',{name:'Complete audit UI',exact:true}).waitFor({state:'hidden'});row.providerCalls=(await provider()).records.length-before;assert.equal(row.providerCalls,0);
});
await browser.close();console.log('AUDIT_WORKFLOWS_COMPLETE',f.platform,results.steps.filter(s=>s.passed).length+'/'+results.steps.length);if(results.steps.some(s=>!s.passed))process.exitCode=1;
