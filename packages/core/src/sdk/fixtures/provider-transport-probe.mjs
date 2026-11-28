import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createAgentSession, ExtensionRegistry, OpenAiProvider, ProviderCredentialService, CredentialRedactor, JsonlSessionStore, createExtensionHostContext, readExtensionCatalogue, createExtensionHostEditor, createExtensionHostSession } from '@ai-harness/core';

const root = await mkdtemp(path.join(os.tmpdir(), 'aih-sdk-wire-')), registry = new ExtensionRegistry(), redactor = new CredentialRedactor();
const phases = [], events = []; let api, sdk, transmitted, oauthSessionId;
const oauthCalls=[];
const wire = createServer(async (request, response) => {
  let body = ''; for await (const chunk of request) body += chunk;
  assert.equal(request.headers.authorization, oauthSessionId ? 'Bearer mapped-SDK_REFRESHED_PRIVATE' : 'Bearer SDK_NEW_PRIVATE');
  transmitted = JSON.parse(body); assert.equal(transmitted.model,oauthSessionId?'synthetic-account-chat':'gpt-4o');assert.equal(transmitted.metadata.nativeWire, 'SDK_PAYLOAD');
  response.setHeader('Content-Type', 'text/event-stream'); response.setHeader('x-native-response', 'SDK_RESPONSE');
  response.end('data: ' + JSON.stringify({ vendor: 'SDK_RAW_EVENT', choices: [{ delta: { content: 'SDK_NATIVE_TRANSPORT SDK_NEW_PRIVATE' }, finish_reason: 'stop' }], usage: { prompt_tokens: 2, completion_tokens: 1, total_tokens: 3 } }) + '\n\ndata: [DONE]\n\n');
});
try {
  await new Promise(resolve => wire.listen(0, '127.0.0.1', resolve));
  await registry.load('sdk-wire', value => { api = value; });
  const credentials = new ProviderCredentialService({redactor});
  const oauth = api.registerOAuthProvider('sdk-explicit',{name:'Synthetic SDK account',login:async()=>{oauthCalls.push('login');return {version:1,type:'oauth',accessToken:'SDK_EXPIRED_PRIVATE',refreshToken:'SDK_REFRESH_PRIVATE',expiresAt:1};},refreshToken:async()=>{oauthCalls.push('refresh');return {version:1,type:'oauth',accessToken:'SDK_REFRESHED_PRIVATE',expiresAt:Date.now()+3600000};},getApiKey:current=>{oauthCalls.push('key');return 'mapped-'+current.accessToken;},modifyModels:(models,current)=>{oauthCalls.push('project');assert.equal(current.accessToken,'SDK_PROJECTION_PRIVATE');return models.map(row=>({...row,id:'synthetic-account-chat',name:'Synthetic account chat'}));}});
  let renderCalls=0;const removeMarkdown=api.registerMarkdownRenderer(event=>{renderCalls++;assert.equal(event.cwd,root);return 'SDK_DISPLAY_ONLY';});
  api.before('before:provider:request', event => { assert.equal(event.payload.model, oauthSessionId?'synthetic-account-chat':'gpt-4o'); phases.push('request'); return { payload: { ...event.payload, metadata: { nativeWire: 'SDK_PAYLOAD' } } }; });
  api.before('before:provider:headers', async event => {
    assert.equal(event.headers.authorization,'Bearer SDK_ORIGINAL_PRIVATE'); phases.push('headers');
    if (!oauthSessionId) return {headers:{...event.headers,authorization:'Bearer SDK_NEW_PRIVATE'}};
    const host={scope:{sessionId:oauthSessionId,cwd:root},signal:event.signal,authorize:scope=>scope.sessionId===event.sessionId && scope.cwd===event.cwd,enroll:value=>redactor.add(value)};
    const active=oauth.createSession(host);await credentials.setOAuth('sdk-explicit',await active.login(),false);
    const current=await credentials.resolve('sdk-explicit',{env:{},signal:active.signal,oauthRefresh:(value,signal)=>oauth.createSession({...host,signal}).refreshToken(value)});
    return {headers:{...event.headers,authorization:'Bearer '+await active.getApiKey(current.credential)}};
  });
  api.on('provider:transport:response', event => { assert.equal(event.status, 200); assert.equal(event.headers['x-native-response'], 'SDK_RESPONSE'); phases.push('response'); });
  api.on('provider:transport:event', event => { assert.equal(event.api, 'openai-completions'); assert.equal(event.data.vendor, 'SDK_RAW_EVENT'); assert.ok(Object.isFrozen(event.data.choices[0].delta)); phases.push('event'); });
  const config = { type: 'openai', model: 'gpt-4o', apiKey: 'SDK_ORIGINAL_PRIVATE', transport: 'sse', baseUrl: 'http://127.0.0.1:' + wire.address().port };
  // Synthetic declared chat cache profile on the real completions adapter, not a vendor TTL claim.
  const provider=new OpenAiProvider(config);
  let declarations=[{id:'gpt-4o',name:'Synthetic cache profile',api:'openai-completions',capabilities:{imageInput:false,reasoning:false,toolCalls:true},pricing:{inputPerMillion:1,outputPerMillion:1,cacheReadPerMillion:0.1,cacheWritePerMillion:1},promptCache:{short:11}}];provider.getPublishedModels=()=>structuredClone(declarations);
  let warmDecisions=0;api.before('before:cache:warm',decision=>{assert.equal(decision.phase,'idle');return {action:++warmDecisions===1?'warm':'stop'};});
  sdk = await createAgentSession({ cwd: root, provider: { kind: 'instance', name: 'openai', provider }, extensionRegistry: registry,
    store: new JsonlSessionStore(path.join(root, 'sessions')), auth: { redactor }, isProjectTrusted: () => true, runDefaults: { systemPrompt: 'SDK_CACHED_PROMPT', allowedTools: [], maxRetries: 0 } });
  sdk.subscribe(event => { events.push(event); });
  await sdk.setModel('gpt-4o');
  const result = await sdk.promptAndWait('native SDK input',{cacheWarming:'off'}); assert.equal(result.phase, 'completed', JSON.stringify(result));
  const catalogue=readExtensionCatalogue(registry,[{provider:'openai',id:'gpt-4o',name:'Native cached model'}],['openai/gpt-4o']);
  const context = createExtensionHostContext({ scope: {sessionId:result.sessionId,cwd:root}, signal:new AbortController().signal,
    authorize:()=>true, read:()=>({catalogue,systemPrompt:'SDK_CACHED_PROMPT',tokens:null,contextWindow:null}) });
  let draft={text:'Native caller draft',cursor:'Native caller draft'.length,revision:0};
  const editor=createExtensionHostEditor({scope:{sessionId:result.sessionId,cwd:root},signal:new AbortController().signal,authorize:()=>true,read:()=>draft,apply:action=>{if(action.revision!==draft.revision)return false;draft={text:action.text,cursor:action.text.length,revision:draft.revision+1};return true;}});
  assert.equal((await editor.read()).status,'accepted');assert.equal((await editor.apply({kind:'replace',text:'Explicit caller edit',revision:0})).status,'accepted');assert.equal(draft.text,'Explicit caller edit');assert.equal((await editor.apply({kind:'replace',text:'Stale',revision:0})).status,'refused');
  assert.deepEqual(await context.read(),{status:'accepted',state:{catalogue,systemPrompt:'SDK_CACHED_PROMPT',tokens:null,contextWindow:null}});
  assert.ok(transmitted.messages.some(message=>message.role==='system'&&message.content==='SDK_CACHED_PROMPT'));
  assert.deepEqual(phases, ['request', 'headers', 'response', 'event']); assert.equal(transmitted.model, 'gpt-4o');
  assert.equal(sdk.messages().at(-1).content, 'SDK_NATIVE_TRANSPORT [REDACTED]'); assert.equal(sdk.messages().at(-1).usage.totalTokens, 3);
  assert.equal(config.apiKey, 'SDK_ORIGINAL_PRIVATE');
  assert.equal(renderCalls,0);const revision=registry.getMarkdownRevision();assert.equal(renderCalls,0);
  assert.deepEqual(await registry.renderMarkdown('SDK native text',{scope:{sessionId:result.sessionId,cwd:root},signal:new AbortController().signal,authorize:()=>true}),{text:'SDK_DISPLAY_ONLY',revision});assert.equal(renderCalls,1);removeMarkdown();assert.notEqual(registry.getMarkdownRevision(),revision);
  assert.equal(sdk.messages().at(-1).content,'SDK_NATIVE_TRANSPORT [REDACTED]');
  // A borrowed registry didn't perform OAuth on construction, the first physical prompt or passive reads.
  registry.getOAuthProviders();assert.deepEqual(oauthCalls,[]);oauthSessionId=result.sessionId;
  const projection=oauth.createSession({scope:{sessionId:oauthSessionId,cwd:root},signal:new AbortController().signal,authorize:scope=>scope.sessionId===sdk.snapshot().id&&scope.cwd===root,enroll:value=>redactor.add(value)});
  declarations=await projection.projectModels(declarations,{version:1,type:'oauth',accessToken:'SDK_PROJECTION_PRIVATE'});assert.deepEqual(oauthCalls,['project']);assert.equal(declarations.length,1);await sdk.setModel(declarations[0].id);
  let work;const commandSession=createExtensionHostSession({scope:{sessionId:result.sessionId,cwd:root},signal:new AbortController().signal,authorize:()=>sdk.snapshot().id===result.sessionId,capturePending:()=>work,apply:()=>{throw Error('Wait invoked a mutation');}});
  const secondPrompt=sdk.promptAndWait('explicit synthetic SDK login',{cacheWarming:'idle'});work=secondPrompt.then(()=>{work=undefined;});assert.deepEqual(await commandSession.waitForIdle(),{status:'accepted',sessionId:result.sessionId});
  const second=await secondPrompt;assert.equal(second.phase,'completed',JSON.stringify(second));assert.deepEqual(oauthCalls,['project','login','refresh','key']);assert.deepEqual(phases.slice(4),['request','headers','response','event']);
  const beforeWarm=JSON.stringify(sdk.messages());
  const deadline=Date.now()+4000;let receipt;
  while(!receipt && Date.now()<deadline){receipt=(await sdk.history()).find(row=>row.customType==='provider.cache_warm');if(!receipt)await new Promise(done=>setTimeout(done,20));}
  assert.ok(receipt,'Missing native idle warm receipt');assert.equal(receipt.data.usage.outputTokens,1);assert.equal(receipt.data.extensionOverride,true);assert.equal(transmitted.max_tokens,1);assert.equal(JSON.stringify(sdk.messages()),beforeWarm);
  assert.deepEqual(oauthCalls,['project','login','refresh','key','login','refresh','key']);assert.deepEqual(phases.slice(8),['request','headers','response','event']);
  const disk = await readFile(path.join(root, 'sessions', result.sessionId + '.jsonl'), 'utf8');
  assert.ok(!disk.includes('SDK_DISPLAY_ONLY'));assert.ok(!/SDK_ORIGINAL_PRIVATE|SDK_NEW_PRIVATE|SDK_EXPIRED_PRIVATE|SDK_REFRESH_PRIVATE|SDK_REFRESHED_PRIVATE|SDK_PROJECTION_PRIVATE/.test(disk + JSON.stringify([sdk.exportSession(), events])));
  process.stdout.write('PUBLIC_SDK_NATIVE_TRANSPORT_OK\n');
} finally {
  await sdk?.dispose(); await registry.unloadAll();
  await new Promise(resolve => { wire.close(resolve); wire.closeAllConnections(); }); await rm(root, { recursive: true, force: true });
}
