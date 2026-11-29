import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { EncryptedCredentialStore, ProviderCredentialService } from '@ai-harness/core';
import { start, stop } from '../packages/server/src/index.js';
import { expect, test } from './fixtures/test-budget';
import { closeSettings, selectModelSettings } from './fixtures/settings-navigation';

for(const isolated of [false,true])test(`extension OAuth Settings requires a confirmed current choice (${isolated?'isolated':'shared'} registry)`,async({page})=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'aih-ext-oauth-settings-')),cwd=path.join(root,'work'),dataDir=path.join(root,'data');
  const secret='SYNTHETIC_BROWSER_OAUTH_PRIVATE',code='SYNTHETIC_PRIVATE_CODE',master='synthetic-settings-chooser-master',trace=path.join(root,'login.txt');
  const saved=Object.fromEntries(['AI_HARNESS_AUTH_TOKEN','AI_HARNESS_ADMIN_TOKEN','AI_HARNESS_MASTER_KEY'].map(key=>[key,process.env[key]]));
  Object.assign(process.env,{AI_HARNESS_AUTH_TOKEN:'chooser-user',AI_HARNESS_ADMIN_TOKEN:'chooser-admin',AI_HARNESS_MASTER_KEY:master});
  try{
    await mkdir(cwd);await mkdir(path.join(dataDir,'extensions'),{recursive:true});
    const extension=path.join(dataDir,'extensions','browser-chooser.mjs');
    const module=`import {MockProvider} from '@ai-harness/core';import {appendFile} from 'node:fs/promises';
      export default api=>{
       api.registerCommand('reload-oauth-test',{description:'Reload issuer',handler:async(_args,ctx)=>(await ctx.hostControl.session.apply({kind:'reload'})).status});
       api.registerProvider('browser-chooser',{create:config=>new MockProvider(config)});
       api.registerOAuthProvider('browser-chooser',{name:'Synthetic browser issuer',login:async({signal,prompt,notify})=>{
        await appendFile(${JSON.stringify(trace)},'pending\\n');
        let answer;try{await notify('Synthetic authorization step');answer=await prompt('Private authorization code');}
        catch(error){if(signal.aborted)await appendFile(${JSON.stringify(trace)},'cancelled\\n');throw error;}
        if(answer!==${JSON.stringify(code)})throw Error('Wrong synthetic code');
        await notify('Received: '+answer);
        await appendFile(${JSON.stringify(trace)},'login\\n');return {version:1,type:'oauth',accessToken:${JSON.stringify(secret)}};
       },refreshToken:async()=>{throw Error('Unsolicited refresh');},getApiKey:()=>{throw Error('Unsolicited key mapping');}});
      };`;
    await writeFile(extension,module);
    const server=await start({port:0,host:'127.0.0.1',dataDir,defaultCwd:cwd,allowedRoots:[cwd],webRoot:path.resolve('packages/web/dist'),enableMockProvider:true});
    const base=`http://127.0.0.1:${server.port}`;
    expect((await page.request.post(`${base}/api/auth/login`,{data:{token:'chooser-admin'}})).status()).toBe(200);
    expect((await page.request.post(`${base}/api/workspaces/trust`,{data:{cwd,confirm:true}})).status()).toBe(200);
    const created=await page.request.post(`${base}/api/sessions`,{data:{cwd,title:'OAuth view'}});expect(created.status()).toBe(201);const {id}=await created.json();
    const issuer=isolated?'Isolated browser issuer':'Synthetic browser issuer';
    if(isolated){
      await writeFile(extension,module.replace('Synthetic browser issuer',issuer));
      const reload=await page.request.post(`${base}/api/agent/sessions/${id}/commands/reload-oauth-test`,{data:{acceptSessionReload:true}});
      expect(reload.status()).toBe(200);
      expect(await reload.json()).toEqual({output:'accepted',extensionsReloaded:true});
    }
    await page.addInitScript(()=>localStorage.setItem('ai-harness-locale','en'));
    await page.goto(`${base}/chat/${id}?cwd=${encodeURIComponent(cwd)}`);
    await expect(page.getByRole('textbox',{name:'Message composer',exact:true})).toBeVisible();
    const choose=async()=>{
      await page.getByRole('button',{name:'Settings',exact:true}).click();await selectModelSettings(page,'provider-lifecycle');
      await page.getByText('Extension OAuth',{exact:true}).click();
      await page.getByRole('combobox',{name:'Extension OAuth provider',exact:true}).selectOption({label:`${issuer} (browser-chooser)`});
    };
    await choose();
    await expect(readFile(trace,'utf8')).rejects.toMatchObject({code:'ENOENT'});
    const enroll=page.getByRole('button',{name:'Enroll OAuth credential',exact:true});
    page.once('dialog',dialog=>dialog.dismiss());await enroll.click();await expect(readFile(trace,'utf8')).rejects.toMatchObject({code:'ENOENT'});
    page.once('dialog',dialog=>dialog.accept());await enroll.click();
    const readTrace=()=>readFile(trace,'utf8').catch(()=>undefined);
    const input=page.getByLabel('Private authorization code',{exact:true});
    await expect(input).toHaveAttribute('type','password');await expect(page.getByText('Synthetic authorization step',{exact:true})).toBeVisible();
    await input.fill('ABANDONED_SYNTHETIC_CODE');await closeSettings(page);
    await expect.poll(readTrace).toBe('pending\ncancelled\n');
    const file=path.join(dataDir,'credentials.enc');await expect(readFile(file,'utf8')).rejects.toMatchObject({code:'ENOENT'});
    await choose();
    page.once('dialog',dialog=>dialog.accept());await enroll.click();
    await expect(input).toBeVisible();
    expect((await page.request.post(`${base}/api/provider-registry/extension-oauth/prompt/00000000-0000-0000-0000-000000000000`,{data:{value:'unowned'}})).status()).toBe(404);
    const reply=page.waitForResponse(response=>response.url().includes('/extension-oauth/prompt/') && response.request().method()==='POST');
    await input.fill(code);await page.getByRole('button',{name:'Submit private code',exact:true}).click();
    const answered=await reply;expect(answered.status()).toBe(204);
    await expect(page.getByText('New encrypted credential saved.',{exact:true})).toBeVisible();
    expect((await page.request.post(answered.url(),{data:{value:'replayed'}})).status()).toBe(404);
    await expect(page.locator('body')).not.toContainText(code);
    expect(await readFile(trace,'utf8')).toBe('pending\ncancelled\npending\nlogin\n');
    const store=new EncryptedCredentialStore(file,master);await store.load();
    expect(new ProviderCredentialService({store}).readStoredCredential('browser-chooser')).toMatchObject({type:'oauth',accessToken:secret});
    expect(await readFile(file,'utf8')).not.toMatch(/SYNTHETIC_BROWSER_OAUTH_PRIVATE|SYNTHETIC_PRIVATE_CODE/);await expect(page.locator('body')).not.toContainText(secret);
    const state=await (await page.request.get(`${base}/api/agent/sessions/${id}/state`)).json();expect(state.run).toBeUndefined();expect(JSON.stringify(state)).not.toContain(code);
  }finally{
    await stop();for(const [key,value] of Object.entries(saved)){if(value===undefined)delete process.env[key];else process.env[key]=value;}
    await rm(root,{recursive:true,force:true});
  }
});
