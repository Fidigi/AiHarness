import { mkdir, writeFile, rm, readFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from './fixtures/test-budget';

test('real extension runtime validates declarative responses and resumes or cancels through the lazy form', async ({ page }) => {
  await page.goto('/');
  const workspace = await page.request.get('/api/workspaces/default').then(response => response.json()) as { cwd: string; id: string };
  const extension = path.join(workspace.cwd, '.ai-harness/extensions/dialog-clean-final.mjs');
  await mkdir(path.dirname(extension), { recursive: true });
  await writeFile(extension, `export default api => {
  let release;
  api.registerUI({ name: 'dialog-proof-ready', render: () => release ? 'LIVE_HOOK_READY' : '' });
  api.before('before:provider', data => data.messages.some(message => message.role === 'user' && JSON.stringify(message.content).includes('Local offline interaction proof'))
    ? new Promise(resolve => { release = resolve; }) : undefined);
  api.registerCommand('dialog-proof', { description: 'Local declarative proof', handler: async (_input, context) => {
    const answer = await context.requestInteraction({kind:'custom',title:'Live declarative approval',message:'<script>unsafe()</script>', fields:[
      {name:'mode',label:'Mode',type:'select',required:true,options:[{value:'safe',label:'Safe'}]},
      {name:'notes',label:'Notes',type:'textarea'}, {name:'remember',label:'Remember',type:'checkbox'}]});
    const done = release; release = undefined; done?.();
    return answer.cancelled?'LIVE_DIALOG_CANCELLED':'LIVE_DIALOG_ACCEPTED:'+JSON.stringify(answer.value);
  } });
};`);
  try {
    await page.goto('/');
    const warning = page.getByRole('button', { name: /Project not trusted/i });
    await expect(page.locator('.workspace-button small')).not.toBeEmpty();
    if (await warning.isVisible()) {
      await warning.click();
      await page.getByRole('alertdialog', { name: 'Trust this project?' }).getByRole('button', { name: 'Trust project' }).click();
      await expect(page.getByRole('alertdialog')).toHaveCount(0);
    }
    const reload = await page.request.post('/api/agent/reload', { data: { cwd: workspace.cwd, projectId: workspace.id } });
    expect(reload.ok()).toBe(true);
    const loaded = await reload.json() as { errors: unknown[]; loadedExtensions: string[] };
    expect(loaded.errors).toEqual([]);
    expect(loaded.loadedExtensions).not.toHaveLength(0);
    for (const outcome of ['accept', 'cancel', 'stop'] as const) {
      const start = await page.request.post('/api/agent/runs', { data: {
        cwd: workspace.cwd, provider: 'mock', input: 'Local offline interaction proof', toolPreset: 'full',
      } });
      expect(start.ok()).toBe(true);
      const started = await start.json() as { session: { id: string }; run: { id: string } };
      await page.goto(`/chat/${started.session.id}?cwd=${encodeURIComponent(workspace.cwd)}`);
      await expect.poll(async () => page.request.get(`/api/agent/sessions/${started.session.id}/extensions`).then(response => response.json()).then(widgets => widgets.some((widget: { content: string }) => widget.content === 'LIVE_HOOK_READY'))).toBe(true);
      const commandReply = page.request.post(`/api/agent/sessions/${started.session.id}/commands/dialog-proof`, { data: { args: '' } });
      const dialog = page.getByRole('dialog', { name: 'Live declarative approval' });
      await expect(dialog).toBeVisible();
      await expect(dialog).toContainText('<script>unsafe()</script>');
      await expect(dialog.locator('script')).toHaveCount(0);
      if (outcome === 'accept') {
        await page.reload();
        await expect(dialog).toBeVisible();
        await expect(dialog).toContainText('<script>unsafe()</script>');
        await expect(dialog.locator('script')).toHaveCount(0);
      }
      const state = await page.request.get(`/api/agent/sessions/${started.session.id}/state`).then(response => response.json()) as { run: { extensionRequest: { id: string } } };
      const invalid = await page.request.post(`/api/agent/sessions/${started.session.id}/interactions/${state.run.extensionRequest.id}`, {
        data: { cancelled: false, value: { mode: 'unsafe', notes: '', remember: false } },
      });
      expect(invalid.status()).toBe(400);
      expect(await invalid.json()).toMatchObject({ code: 'INVALID_EXTENSION_INTERACTION_RESPONSE' });
      await expect(dialog).toBeVisible();
      if (outcome === 'stop') {
        const stopped = await page.request.post(`/api/agent/runs/${started.run.id}/stop`, { data: {} });
        expect(stopped.status()).toBe(202);
      } else if (outcome === 'cancel') await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
      else {
        await dialog.getByLabel('Mode').selectOption('safe');
        await dialog.getByLabel('Notes').fill('Exact live notes');
        await dialog.getByLabel('Remember').check();
        await dialog.getByRole('button', { name: 'Submit', exact: true }).click();
      }
      await expect(dialog).toHaveCount(0);
      const reply = await commandReply;
      expect(reply.ok()).toBe(true);
      const output = await reply.json() as { output: string };
      expect(output.output).toBe(outcome === 'accept'
        ? 'LIVE_DIALOG_ACCEPTED:{"mode":"safe","notes":"Exact live notes","remember":true}' : 'LIVE_DIALOG_CANCELLED');
      await expect.poll(async () => page.request.get(`/api/agent/sessions/${started.session.id}/state`)
        .then(response => response.json()).then(snapshot => ({ phase: snapshot.run.phase, requests: snapshot.run.extensionRequests })))
        .toEqual({ phase: outcome === 'stop' ? 'stopped' : 'completed', requests: [] });
      const late = await page.request.post(`/api/agent/sessions/${started.session.id}/interactions/${state.run.extensionRequest.id}`, {
        data: { cancelled: false, value: { mode: 'safe', notes: 'Late response', remember: true } },
      });
      expect(late.status()).toBe(404);
      expect(await late.json()).toMatchObject({ code: 'EXTENSION_INTERACTION_NOT_FOUND' });
      await expect(dialog).toHaveCount(0);
      if (outcome !== 'stop') await expect(page.locator('.message.assistant').last()).toContainText('[Mock AI Response]', { timeout: 15_000 });
      else await expect(page.locator('.message.assistant')).toHaveCount(0);
    }
  } finally {
    await rm(extension, { force: true });
  }
});

test('real native headless component runs from an idle command, restores frames and withdraws on reload', async ({ page }) => {
  await page.goto('/');
  const workspace = await page.request.get('/api/workspaces/default').then(response => response.json()) as { cwd:string; id:string };
  const extension = path.join(workspace.cwd,'.ai-harness/extensions/component-live.mjs'), trace = path.join(workspace.cwd,'.ai-harness/component-live-trace');
  await mkdir(path.dirname(extension),{recursive:true});
  await writeFile(trace,'');
  await writeFile(extension,`import {appendFileSync} from 'node:fs';
  export default api=>api.registerCommand('component-proof',{description:'Native idle component',handler:async(_args,ctx)=>{
    let count=0,paste='';
    const result=await ctx.requestTerminalComponent(control=>({
      render:size=>['HEADLESS_COMPONENT '+count+' WIDTH '+size.columns+' <script>window.componentExecuted=true</script>'],
      handleInput:data=>{appendFileSync(${JSON.stringify(trace)},JSON.stringify(data)+'\\n');if(data==='j')count++;else if(data==='\\r')control.complete({count,paste});else if(data.startsWith('\\x1b[200~'))paste=data.slice(6,-6);control.requestRender();},
      dispose:()=>appendFileSync(${JSON.stringify(trace)},'DISPOSE\\n')
    }),{title:'Native idle component'});
    return 'NATIVE_COMPONENT_RESULT '+JSON.stringify(result);
  }});`);
  const modelPosts:string[]=[];page.on('request',request=>{if(request.method()==='POST'&&new URL(request.url()).pathname==='/api/agent/runs')modelPosts.push(request.url());});
  try {
    await expect(page.locator('.workspace-button small')).not.toBeEmpty();
    const warning=page.getByRole('button',{name:/Project not trusted/i});
    if(await warning.isVisible()){await warning.click();await page.getByRole('alertdialog',{name:'Trust this project?'}).getByRole('button',{name:'Trust project'}).click();}
    expect((await page.request.post('/api/agent/reload',{data:{cwd:workspace.cwd,projectId:workspace.id}})).ok()).toBe(true);
    const created=await page.request.post('/api/sessions',{data:{cwd:workspace.cwd,title:'Native component browser'}});expect(created.status()).toBe(201);
    const session=await created.json();await page.goto(`/chat/${session.id}?cwd=${encodeURIComponent(workspace.cwd)}`);
    const composer=page.getByRole('textbox',{name:'Message composer'}),dialog=page.getByRole('dialog',{name:'Native idle component'});
    const keyboard=dialog.getByRole('textbox',{name:'Native idle component'});
    await expect(composer).toBeEnabled();
    // Actual browser command dispatch; no synthetic run or intercepted UI response.
    const commandReply=page.waitForResponse(response=>response.url().endsWith('/commands/component-proof'));
    await composer.fill('/component-proof');await page.getByRole('button',{name:'Send',exact:true}).click();
    await expect(dialog).toBeVisible();await expect(dialog).toContainText('HEADLESS_COMPONENT 0');await expect(dialog.locator('script')).toHaveCount(0);
    await keyboard.press('j');await expect(dialog).toContainText('HEADLESS_COMPONENT 1');
    await keyboard.pressSequentially('jjj');await expect(dialog).toContainText('HEADLESS_COMPONENT 4');
    await keyboard.evaluate(element=>{const event=new Event('paste',{bubbles:true,cancelable:true});Object.defineProperty(event,'clipboardData',{value:{getData:()=> 'first\n/quit'}});element.dispatchEvent(event);});
    await expect.poll(()=>readFile(trace,'utf8')).toContain('first');
    await keyboard.press('Enter');
    const reply=await commandReply;expect(reply.status()).toBe(200);
    expect((await reply.json()).output).toBe('NATIVE_COMPONENT_RESULT '+JSON.stringify({status:'completed',value:{count:4,paste:'first\n/quit'}}));
    await expect(dialog).toHaveCount(0);
    const cold=page.request.post(`/api/agent/sessions/${session.id}/commands/component-proof`,{data:{}});
    await expect(dialog).toBeVisible();await expect(dialog).toContainText('HEADLESS_COMPONENT 0');
    const before=await page.request.get(`/api/agent/sessions/${session.id}/state`).then(response=>response.json());
    expect(before.run).toBeUndefined();
    await page.reload();await expect(dialog).toBeVisible();await expect(dialog).toContainText('HEADLESS_COMPONENT 0');
    const frame=before.components[0];
    expect((await page.request.post(`/api/agent/sessions/${session.id}/components/${frame.id}/input`,{data:{revision:frame.revision,columns:100,rows:30}})).ok()).toBe(true);
    await expect(dialog).toContainText('WIDTH 100');
    await dialog.getByRole('button',{name:'Cancel',exact:true}).click();expect((await cold).ok()).toBe(true);await expect(dialog).toHaveCount(0);
    const removed=page.request.post(`/api/agent/sessions/${session.id}/commands/component-proof`,{data:{}});
    await expect(dialog).toBeVisible();
    const old=await page.request.get(`/api/agent/sessions/${session.id}/state`).then(response=>response.json());
    expect((await page.request.post('/api/agent/reload',{data:{cwd:workspace.cwd,projectId:workspace.id}})).ok()).toBe(true);
    expect((await removed).ok()).toBe(true);await expect(dialog).toHaveCount(0);
    expect((await page.request.post(`/api/agent/sessions/${session.id}/components/${old.components[0].id}/input`,{data:{revision:old.components[0].revision,data:'j'}})).status()).toBe(404);
    expect(await page.evaluate(()=>(window as unknown as {componentExecuted?:boolean}).componentExecuted)).toBeUndefined();
    const state=await page.request.get(`/api/agent/sessions/${session.id}/state`).then(response=>response.json());
    expect(state.components).toEqual([]);expect(state.run).toBeUndefined();expect(state.session.messages).toEqual([]);expect(modelPosts).toEqual([]);
    expect((await readFile(trace,'utf8')).split('\n').filter(line=>line==='DISPOSE')).toHaveLength(3);
  } finally {
    await rm(extension,{force:true});await rm(trace,{force:true});
    await page.request.post('/api/agent/reload',{data:{cwd:workspace.cwd,projectId:workspace.id}});
  }
});
