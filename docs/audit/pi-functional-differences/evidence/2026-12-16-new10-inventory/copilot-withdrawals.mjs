// Both released account filters and native encrypted restart. No live accounts or prompts.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { GitHubCopilotProvider, EncryptedCredentialStore, ProviderCredentialService, exchangeGitHubCopilotToken,
  collectProviderModelCatalog, flattenModelCatalog, resolveModelScope } from '/app/packages/core/dist/index.js';
import { resolveGitHubCopilotSubscription } from '/app/packages/server/dist/runtime/github-copilot.js';
const pins = await Promise.all(['old','new'].map(async pin =>
  (await import(`/${pin}/node_modules/@earendil-works/pi-ai/dist/providers/github-copilot.js`)).githubCopilotProvider()));
const name = 'github-copilot', removed = ['claude-opus-5','gpt-5.6-terra'];
const ids = models => models.map(model => model.id);
assert.deepEqual(ids(pins[0].getModels()).filter(id => !ids(pins[1].getModels()).includes(id)).sort(), removed);
const root = await mkdtemp('/tmp/withdraw-');
const master = 'disposable-copilot-model-store', access = 'synthetic-only-copilot', grant = 'synthetic-github-grant';
let calls = 0, startups = 0;
const approved = process.argv.includes('--approved');
try {
  for (const [prior, next] of [[removed[0],'claude-opus-5.5'],[removed[1],'gpt-6.1-terra']]) {
    const agent = `${root}/${prior}`, cwd = `${root}/work-${prior}`;
    await mkdir(agent); await mkdir(cwd);
    const credentials = new ProviderCredentialService({ store: new EncryptedCredentialStore(`${agent}/credentials.enc`, master) });
    await credentials.load();
    const provider = new GitHubCopilotProvider({ type:name, model:next }, async () => credentials.readStoredCredential(name));
    const catalogue = async discover => flattenModelCatalog(await collectProviderModelCatalog(new Map([[name,provider]]), {discover}));
    const liveIds = rows => ids(rows.filter(row => row.available));
    const pattern = `${name}/**`;
    const rpc = (args, saved, allowed, refusal) => {
      startups++;
      const records = [{ type:'get_state', id:'state' }, { type:'get_available_models', id:'menu' }];
      if (saved) records.push({type:'cycle_model',id:'cycle'},{type:'set_model',id:'set',provider:name,modelId:prior});
      const child = spawnSync(process.execPath, ['/app/packages/cli/dist/index.js','--mode','rpc','--approve','--no-context-files',
        '--no-tools','--no-extensions','--session-dir',`${agent}/sessions`,...args], { cwd, encoding:'utf8', timeout:12000,
        input:records.map(row => JSON.stringify(row)).join('\n')+'\n', env:{ PATH:process.env.PATH, HOME:root, NO_COLOR:'1',
          AI_HARNESS_AGENT_DIR:agent, AI_HARNESS_MASTER_KEY:master, AI_HARNESS_DEFAULT_PROVIDER:name } });
      assert(![access,grant,master].some(secret => (child.stdout+child.stderr).includes(secret)));
      if (refusal) {
        assert.notEqual(child.status, 0); assert.equal(child.signal, null); assert.match(child.stderr, refusal);
        assert.equal(child.stdout, ''); return;
      }
      assert.equal(child.status, 0, child.signal ?? child.stderr);
      const rows = child.stdout.trim().split('\n').map(line => JSON.parse(line));
      const active = rows.find(row=>row.id==='state').data.model;
      const menu = ids(rows.find(row=>row.id==='menu').data.models.filter(row=>row.provider===name));
      const cycle = rows.find(row=>row.id==='cycle')?.data?.model?.id;
      const set = rows.find(row=>row.id==='set')?.success;
      console.log({prior,args,saved,active:active.id,listed:menu.length,cycle,set});
      assert.equal(active.provider, name);
      assert.deepEqual(menu.toSorted(), approved ? allowed.filter(id=>id!==prior) : ids(provider.getPublishedModels()).toSorted());
      if (saved) {
        assert.equal(set, !approved || allowed.includes(prior));
        if (approved) assert.equal(cycle, undefined);
      }
      return active.id;
    };
    assert.equal(provider.isModelDiscoveryAuthoritative(), true);
    assert.deepEqual(liveIds(await catalogue(false)), []);
    for (const account of [[next,prior],[prior],[next]]) {
      const receipt = await exchangeGitHubCopilotToken(grant, {fetcher:async url => {
        calls++;
        if (String(url) === 'https://api.github.com/copilot_internal/v2/token') return Response.json({token:access,expires_at:Math.floor(Date.now()/1000)+3600});
        assert.equal(String(url),'https://api.individual.githubcopilot.com/models');
        return Response.json({data:[next,prior].map(id=>({id,model_picker_enabled:true,policy:{state:account.includes(id)?'enabled':'disabled'}}))});
      }});
      assert.deepEqual(receipt.availableModelIds,account);
      await credentials.setOAuth(name,{accessToken:access,refreshToken:grant,expiresAt:receipt.expiresAt,
        subscription:{provider:name,availableModelIds:receipt.availableModelIds}});
      const released = pins.map(pin => ids(pin.filterModels(pin.getModels(), {type:'oauth',availableModelIds:account})));
      assert.deepEqual(released[0].toSorted(), account.toSorted());
      assert.deepEqual(released[1],account.filter(id=>id!==prior));
      const rows = await catalogue(true);
      const available = liveIds(rows);
      const matches = resolveModelScope([pattern], rows.filter(row=>row.available)).models.map(item=>item.model.id);
      const server = await resolveGitHubCopilotSubscription(credentials, new AbortController().signal);
      console.log({prior,account,released,available,matches,server:server?.model});
      assert.deepEqual(available.toSorted(), (approved ? released[1] : account).toSorted()); assert.deepEqual(matches,available);
      assert.equal(server.model,available[0]);
      const settings = `${agent}/settings.json`;
      await writeFile(settings, '{}');
      assert.equal(rpc([],false,account,available.length ? undefined : /requires an explicit model/),available[0]);
      if (approved || account.length===2) {
        const denied = account.includes(prior) ? undefined : /unavailable/;
        assert.equal(rpc(['--model',`${name}/${prior}`],false,account,denied), denied ? undefined : prior);
        if (approved) assert.equal(rpc(['--models',`${name}/${prior}`],false,account,denied), denied ? undefined : prior);
      }
      const config = JSON.stringify({enabledModels:[pattern]}); await writeFile(settings,config);
      const result = rpc([],true,account,available.length ? undefined : /No models match/);
      assert.equal(result,available[0]);
      if (!account.includes(prior)) {
        let attempts = 0;
        globalThis.fetch = async () => { attempts++; throw new Error('Unwanted inference'); };
        await assert.rejects(() => provider.chat([], { model:prior }), /GitHub Copilot request failed/);
        assert.equal(attempts,0);
      }
      assert.equal(await readFile(settings,'utf8'),config);
    }
  }
  assert.equal(calls,12); assert.equal(startups, approved ? 24 : 14); console.log({calls, startups});
} finally { await rm(root,{force:true,recursive:true}); }
