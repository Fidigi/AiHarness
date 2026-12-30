import { mkdir, mkdtemp, writeFile, rm, readFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, test, type APIRequestContext } from './fixtures/test-budget';
import { closeSettings, selectSettingsCategory } from './fixtures/settings-navigation';

async function trustDefaultWorkspace(request: APIRequestContext): Promise<{ cwd: string; id: string }> {
  const response = await request.get('/api/workspaces/default');
  expect(response.status()).toBe(200);
  const { cwd, id } = await response.json();
  const trust = await request.post('/api/workspaces/trust', { data: { cwd, confirm: true } });
  expect(trust.status()).toBe(200);
  expect(await trust.json()).toMatchObject({ cwd, operationTrusted: true });
  return { cwd, id };
}

for (const [locale, theme, width, height] of [['en', 'dark', 1440, 900], ['fr', 'light', 390, 844]] as const) test.describe(`installed Web argument completion ${locale}`, () => {
  const fr = locale === 'fr';
  test.use({ viewport: { width, height }, hasTouch: fr });
  test('inserts inert text and retires the exact pending edit', async ({page}, testInfo) => {
    await page.addInitScript(({locale, theme}) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({version:4,filesOpen:false,theme}));
    }, {locale, theme});
    await page.goto('/');
    const {cwd,id:projectId} = await trustDefaultWorkspace(page.request);
    const root = await mkdtemp(path.join(cwd, 'argument-package-'));
    const log = path.join(root, 'effects');
    const effects = async () => (await readFile(log, 'utf8').catch(error => {
      if (error.code === 'ENOENT') return ''; throw error;
    })).trim().split('\n').filter(Boolean);
    let key: string | undefined;
    const plugin = (data: object) => page.request.post('/api/plugins', {data:{cwd,projectId,scope:'project',...data}});
    const reload = async () => {
      const response = await page.request.post('/api/plugins/reload', {data:{cwd,projectId}});
      expect(response.status(), await response.text()).toBe(200);
      expect((await response.json()).reload).toMatchObject({committed:true,errors:[]});
    };
    const create = async (title: string) => {
      const response = await page.request.post('/api/sessions', {data:{cwd,title}});
      expect(response.status()).toBe(201);
      return (await response.json()).id as string;
    };
    const dispatch: string[] = [];
    page.on('request', request => {
      const pathname = new URL(request.url()).pathname;
      if (request.method() === 'POST' && /\/api\/agent\/(runs|commands)|\/commands\//.test(pathname)) dispatch.push(pathname);
    });
    try {
      await writeFile(path.join(root,'package.json'), JSON.stringify({name:'argument-proof',version:'1.0.0',aiHarness:{extensions:['completion.mjs']}}));
      await writeFile(path.join(root,'completion.mjs'), `import {appendFileSync} from 'node:fs';
const record=entry=>appendFileSync(${JSON.stringify(log)},entry+'\\n');
export default api=>api.registerCommand('argument-proof',{
  description:'Native argument proof', handler:()=>{record('COMMAND');return 'DISPATCHED';},
  completeArgument:async ({sessionId,cwd,text,cursor,signal})=>{
    record(JSON.stringify({sessionId,cwd,text,cursor}));
    if(text.startsWith('hold'))await new Promise(resolve=>signal.addEventListener('abort',()=>{record('withdrawn:'+signal.reason.name);resolve();},{once:true}));
    return text.startsWith('hold')?'STALE':'-clé<&>';
  },
});`);
      const installed = await plugin({action:'install',source:root});
      expect(installed.status(), await installed.text()).toBe(200);
      key = (await installed.json()).packages.find((pkg:{packageName:string;scope:string})=>pkg.packageName==='argument-proof' && pkg.scope==='project').key;
      await reload();
      const sessionId = await create('Argument source'), peer = await create('Argument peer');
      const route = `/chat/${sessionId}?cwd=${encodeURIComponent(cwd)}`;
      await page.goto(route);
      const composer = page.getByRole('textbox',{name:fr?'Zone de rédaction':'Message composer',exact:true});
      const complete = page.getByRole('button',{name:fr?'Compléter l’argument':'Complete argument',exact:true});
      const prefix = '/argument-proof ';
      const place = async (text: string, cursor: number) => {
        await composer.fill(prefix+text);
        await composer.evaluate((target: HTMLTextAreaElement, offset)=>target.setSelectionRange(offset,offset), prefix.length+cursor);
      };
      const activate = async () => {
        await expect(complete).toBeEnabled();
        if (fr) await complete.tap();
        else {
          await composer.press('Tab');
          await expect(complete).toBeFocused();
          await complete.press('Enter');
        }
        await expect(composer).toBeFocused();
      };
      await place('É tail',1);
      await expect(complete).toBeVisible(); // Predecessor: no owned argument action.
      expect(await page.evaluate(()=>matchMedia('(pointer:coarse)').matches)).toBe(fr);
      if (fr) expect((await complete.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      expect(await effects()).toEqual([]);
      await page.screenshot({path:testInfo.outputPath('argument-action.png'),animations:'disabled'});
      await activate();
      await expect(composer).toHaveValue(`${prefix}É-clé<&> tail`);
      await expect.poll(()=>composer.evaluate((target:HTMLTextAreaElement)=>[target.selectionStart,target.selectionEnd]))
        .toEqual([`${prefix}É-clé<&>`.length,`${prefix}É-clé<&>`.length]);
      expect(await effects()).toEqual([JSON.stringify({sessionId,cwd,text:'É tail',cursor:1})]);
      await page.screenshot({path:testInfo.outputPath('argument-inserted.png'),animations:'disabled'});
      for (const reason of ['escape','caret','edit','ime','view'] as const) {
        const draft = `hold ${reason}`;
        await place(draft,draft.length);
        await activate();
        await expect.poll(async ()=>(await effects()).at(-1)).toBe(JSON.stringify({sessionId,cwd,text:draft,cursor:draft.length}));
        if (reason==='escape') await composer.press('Escape');
        if (reason==='caret') await composer.press('ArrowLeft');
        if (reason==='edit') await composer.pressSequentially('!');
        if (reason==='ime') {
          await composer.dispatchEvent('compositionstart',{data:'あ'});
          await composer.dispatchEvent('keydown',{key:'Enter',isComposing:true,keyCode:229});
          await composer.dispatchEvent('compositionend',{data:'あ'});
        }
        if (reason==='view') {
          if (fr) await page.getByRole('button',{name:'Afficher ou masquer la navigation'}).click();
          const link = page.locator(`a.session-main[href^="/chat/${peer}"]`);
          await link.click();
          await expect(page).toHaveURL(new RegExp(`/chat/${peer}`));
          await composer.fill('peer draft');
          await page.goBack();
          await expect(page).toHaveURL(new URL(route,page.url()).href);
        }
        await expect.poll(async ()=>(await effects()).at(-1)).toBe('withdrawn:AbortError');
        await expect(composer).toHaveValue(prefix+draft+(reason==='edit'?'!':''));
      }
      expect(dispatch).toEqual([]);
      expect(await effects()).not.toContain('COMMAND');
      for (const id of [sessionId,peer]) {
        const response = await page.request.get(`/api/agent/sessions/${id}/state`);
        expect(response.status()).toBe(200);
        const state = await response.json();
        expect(state.session.messages).toEqual([]);
        expect(state.run).toBeUndefined();
      }
    } finally {
      if (key) await plugin({action:'remove',key});
      await rm(root,{recursive:true,force:true});
      await page.request.post('/api/plugins/reload',{data:{cwd,projectId}});
    }
  });
});

for (const [locale, theme, width, height] of [['en','dark',1440,900],['fr','light',390,844]] as const) test(
  `external extension usage appears once in Information after reload (${locale})`, async ({page},testInfo) => {
    const fr=locale==='fr';
    await page.setViewportSize({width,height});
    await page.addInitScript(({locale,theme})=>{
      localStorage.setItem('ai-harness-locale',locale);
      localStorage.setItem('ai-harness-preferences-v4',JSON.stringify({version:4,filesOpen:false,theme}));
    },{locale,theme});
    await page.goto('/');
    const {cwd,id:projectId}=await trustDefaultWorkspace(page.request);
    const file=path.join(cwd,'.ai-harness/extensions/external-receipt.mjs');
    await mkdir(path.dirname(file),{recursive:true});
    await writeFile(file,`export default api=>api.registerCommand('external-receipt',{
      description:'Record a local synthetic receipt',handler:async(_args,ctx)=>{
        const result=await ctx.hostControl.recordExternalUsage({id:'local-receipt',usage:{totalTokens:7,costUsd:0.25}});
        return 'RECEIPT:'+result.status;
      },
    });`);
    const starts: string[]=[];
    page.on('request',request=>{
      if(request.method()==='POST' && new URL(request.url()).pathname==='/api/agent/runs') starts.push(request.url());
    });
    try {
      const reload=await page.request.post('/api/agent/reload',{data:{cwd,projectId}});
      expect(reload.status()).toBe(200);
      expect(await reload.json()).toMatchObject({committed:true,errors:[]});
      const created=await page.request.post('/api/sessions',{data:{cwd,title:'External receipt'}});
      expect(created.status()).toBe(201);
      const {id}=await created.json();
      await page.goto(`/chat/${id}?cwd=${encodeURIComponent(cwd)}`);
      const composer=page.getByRole('textbox',{name:fr?'Zone de rédaction':'Message composer',exact:true});
      const send=page.getByRole('button',{name:fr?'Envoyer':'Send',exact:true});
      const write=async()=>{
        await composer.fill('/external-receipt ');
        const pending=page.waitForResponse(response=>new URL(response.url()).pathname===`/api/agent/sessions/${id}/commands/external-receipt`);
        await send.click();
        const result=await pending;
        expect(result.status()).toBe(200);
        expect(await result.json()).toMatchObject({output:'RECEIPT:accepted'});
      };
      await write();
      await page.reload();
      await write();
      await composer.fill('/stats ');
      await send.click();
      const info=page.getByRole('complementary',{name:fr?'Informations':'Information',exact:true});
      await expect(info.getByText('$0.250000',{exact:true})).toBeVisible();
      await expect(info.getByText('7 (0 / 0)',{exact:true})).toBeVisible();
      await page.screenshot({path:testInfo.outputPath('external-usage.png'),animations:'disabled'});
      expect(starts).toEqual([]);
      const state=await page.request.get(`/api/agent/sessions/${id}/state`).then(response=>response.json());
      expect(state.session.messages).toEqual([]);
      expect(state.run).toBeUndefined();
      const summary=await page.request.get(`/api/sessions/${id}/info`).then(response=>response.json());
      expect(summary).toMatchObject({usage:{totalTokens:7,costUsd:0.25},counts:{total:0}});
      expect(summary.contextUsedTokens).toBeUndefined();
    } finally { await rm(file,{force:true}); await page.request.post('/api/agent/reload',{data:{cwd,projectId}}); }
});

test('real extension runtime validates declarative responses and resumes or cancels through the lazy form', async ({ page }) => {
  await page.goto('/');
  const workspace = await page.request.get('/api/workspaces/default').then(response => response.json()) as { cwd: string; id: string };
  const extension = path.join(workspace.cwd, '.ai-harness/extensions/dialog-clean-final.mjs');
  await mkdir(path.dirname(extension), { recursive: true });
  const readyFile=extension+'.ready';
  await writeFile(extension, `import {writeFileSync} from 'node:fs';export default api => {
  let release;
  api.before('before:provider', data => data.messages.some(message => message.role === 'user' && JSON.stringify(message.content).includes('Local offline interaction proof'))
    ? new Promise(resolve => { release = resolve;writeFileSync(${JSON.stringify(readyFile)},data.options.sessionId); }) : undefined);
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
      await expect.poll(()=>readFile(readyFile,'utf8').catch(()=>undefined)).toBe(started.session.id);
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
    await rm(readyFile,{force:true});await rm(extension, { force: true });
  }
});

for (const [locale, theme, width, height] of [['en', 'dark', 1440, 900], ['fr', 'light', 390, 844]] as const) test(
  `installed command collisions keep exact native aliases across reload and withdrawal (${locale})`, async ({ page }, testInfo) => {
  const fr = locale === 'fr';
  await page.setViewportSize({ width, height });
  await page.addInitScript(({ locale, theme }) => {
    localStorage.setItem('ai-harness-locale', locale);
    localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, theme }));
  }, { locale, theme });
  await page.goto('/');
  const workspace = await page.request.get('/api/workspaces/default').then(response => response.json()) as { cwd: string; id: string };
  const scope = { cwd: workspace.cwd, projectId: workspace.id };
  const root = await mkdtemp(path.join(workspace.cwd, 'command-collision-'));
  const keys = new Map<string, string>();
  const reload = async (conflicts: string[]) => {
    const reply = await page.request.post('/api/plugins/reload', { data: scope });
    expect(reply.status(), await reply.text()).toBe(200);
    const result = (await reply.json()).reload;
    expect(result).toMatchObject({ committed: true, restartRequired: false });
    expect(result.errors.map((error: { message: string }) => error.message)).toEqual(conflicts);
  };
  const remove = async (owner: string) => {
    const reply = await page.request.post('/api/plugins', { data: { ...scope, action: 'remove', scope: 'project', key: keys.get(owner) } });
    expect(reply.status(), await reply.text()).toBe(200);
    keys.delete(owner);
  };
  const posts: string[] = [];
  page.on('request', request => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/agent/runs') posts.push(request.url());
  });
  try {
    // Install in reverse source order; native package resolution, not install time, orders aliases.
    for (const owner of ['beta', 'alpha']) {
      const source = path.join(root, owner);
      await mkdir(source);
      const name = `collision-${owner}`;
      await writeFile(path.join(source, 'package.json'), JSON.stringify({
        name, version: '1.0.0', aiHarness: { extensions: ['command.mjs'] },
      }));
      await writeFile(path.join(source, 'command.mjs'), `export default api => api.registerCommand('collision-proof', {
        description: ${JSON.stringify(`Owner ${owner}`)}, handler: args => ${JSON.stringify(owner)} + ':' + args,
      });`);
      const reply = await page.request.post('/api/plugins', { data: { ...scope, action: 'install', scope: 'project', source } });
      expect(reply.status(), await reply.text()).toBe(200);
      const entry = (await reply.json()).packages.find((item: { packageName: string; scope: string }) => item.packageName === name && item.scope === 'project');
      expect(entry).toMatchObject({ enabled: true });
      keys.set(owner, entry.key);
    }
    const conflicts = ['Package command collision: collision-proof; kind-specific precedence applies.'];
    await reload(conflicts);
    const created = await page.request.post('/api/sessions', { data: { cwd: workspace.cwd, title: 'Command ownership' } });
    expect(created.status()).toBe(201);
    const { id } = await created.json();
    const route = `/chat/${id}?cwd=${encodeURIComponent(workspace.cwd)}`;
    await page.goto(route);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    const composer = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
    const options = page.locator('.composer-menu-results').getByRole('option');
    const expectAliases = async () => {
      await expect(options.locator('strong')).toHaveText(['/collision-proof:1', '/collision-proof:2']);
      await expect(options.locator('span')).toHaveText(['Owner alpha', 'Owner beta']);
    };
    const commandPath = (name: string) => `/api/agent/sessions/${id}/commands/${encodeURIComponent(name)}`;
    const invoke = async (name: string, owner: string, index = 0) => {
      if (fr) await options.nth(index).click();
      else {
        if (index) await composer.press('ArrowDown');
        await expect(options.nth(index)).toHaveAttribute('aria-selected', 'true');
        await composer.press('Tab');
      }
      await expect(composer).toHaveValue(`/${name} `);
      await expect(composer).toBeFocused();
      const reply = page.waitForResponse(response => new URL(response.url()).pathname === commandPath(name)
        && response.request().method() === 'POST');
      await composer.pressSequentially('exact argument');
      await page.getByRole('button', { name: fr ? 'Envoyer' : 'Send', exact: true }).click();
      const response = await reply;
      expect(response.status()).toBe(200);
      expect(await response.json()).toMatchObject({ output: `${owner}:exact argument` });
      await expect(page).toHaveURL(new URL(route, page.url()).href);
    };
    await composer.fill('/collision-proof');
    await expectAliases();
    await page.screenshot({ path: testInfo.outputPath('aliases.png'), animations: 'disabled', caret: 'hide' });
    expect((await page.request.post(commandPath('collision-proof'), { data: {} })).status()).toBe(404);
    await invoke('collision-proof:1', 'alpha');
    await reload(conflicts);
    await page.reload();
    await composer.fill('/collision-proof');
    await expectAliases();
    await invoke('collision-proof:2', 'beta', 1);
    await remove('alpha');
    await reload([]);
    await page.reload();
    await composer.fill('/collision-proof');
    await expect(options.locator('strong')).toHaveText(['/collision-proof']);
    await expect(options.locator('span')).toHaveText(['Owner beta']);
    await page.screenshot({ path: testInfo.outputPath('remaining.png'), animations: 'disabled', caret: 'hide' });
    for (const suffix of [':1', ':2']) {
      expect((await page.request.post(commandPath(`collision-proof${suffix}`), { data: {} })).status()).toBe(404);
    }
    await invoke('collision-proof', 'beta');
    const state = await page.request.get(`/api/agent/sessions/${id}/state`).then(response => response.json());
    expect(state.session.messages).toEqual([]);
    expect(state.run).toBeUndefined();
    expect(state.components).toEqual([]);
    expect(posts).toEqual([]);
  } finally {
    for (const owner of keys.keys()) await remove(owner);
    await rm(root, { recursive: true, force: true });
    await page.request.post('/api/plugins/reload', { data: scope });
  }
});

// Settings recovery and cross-workspace isolation together exceed a full read window.
// Admit each independently, with the same real installation and command dispatch.
const installedComponentTest = test.extend({ protectedReadReserve: 290 });
for (const [locale, theme, journey] of [
  ['en', 'light', 'local'], ['en', 'dark', 'isolation'], ['fr', 'light', 'isolation'],
  ['en', 'dark', 'recovery'], ['fr', 'light', 'recovery'],
] as const) (journey === 'local' ? test : installedComponentTest)(
  journey === 'local' ? 'real native headless component runs from an idle command, restores frames and withdraws on reload'
    : journey === 'recovery' ? `real native headless component package ${locale} recovers from rejected Settings reload`
    : `real native headless component package ${locale} runs from an idle command and withdraws on reload`, async ({ page }, testInfo) => {
  const fr = locale === 'fr', packaged = journey !== 'local';
  if (packaged) await page.setViewportSize(fr ? { width: 390, height: 844 } : { width: 1440, height: 900 });
  await page.goto('/');
  const workspace = await page.request.get('/api/workspaces/default').then(response => response.json()) as { cwd:string; id:string };
  const source = path.join(workspace.cwd, 'component-package');
  const extension = path.join(packaged ? source : path.join(workspace.cwd, '.ai-harness/extensions'), 'component-live.mjs');
  const trace = path.join(workspace.cwd, packaged ? 'component-live-trace' : '.ai-harness/component-live-trace');
  await mkdir(path.dirname(extension),{recursive:true});
  if (packaged) await writeFile(path.join(source, 'package.json'), JSON.stringify({
    name: 'component-proof-package', version: '1.0.0', aiHarness: { extensions: ['component-live.mjs'] },
  }));
  let packageKey: string | undefined;
  const removePackage = async () => {
    const reply = await page.request.post('/api/plugins', { data: { action: 'remove', scope: 'project', key: packageKey, cwd: workspace.cwd, projectId: workspace.id } });
    expect(reply.status(), await reply.text()).toBe(200);
    packageKey = undefined;
  };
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
    const warning = page.getByRole('button', { name: /Project not trusted/i });
    if (await warning.isVisible()) {
      await warning.click();
      const trust = page.getByRole('alertdialog', { name: 'Trust this project?' });
      await trust.getByRole('button', { name: 'Trust project' }).click();
      await expect(trust).toHaveCount(0);
    }
    if (packaged) await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, theme }));
    }, { locale, theme });
    const workspaceAddress = { cwd: workspace.cwd, projectId: workspace.id };
    if (!packaged) {
      const admitted = await page.request.post('/api/agent/reload', { data: workspaceAddress });
      expect(admitted.status(), await admitted.text()).toBe(200);
      expect(await admitted.json()).toMatchObject({ committed: true, errors: [] });
    }
    const created=await page.request.post('/api/sessions',{data:{cwd:workspace.cwd,title:'Native component browser'}});expect(created.status()).toBe(201);
    const session=await created.json();await page.goto(`/chat/${session.id}?cwd=${encodeURIComponent(workspace.cwd)}`);
    const composer=page.getByRole('textbox',{name:fr ? 'Zone de rédaction' : 'Message composer', exact:true}),dialog=page.getByRole('dialog',{name:'Native idle component'});
    const keyboard=dialog.getByRole('textbox',{name:'Native idle component'});
    await expect(composer).toBeEnabled();
    if (packaged) {
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      const address = page.url(), draft = 'Keep draft before installation — été';
      await composer.fill(draft);
      const expectNotAdmitted = async () => {
        const absent = await page.request.post(`/api/agent/sessions/${session.id}/commands/component-proof`, { data: {} });
        expect(absent.status()).toBe(404);
        expect(await absent.json()).toEqual({ error: 'Extension command not found' });
        const state = await page.request.get(`/api/agent/sessions/${session.id}/state`);
        expect(state.status(), await state.text()).toBe(200);
        const { components, run, session: saved } = await state.json();
        expect(components).toEqual([]);
        expect(run).toBeUndefined();
        expect(saved).toMatchObject({ id: session.id, cwd: workspace.cwd, messages: [] });
        await expect(dialog).toHaveCount(0);
      };
      await expectNotAdmitted();
      await expect(composer).toBeFocused();
      await expect(composer).toHaveValue(draft);
      await expect(page).toHaveURL(address);
      await page.screenshot({ path: testInfo.outputPath('package-not-installed.png'), animations: 'disabled', caret: 'hide' });
      const installed = await page.request.post('/api/plugins', { data: { ...workspaceAddress, action: 'install', scope: 'project', source } });
      expect(installed.status(), await installed.text()).toBe(200);
      const entry = (await installed.json()).packages.find((item: { packageName: string; scope: string }) => item.packageName === 'component-proof-package' && item.scope === 'project');
      expect(entry).toMatchObject({ enabled: true });
      packageKey = entry.key;
      await page.keyboard.press('Control+,');
      await selectSettingsCategory(page, 'plugins');
      const catalogue = page.locator('#plugins');
      const installedChoice = catalogue.getByRole('button', { name: 'component-proof-package', exact: true });
      await expect(installedChoice).toBeVisible();
      await installedChoice.scrollIntoViewIfNeeded();
      await expectNotAdmitted();
      await page.screenshot({ path: testInfo.outputPath('package-before-executable-reload.png'), animations: 'disabled', caret: 'hide' });
      const reload = catalogue.getByRole('button', { name: fr ? 'Recharger les ressources' : 'Reload resources', exact: true });
      await expect(reload).toBeEnabled();
      const response = page.waitForResponse(reply => new URL(reply.url()).pathname === '/api/plugins/reload' && reply.request().method() === 'POST');
      await reload.press('Enter');
      const admitted = await response;
      expect(admitted.status(), await admitted.text()).toBe(200);
      expect(admitted.request().postDataJSON()).toMatchObject({ ...workspaceAddress, sessionId: session.id });
      expect((await admitted.json()).reload).toMatchObject({ committed: true, sessionId: session.id, errors: [] });
      await closeSettings(page);
      await expect(page).toHaveURL(address);
      await expect(composer).toHaveValue(draft);
      await page.reload();
      await expect(page).toHaveURL(address);
      await expect(composer).toHaveValue(draft);
      await expect(dialog).toHaveCount(0);
    }
    // Actual browser command dispatch; no synthetic run or intercepted UI response.
    const commandReply=page.waitForResponse(response=>response.url().endsWith('/commands/component-proof'));
    await composer.fill('/component-proof');await page.getByRole('button',{name:fr ? 'Envoyer' : 'Send',exact:true}).click();
    await expect(dialog).toBeVisible();await expect(dialog).toContainText('HEADLESS_COMPONENT 0');await expect(dialog.locator('script')).toHaveCount(0);
    await keyboard.press('j');await expect(dialog).toContainText('HEADLESS_COMPONENT 1');
    await keyboard.pressSequentially('jjj');await expect(dialog).toContainText('HEADLESS_COMPONENT 4');
    if (packaged) {
      await expect(keyboard).toBeFocused();
      await expect(dialog).toBeInViewport({ ratio: 1 });
      await page.screenshot({path:testInfo.outputPath('package-component.png'),animations:'disabled',caret:'hide'});
    }
    await keyboard.evaluate(element=>{const event=new Event('paste',{bubbles:true,cancelable:true});Object.defineProperty(event,'clipboardData',{value:{getData:()=> 'first\n/quit'}});element.dispatchEvent(event);});
    await expect.poll(()=>readFile(trace,'utf8')).toContain('first');
    await keyboard.press('Enter');
    const reply=await commandReply;expect(reply.status()).toBe(200);
    expect((await reply.json()).output).toBe('NATIVE_COMPONENT_RESULT '+JSON.stringify({status:'completed',value:{count:4,paste:'first\n/quit'}}));
    await expect(dialog).toHaveCount(0);
    if (journey === 'recovery') {
      const address = page.url(), draft = 'Keep draft through reload — été';
      const invalid = path.join(workspace.cwd, '.ai-harness/extensions/component-reload-refused.mjs');
      await composer.fill(draft);
      await page.keyboard.press('Control+,');
      await selectSettingsCategory(page, 'plugins');
      const section = page.locator('#plugins');
      const control = section.getByRole('button', { name: fr ? 'Recharger les ressources' : 'Reload resources', exact: true });
      const feedback = section.locator('.plugin-feedback');
      const pending = feedback.getByRole('status').filter({ hasText: fr ? 'Des changements d’extensions exécutables sont en attente.' : 'Executable extension changes are pending.' });
      const reload = async (committed: boolean) => {
        await expect(control).toBeEnabled();
        const response = page.waitForResponse(reply => new URL(reply.url()).pathname === '/api/plugins/reload' && reply.request().method() === 'POST');
        await control.press('Enter');
        const reply = await response;
        expect(reply.status(), await reply.text()).toBe(200);
        expect(reply.request().postDataJSON()).toMatchObject({ cwd: workspace.cwd, projectId: workspace.id, sessionId: session.id });
        const { reload } = await reply.json();
        expect(reload).toMatchObject({ committed, restartRequired: !committed, sessionId: session.id });
        await expect(control).toBeEnabled();
        return reload;
      };
      await mkdir(path.dirname(invalid), { recursive: true });
      try {
        await writeFile(invalid, 'export default syntax error');
        const rejected = await reload(false);
        const alert = feedback.getByRole('alert');
        await expect(alert).toContainText(fr ? 'Rechargement des extensions refusé ; aucune nouvelle génération n’a été admise.'
          : 'Executable reload was rejected; no candidate generation was admitted.');
        expect(rejected.errors).toHaveLength(1);
        await expect(alert).toContainText(`${invalid}: ${rejected.errors[0].message}`);
        await expect(pending).toBeVisible();
        await alert.scrollIntoViewIfNeeded();
        await page.screenshot({ path: testInfo.outputPath('settings-reload-rejected.png'), animations: 'disabled', caret: 'hide' });
        await closeSettings(page);
        await expect(page).toHaveURL(address);
        await expect(composer).toHaveValue(draft);
        const denied = await page.request.post(`/api/agent/sessions/${session.id}/commands/component-proof`, { data: {} });
        expect(denied.status(), await denied.text()).toBe(409);
        expect(await denied.json()).toMatchObject({ code: 'EXTENSION_COMMAND_CHANGED' });
        await expect(dialog).toHaveCount(0);
      } finally { await rm(invalid, { force: true }); }
      await page.keyboard.press('Control+,');
      await selectSettingsCategory(page, 'plugins');
      const committed = await reload(true);
      await expect(feedback.getByRole('alert')).toHaveCount(0);
      await expect(pending).toHaveCount(0);
      const success = feedback.getByText(committed.message, { exact: true });
      await expect(success).toBeVisible();
      await success.scrollIntoViewIfNeeded();
      await page.screenshot({ path: testInfo.outputPath('settings-reload-committed.png'), animations: 'disabled', caret: 'hide' });
      await closeSettings(page);
      await expect(page).toHaveURL(address);
      await expect(composer).toHaveValue(draft);
      const recovered = page.request.post(`/api/agent/sessions/${session.id}/commands/component-proof`, { data: {} });
      await expect(dialog).toContainText('HEADLESS_COMPONENT 0');
      await dialog.getByRole('button', { name: fr ? 'Annuler' : 'Cancel', exact: true }).click();
      expect(await (await recovered).json()).toEqual({ output: 'NATIVE_COMPONENT_RESULT {"status":"cancelled"}' });
      await expect(dialog).toHaveCount(0);
      await expect(composer).toHaveValue(draft);
      expect(modelPosts).toEqual([]);
      expect((await readFile(trace, 'utf8')).split('\n').filter(line => line === 'DISPOSE')).toHaveLength(2);
      return;
    }
    const cancelDraft = 'Keep draft when cancelling — été', cancelAddress = page.url();
    if (packaged) await composer.fill(cancelDraft);
    const cold=page.request.post(`/api/agent/sessions/${session.id}/commands/component-proof`,{data:{}});
    await expect(dialog).toBeVisible();await expect(dialog).toContainText('HEADLESS_COMPONENT 0');
    const before=await page.request.get(`/api/agent/sessions/${session.id}/state`).then(response=>response.json());
    expect(before.run).toBeUndefined();
    await page.reload();await expect(dialog).toBeVisible();await expect(dialog).toContainText('HEADLESS_COMPONENT 0');
    const frame=before.components[0];
    const cancelPath = `/api/agent/sessions/${session.id}/components/${frame.id}/input`;
    const resized = await page.request.post(cancelPath, { data: { revision: frame.revision, columns: 100, rows: 30 } });
    expect(resized.ok()).toBe(true);
    const resizedFrame = (await resized.json()).components[0], resizedRevision = resizedFrame.revision;
    await expect(dialog).toContainText('WIDTH 100');
    const cancel = dialog.getByRole('button', { name: fr ? 'Annuler' : 'Cancel', exact: true });
    if (packaged) {
      expect(resizedFrame.id).toBe(frame.id);
      expect(resizedRevision).toBeGreaterThan(frame.revision);
      const traceAtResize = await readFile(trace, 'utf8');
      const refused = await page.request.post(cancelPath, { data: { revision: frame.revision, keys: ['j'] } });
      expect(refused.status(), await refused.text()).toBe(409);
      expect(await refused.json()).toMatchObject({ code: 'STALE_TERMINAL_COMPONENT_INPUT' });
      const stillOpen = await page.request.get(`/api/agent/sessions/${session.id}/state`);
      expect(stillOpen.status()).toBe(200);
      const current = await stillOpen.json();
      expect(current.components).toEqual([resizedFrame]);
      expect(current.run).toBeUndefined();
      expect(await readFile(trace, 'utf8')).toBe(traceAtResize);
      await expect(dialog).toContainText('HEADLESS_COMPONENT 0 WIDTH 100');
      const response = page.waitForResponse(reply => new URL(reply.url()).pathname === cancelPath && reply.request().method() === 'POST');
      if (fr) {
        const touch = await page.context().newCDPSession(page);
        try {
          await touch.send('Emulation.setTouchEmulationEnabled', { enabled: true });
          expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
          await expect(cancel).toBeInViewport({ ratio: 1 });
          const box = (await cancel.boundingBox())!;
          expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
          const point = { x: box.x + box.width / 2, y: box.y + box.height - 2 };
          expect(await cancel.evaluate((node, { x, y }) => node.contains(document.elementFromPoint(x, y)), point)).toBe(true);
          await page.screenshot({ path: testInfo.outputPath('component-cancel-target.png'), animations: 'disabled', caret: 'hide' });
          await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
          await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
          await expect(dialog).toHaveCount(0);
          await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
          await expect(composer).not.toBeFocused();
        } finally {
          await touch.send('Emulation.setTouchEmulationEnabled', { enabled: false });
          await touch.detach();
        }
      } else {
        await cancel.focus();
        await expect(cancel).toBeFocused();
        await page.screenshot({ path: testInfo.outputPath('component-cancel-target.png'), animations: 'disabled', caret: 'hide' });
        await page.keyboard.press('Enter');
      }
      const replied = await response;
      expect(replied.status(), await replied.text()).toBe(200);
      expect(replied.request().postDataJSON()).toEqual({ revision: resizedRevision, cancelled: true });
    } else await cancel.click();
    expect(await (await cold).json()).toEqual({ output: 'NATIVE_COMPONENT_RESULT {"status":"cancelled"}' });
    await expect(dialog).toHaveCount(0);
    if (packaged) {
      await expect(page).toHaveURL(cancelAddress);
      await expect(composer).toHaveValue(cancelDraft);
      if (!fr) await expect(composer).toBeFocused();
      await page.screenshot({ path: testInfo.outputPath('component-cancel-return.png'), animations: 'disabled', caret: 'hide' });
      if (fr) {
        await composer.click();
        await expect(composer).toBeFocused();
      }
    }
    if (packaged) {
      const address = page.url();
      const draft = 'Keep this conversation draft — été';
      await composer.fill(draft);
      const createdPeer = await page.request.post('/api/sessions', { data: { cwd: workspace.cwd, title: 'Independent component session' } });
      expect(createdPeer.status()).toBe(201);
      const peer = (await createdPeer.json()).id;
      const peerState = async () => {
        const response = await page.request.get(`/api/agent/sessions/${peer}/state`);
        expect(response.status(), await response.text()).toBe(200);
        return response.json();
      };
      await page.goto(`/chat/${peer}?cwd=${encodeURIComponent(workspace.cwd)}`);
      await expect(composer).toHaveValue('');
      const detached = page.request.post(`/api/agent/sessions/${peer}/commands/component-proof`, { data: {} });
      await expect(dialog).toContainText('HEADLESS_COMPONENT 0');
      await keyboard.press('j');
      await expect(dialog).toContainText('HEADLESS_COMPONENT 1');
      const peerFrame = (await peerState()).components[0];
      await page.screenshot({path:testInfo.outputPath('package-peer-component.png'),animations:'disabled',caret:'hide'});
      await page.goBack();
      await expect(page).toHaveURL(address);
      await expect(composer).toHaveValue(draft);
      await expect(dialog).toHaveCount(0);
      expect((await peerState()).components[0]).toMatchObject({ id: peerFrame.id, output: expect.stringContaining('HEADLESS_COMPONENT 1') });
      const deleted = await page.request.delete(`/api/sessions/${peer}`);
      expect(deleted.status()).toBe(200);
      expect(await deleted.json()).toMatchObject({ deletedCount: 1 });
      expect(await (await detached).json()).toEqual({ output: 'NATIVE_COMPONENT_RESULT {"status":"cancelled"}' });
      const retired = await page.request.post(`/api/agent/sessions/${peer}/components/${peerFrame.id}/input`, { data: { revision: peerFrame.revision, keys: ['j'] } });
      expect(retired.status()).toBe(404);
      await expect(composer).toHaveValue(draft);
      await expect(dialog).toHaveCount(0);
      await page.screenshot({path:testInfo.outputPath('package-peer-deleted.png'),animations:'disabled',caret:'hide'});
    }
    if (packaged) {
      const address = page.url(), draft = 'Keep draft through trust withdrawal — été';
      await composer.fill(draft);
      const commandPath = `/api/agent/sessions/${session.id}/commands/component-proof`;
      const pending = page.request.post(commandPath, { data: {} });
      await expect(keyboard).toBeFocused();
      await keyboard.press('j');
      await expect(dialog).toContainText('HEADLESS_COMPONENT 1');
      const readState = () => page.request.get(`/api/agent/sessions/${session.id}/state`).then(response => response.json());
      const { id, revision } = (await readState()).components[0];
      const inputPath = `/api/agent/sessions/${session.id}/components/${id}/input`;
      await page.screenshot({ path: testInfo.outputPath('component-before-trust-withdrawal.png'), animations: 'disabled', caret: 'hide' });
      const trust = { data: { cwd: workspace.cwd, confirm: true } };
      try {
        const revoked = await page.request.delete('/api/workspaces/trust', trust);
        expect(revoked.status(), await revoked.text()).toBe(200);
        expect(await revoked.json()).toMatchObject({ operationTrusted: false });
        const attempt = page.waitForResponse(response => new URL(response.url()).pathname === inputPath
          && response.request().method() === 'POST');
        await keyboard.press('j');
        const refused = await attempt;
        expect(refused.request().postDataJSON()).toMatchObject({ keys: ['j'] });
        expect(refused.status(), await refused.text()).toBe(403);
        expect(await refused.json()).toMatchObject({ code: 'PROJECT_TRUST_REQUIRED' });
        expect(await (await pending).json()).toEqual({ output: 'NATIVE_COMPONENT_RESULT {"status":"cancelled"}' });
        await expect(dialog).toHaveCount(0);
        await expect(page).toHaveURL(address);
        await expect(composer).toHaveValue(draft);
        const late = await page.request.post(inputPath, { data: { revision, keys: ['j'] } });
        expect(late.status()).toBe(404);
        expect(await late.json()).toMatchObject({ code: 'TERMINAL_COMPONENT_NOT_FOUND' });
        expect((await readState()).components).toEqual([]);
        await page.screenshot({ path: testInfo.outputPath('component-after-trust-withdrawal.png'), animations: 'disabled', caret: 'hide' });
      } finally {
        const restored = await page.request.post('/api/workspaces/trust', trust);
        expect(restored.status(), await restored.text()).toBe(200);
        expect(await restored.json()).toMatchObject({ operationTrusted: true });
      }
      // Only the disposable fixture is re-approved for the existing package withdrawal control below.
      expect((await page.request.post('/api/agent/reload', { data: { cwd: workspace.cwd, projectId: workspace.id } })).ok()).toBe(true);
    }
    if (packaged) {
      const address = page.url(), draft = 'Keep draft across workspaces — été';
      const otherCwd = await mkdtemp(path.join(workspace.cwd, 'component-other-workspace-'));
      let otherSession: string | undefined;
      try {
        const refusal = await page.request.delete('/api/workspaces/trust', { data: { cwd: otherCwd, confirm: true } });
        expect(refusal.status(), await refusal.text()).toBe(200);
        expect(await refusal.json()).toMatchObject({ operationTrusted: false });
        const validated = await page.request.post('/api/workspaces/validate', { data: { cwd: otherCwd } });
        expect(validated.status(), await validated.text()).toBe(200);
        const other = await validated.json();
        expect(other).toMatchObject({ cwd: otherCwd, operationTrusted: false });
        expect(other.id).not.toBe(workspace.id);
        const created = await page.request.post('/api/sessions', { data: { cwd: otherCwd, title: 'Separate workspace' } });
        expect(created.status(), await created.text()).toBe(201);
        const { id } = await created.json();
        otherSession = id;
        const state = async (id: string) => {
          const response = await page.request.get(`/api/agent/sessions/${id}/state`);
          expect(response.status(), await response.text()).toBe(200);
          return response.json();
        };
        await composer.fill(draft);
        const pending = page.request.post(`/api/agent/sessions/${session.id}/commands/component-proof`, { data: {} });
        await expect(dialog).toContainText('HEADLESS_COMPONENT 0');
        const frame = (await state(session.id)).components[0];
        const route = `/chat/${id}?cwd=${encodeURIComponent(otherCwd)}`;
        await page.goto(route);
        await expect(page).toHaveURL(new URL(route, address).href);
        await expect(page.locator('.chat-toolbar').getByText('Separate workspace', { exact: true })).toBeVisible();
        await expect(composer).toHaveValue('');
        await expect(dialog).toHaveCount(0);
        expect((await state(session.id)).components[0]).toMatchObject({ id: frame.id, cwd: workspace.cwd });
        expect((await state(id)).components).toEqual([]);
        const reload = await page.request.post('/api/plugins/reload', { data: { cwd: otherCwd, projectId: other.id, sessionId: id } });
        expect(reload.status(), await reload.text()).toBe(200);
        expect((await reload.json()).reload).toMatchObject({ committed: true, sessionId: id, errors: [] });
        expect(await (await pending).json()).toEqual({ output: 'NATIVE_COMPONENT_RESULT {"status":"cancelled"}' });
        const late = await page.request.post(`/api/agent/sessions/${session.id}/components/${frame.id}/input`, { data: { revision: frame.revision, keys: ['j'] } });
        expect(late.status()).toBe(404);
        expect(await late.json()).toMatchObject({ code: 'TERMINAL_COMPONENT_NOT_FOUND' });
        const untouched = await state(id);
        expect(untouched.run).toBeUndefined();
        expect(untouched.session.messages).toEqual([]);
        expect((await page.request.get(`/api/workspaces/trust?cwd=${encodeURIComponent(otherCwd)}`).then(response => response.json())).operationTrusted).toBe(false);
        await page.screenshot({ path: testInfo.outputPath('component-other-workspace.png'), animations: 'disabled', caret: 'hide' });
        await page.goBack();
        await expect(page).toHaveURL(address);
        await expect(composer).toHaveValue(draft);
        await expect(dialog).toHaveCount(0);
        await page.screenshot({ path: testInfo.outputPath('component-workspace-return.png'), animations: 'disabled', caret: 'hide' });
      } finally {
        if (otherSession) await page.request.delete(`/api/sessions/${otherSession}`);
        await rm(otherCwd, { recursive: true, force: true });
        expect((await page.request.post('/api/agent/reload', { data: { cwd: workspace.cwd, projectId: workspace.id } })).ok()).toBe(true);
      }
    }
    const removed=page.request.post(`/api/agent/sessions/${session.id}/commands/component-proof`,{data:{}});
    await expect(dialog).toBeVisible();
    const old=await page.request.get(`/api/agent/sessions/${session.id}/state`).then(response=>response.json());
    if (packaged) {
      await removePackage();
      await expect(dialog).toBeVisible(); // Catalogue mutation alone does not retire the running generation.
    }
    expect((await page.request.post('/api/agent/reload',{data:{cwd:workspace.cwd,projectId:workspace.id}})).ok()).toBe(true);
    expect((await removed).ok()).toBe(true);await expect(dialog).toHaveCount(0);
    const late = await page.request.post(`/api/agent/sessions/${session.id}/components/${old.components[0].id}/input`, { data: { revision: old.components[0].revision, keys: ['j'] } });
    expect(late.status()).toBe(404);
    expect(await page.evaluate(()=>(window as unknown as {componentExecuted?:boolean}).componentExecuted)).toBeUndefined();
    const state=await page.request.get(`/api/agent/sessions/${session.id}/state`).then(response=>response.json());
    expect(state.components).toEqual([]);expect(state.run).toBeUndefined();expect(state.session.messages).toEqual([]);expect(modelPosts).toEqual([]);
    const receipts = (await readFile(trace, 'utf8')).trim().split('\n');
    expect(receipts.filter(line => line === 'DISPOSE')).toHaveLength(packaged ? 6 : 3);
    expect(receipts.filter(line => line === '"j"')).toHaveLength(packaged ? 6 : 4);
    if (packaged) {
      const missing = await page.request.post(`/api/agent/sessions/${session.id}/commands/component-proof`, {data:{}});
      expect(missing.status()).toBe(404);
      await expect(dialog).toHaveCount(0);
      await expect(page).toHaveURL(new RegExp(`/chat/${session.id}\\?cwd=`));
      await page.screenshot({path:testInfo.outputPath('package-withdrawn.png'),animations:'disabled',caret:'hide'});
    }
  } finally {
    if (packageKey) await removePackage();
    if (packaged) await rm(source,{recursive:true,force:true});
    else await rm(extension,{force:true});
    await rm(trace,{force:true});
    await page.request.post('/api/agent/reload',{data:{cwd:workspace.cwd,projectId:workspace.id}});
  }
});
