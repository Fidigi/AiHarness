import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createAgentSession, ExtensionRegistry, OpenAiProvider, CredentialRedactor, JsonlSessionStore, createExtensionHostContext, readExtensionCatalogue, createExtensionHostEditor } from '@ai-harness/core';

const root = await mkdtemp(path.join(os.tmpdir(), 'aih-sdk-wire-')), registry = new ExtensionRegistry(), redactor = new CredentialRedactor();
const phases = [], events = []; let api, sdk, transmitted;
const wire = createServer(async (request, response) => {
  let body = ''; for await (const chunk of request) body += chunk;
  assert.equal(request.headers.authorization, 'Bearer SDK_NEW_PRIVATE');
  transmitted = JSON.parse(body); assert.equal(transmitted.metadata.nativeWire, 'SDK_PAYLOAD');
  response.setHeader('Content-Type', 'text/event-stream'); response.setHeader('x-native-response', 'SDK_RESPONSE');
  response.end('data: ' + JSON.stringify({ vendor: 'SDK_RAW_EVENT', choices: [{ delta: { content: 'SDK_NATIVE_TRANSPORT SDK_NEW_PRIVATE' }, finish_reason: 'stop' }], usage: { prompt_tokens: 2, completion_tokens: 1, total_tokens: 3 } }) + '\n\ndata: [DONE]\n\n');
});
try {
  await new Promise(resolve => wire.listen(0, '127.0.0.1', resolve));
  await registry.load('sdk-wire', value => { api = value; });
  let renderCalls=0;const removeMarkdown=api.registerMarkdownRenderer(event=>{renderCalls++;assert.equal(event.cwd,root);return 'SDK_DISPLAY_ONLY';});
  api.before('before:provider:request', event => { assert.equal(event.payload.model, 'gpt-4o'); phases.push('request'); return { payload: { ...event.payload, metadata: { nativeWire: 'SDK_PAYLOAD' } } }; });
  api.before('before:provider:headers', event => { assert.equal(event.headers.authorization, 'Bearer SDK_ORIGINAL_PRIVATE'); phases.push('headers'); return { headers: { ...event.headers, authorization: 'Bearer SDK_NEW_PRIVATE' } }; });
  api.on('provider:transport:response', event => { assert.equal(event.status, 200); assert.equal(event.headers['x-native-response'], 'SDK_RESPONSE'); phases.push('response'); });
  api.on('provider:transport:event', event => { assert.equal(event.api, 'openai-completions'); assert.equal(event.data.vendor, 'SDK_RAW_EVENT'); assert.ok(Object.isFrozen(event.data.choices[0].delta)); phases.push('event'); });
  const config = { type: 'openai', model: 'gpt-4o', apiKey: 'SDK_ORIGINAL_PRIVATE', transport: 'sse', baseUrl: 'http://127.0.0.1:' + wire.address().port };
  sdk = await createAgentSession({ cwd: root, provider: { kind: 'instance', name: 'openai', provider: new OpenAiProvider(config) }, extensionRegistry: registry,
    store: new JsonlSessionStore(path.join(root, 'sessions')), auth: { redactor }, isProjectTrusted: () => true, runDefaults: { systemPrompt: 'SDK_CACHED_PROMPT', allowedTools: [], maxRetries: 0 } });
  sdk.subscribe(event => { events.push(event); });
  const result = await sdk.promptAndWait('native SDK input'); assert.equal(result.phase, 'completed', JSON.stringify(result));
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
  const disk = await readFile(path.join(root, 'sessions', result.sessionId + '.jsonl'), 'utf8');
  assert.ok(!disk.includes('SDK_DISPLAY_ONLY'));assert.ok(!/SDK_ORIGINAL_PRIVATE|SDK_NEW_PRIVATE/.test(disk + JSON.stringify([sdk.exportSession(), events])));
  process.stdout.write('PUBLIC_SDK_NATIVE_TRANSPORT_OK\n');
} finally {
  await sdk?.dispose(); await registry.unloadAll();
  await new Promise(resolve => { wire.close(resolve); wire.closeAllConnections(); }); await rm(root, { recursive: true, force: true });
}
