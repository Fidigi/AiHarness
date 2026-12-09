// Audit observation driver; no response mocks and no existing baseline updates.
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {chromium} from '/app/node_modules/playwright/index.mjs';
const f=JSON.parse(await fs.readFile('/audit/evidence/fixture.json','utf8'));
const plan=JSON.parse(await fs.readFile('/audit/scripts/plan.json','utf8'));
const batch=process.env.AUDIT_BATCH;assert(batch,'explicit collection batch required');
const out='/audit/evidence/captures-'+batch;await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']});
const result={platform:f.platform,browser:browser.version(),profiles:plan.profiles,observations:[]};
const routeFor=id=>f.platform==='native'?`${f.base}/chat/${id}?cwd=${encodeURIComponent(f.cwd)}`:`${f.base}/?session=${id}`;
for(const profile of plan.profiles.filter(p=>!process.env.AUDIT_PROFILE||p.name===process.env.AUDIT_PROFILE))for(const state of plan.pairedCaptureStates.filter(s=>!process.env.AUDIT_STATE||s===process.env.AUDIT_STATE)){
 console.log('START',f.platform,profile.name,state);
 const key=profile.name+'-'+state,record={key,profile:profile.name,state,passed:false,errors:[],httpErrors:[],blockedExternal:[]};result.observations.push(record);
 const context=await browser.newContext({viewport:{width:profile.width,height:profile.height},locale:'en-US',colorScheme:profile.scheme,isMobile:profile.width<500,hasTouch:profile.width<500,reducedMotion:'reduce'});
 await context.tracing.start({screenshots:true,snapshots:true});
 await context.route('**/*',route=>{const u=new URL(route.request().url());if(['127.0.0.1','localhost'].includes(u.hostname)||['data:','blob:','about:'].includes(u.protocol))return route.continue();record.blockedExternal.push(u.origin+u.pathname);return route.abort();});
 await context.addInitScript(({platform,scheme})=>{if(platform==='native'){localStorage.setItem('ai-harness-locale','en');localStorage.setItem('ai-harness-preferences-v4',JSON.stringify({version:4,theme:scheme}));}else{localStorage.setItem('pi-theme',scheme);}}, {platform:f.platform,scheme:profile.scheme});
 if(f.platform==='native'){const r=await context.request.post(f.base+'/api/auth/login',{data:{token:'audit-synthetic-auth'}});assert(r.ok(),'Synthetic login');}
 const page=await context.newPage();page.setDefaultTimeout(20000);
 page.on('pageerror',error=>record.errors.push(error.message));page.on('response',r=>{if(r.status()>=400)record.httpErrors.push({status:r.status(),path:new URL(r.url()).pathname});});
 const showNav=async()=>{const toggle=page.getByRole('button',{name:f.platform==='native'?'Toggle navigation':'Show sidebar',exact:true});if(await toggle.isVisible())await toggle.click();};
 try{
  await page.goto(routeFor(f.sessions.main.id),{waitUntil:'domcontentloaded',timeout:90000});
  await page.locator('textarea').first().waitFor({state:'visible'});
  await page.getByRole('heading',{name:'Worktree review',exact:true}).first().waitFor({state:'visible'});
  assert(await page.evaluate(()=>navigator.onLine),'Runtime must be online; network isolation must not force offline UI');
  if(state==='empty-composer'){
   if(profile.width<500)await showNav();
   await page.getByRole('button',{name:f.platform==='native'?'New chat':'New',exact:true}).click();
   await page.locator('textarea').first().waitFor({state:'visible'});await page.locator('textarea').first().fill('Unsent review question');
  }else if(state==='settings'){
   if(profile.width<500)await showNav();
   await page.getByRole('button',{name:'Settings',exact:true}).click();
   await page.getByRole('dialog',{name:'Settings',exact:true}).waitFor();
  }else if(state==='files'){
   if(f.platform==='native'){
    if(profile.width<500)await page.getByRole('button',{name:'Workspace explorer',exact:true}).click();
    await page.locator('.workspace-explorer').getByRole('button',{name:'README.md',exact:true}).click();
   }else await page.getByRole('link',{name:'README.md',exact:true}).first().click();
   const viewer=f.platform==='native'?page.locator('.file-viewer'):page.getByRole('tab',{name:'README.md',exact:true});
   await viewer.waitFor({state:'visible'});
   await page.getByText('Synthetic project for the Pi Web comparison.',{exact:false}).last().waitFor({state:'visible'});
  }
  await page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
  record.metrics=await page.evaluate(()=>{
   const measure=selector=>{const n=[...document.querySelectorAll(selector)].find(e=>e.getBoundingClientRect().width&&e.getBoundingClientRect().height);if(!n)return null;const r=n.getBoundingClientRect(),s=getComputedStyle(n);return{selector,x:r.x,y:r.y,width:r.width,height:r.height,fontSize:s.fontSize,lineHeight:s.lineHeight,padding:s.padding,background:s.backgroundColor};};
   const buttons=[...document.querySelectorAll('button')].filter(n=>{const r=n.getBoundingClientRect();return r.width&&r.height&&getComputedStyle(n).visibility!=='hidden'&&!n.closest('[inert],[hidden]');});
   return{online:navigator.onLine,body:measure('body'),toolbar:measure('.chat-toolbar,[data-mobile-toolbar]'),sidebar:measure('.sidebar,#session-sidebar'),composer:measure('.input-container,.chat-input-shell'),textarea:measure('textarea'),rootFont:getComputedStyle(document.documentElement).fontSize,overflow:document.documentElement.scrollWidth>innerWidth,visibleButtons:buttons.map(n=>({text:n.textContent.trim(),name:n.getAttribute('aria-label')||n.title||n.textContent.trim(),svg:!!n.querySelector('svg')}))};
  });
  record.url=page.url();record.screenshot=key+'.png';record.text=await page.locator('body').innerText();
  await page.screenshot({path:out+'/'+record.screenshot,animations:'disabled'});
  record.passed=true;
 }catch(error){record.error=String(error.stack??error);await page.screenshot({path:out+'/'+key+'-failure.png'}).catch(()=>{});}
 await context.tracing.stop({path:out+'/'+key+'.zip'});await context.close();
 await fs.writeFile('/audit/evidence/capture-'+batch+'-results.json',JSON.stringify(result,null,2));
 console.log(f.platform,key,record.passed?'OBSERVED':'FAILED',record.error?.split('\n')[0]??'');
}
await browser.close();if(result.observations.some(r=>!r.passed))process.exitCode=1;
