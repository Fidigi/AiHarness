import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { EncryptedCredentialStore, ProviderCredentialService } from '@ai-harness/core';
import { start, stop } from '../packages/server/src/index.js';
import { expect, test } from './fixtures/test-budget';
import { closeSettings, selectModelSettings } from './fixtures/settings-navigation';

test('extension OAuth Settings requires a confirmed current choice before encrypted enrollment',async({page})=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'aih-ext-oauth-settings-')),cwd=path.join(root,'work'),dataDir=path.join(root,'data');
  const secret='SYNTHETIC_BROWSER_OAUTH_PRIVATE',master='synthetic-settings-chooser-master',trace=path.join(root,'login.txt');
  const saved=Object.fromEntries(['AI_HARNESS_AUTH_TOKEN','AI_HARNESS_ADMIN_TOKEN','AI_HARNESS_MASTER_KEY'].map(key=>[key,process.env[key]]));
  Object.assign(process.env,{AI_HARNESS_AUTH_TOKEN:'chooser-user',AI_HARNESS_ADMIN_TOKEN:'chooser-admin',AI_HARNESS_MASTER_KEY:master});
  try{
    await mkdir(cwd);await mkdir(path.join(dataDir,'extensions'),{recursive:true});
    await writeFile(path.join(dataDir,'extensions','browser-chooser.mjs'),`import {MockProvider} from '@ai-harness/core';import {appendFile} from 'node:fs/promises';
      export default api=>{
       api.registerProvider('browser-chooser',{create:config=>new MockProvider(config)});
       let attempt=0;
       api.registerOAuthProvider('browser-chooser',{name:'Synthetic browser issuer',login:async({signal})=>{
        if(++attempt===1){await new Promise(resolve=>{const cancel=()=>resolve();signal.addEventListener('abort',cancel,{once:true});if(signal.aborted)cancel();void appendFile(${JSON.stringify(trace)},'pending\\n');});
          await appendFile(${JSON.stringify(trace)},'cancelled\\n');signal.throwIfAborted();}
        await appendFile(${JSON.stringify(trace)},'login\\n');return {version:1,type:'oauth',accessToken:${JSON.stringify(secret)}};
       },refreshToken:async()=>{throw Error('Unsolicited refresh');},getApiKey:()=>{throw Error('Unsolicited key mapping');}});
      };`);
    const server=await start({port:0,host:'127.0.0.1',dataDir,defaultCwd:cwd,allowedRoots:[cwd],webRoot:path.resolve('packages/web/dist'),enableMockProvider:true});
    const base=`http://127.0.0.1:${server.port}`;
    expect((await page.request.post(`${base}/api/auth/login`,{data:{token:'chooser-admin'}})).status()).toBe(200);
    expect((await page.request.post(`${base}/api/workspaces/trust`,{data:{cwd,confirm:true}})).status()).toBe(200);
    const created=await page.request.post(`${base}/api/sessions`,{data:{cwd,title:'OAuth view'}});expect(created.status()).toBe(201);const {id}=await created.json();
    await page.addInitScript(()=>localStorage.setItem('ai-harness-locale','en'));
    await page.goto(`${base}/chat/${id}?cwd=${encodeURIComponent(cwd)}`);
    await expect(page.getByRole('textbox',{name:'Message composer',exact:true})).toBeVisible();
    const choose=async()=>{
      await page.getByRole('button',{name:'Settings',exact:true}).click();await selectModelSettings(page,'provider-lifecycle');
      await page.getByText('Extension OAuth',{exact:true}).click();
      await page.getByRole('combobox',{name:'Extension OAuth provider',exact:true}).selectOption({label:'Synthetic browser issuer (browser-chooser)'});
    };
    await choose();
    await expect(readFile(trace,'utf8')).rejects.toMatchObject({code:'ENOENT'});
    const enroll=page.getByRole('button',{name:'Enroll OAuth credential',exact:true});
    page.once('dialog',dialog=>dialog.dismiss());await enroll.click();await expect(readFile(trace,'utf8')).rejects.toMatchObject({code:'ENOENT'});
    page.once('dialog',dialog=>dialog.accept());await enroll.click();
    const readTrace=()=>readFile(trace,'utf8').catch(()=>undefined);
    await expect.poll(readTrace).toBe('pending\n');await closeSettings(page);
    await expect.poll(readTrace).toBe('pending\ncancelled\n');
    const file=path.join(dataDir,'credentials.enc');await expect(readFile(file,'utf8')).rejects.toMatchObject({code:'ENOENT'});
    await choose();page.once('dialog',dialog=>dialog.accept());await enroll.click();
    await expect(page.getByText('New encrypted credential saved.',{exact:true})).toBeVisible();
    expect(await readFile(trace,'utf8')).toBe('pending\ncancelled\nlogin\n');
    const store=new EncryptedCredentialStore(file,master);await store.load();
    expect(new ProviderCredentialService({store}).readStoredCredential('browser-chooser')).toMatchObject({type:'oauth',accessToken:secret});
    expect(await readFile(file,'utf8')).not.toContain(secret);await expect(page.locator('body')).not.toContainText(secret);
    expect((await(await page.request.get(`${base}/api/agent/sessions/${id}/state`)).json()).run).toBeUndefined();
  }finally{
    await stop();for(const [key,value] of Object.entries(saved)){if(value===undefined)delete process.env[key];else process.env[key]=value;}
    await rm(root,{recursive:true,force:true});
  }
});
