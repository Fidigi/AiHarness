import { describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { promisify } from 'node:util';
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { modelImagePng } from '../../../../tests/fixtures/model-image.mjs';

const execute = promisify(execFile);
async function exec(...args: Parameters<typeof execute>): Promise<Awaited<ReturnType<typeof execute>>> {
  try { return await execute(...args); }
  catch (error) {
    const failure = error as Error & { stdout?: string; stderr?: string };
    throw new Error(`${failure.message}\n${failure.stdout ?? ''}\n${failure.stderr ?? ''}`, { cause: error });
  }
}

/** Real package resolution + emitted declarations, no source aliases/private imports. */
async function consumer(run: (cwd: string) => Promise<void>): Promise<void> {
  const cwd = await mkdtemp(path.join(os.tmpdir(), 'aih-sdk-public-'));
  try {
    const modules = path.join(cwd, 'node_modules');
    const installed = path.join(modules, '@ai-harness', 'core');
    await mkdir(installed, { recursive: true });
    await cp(path.resolve('packages/core/package.json'), path.join(installed, 'package.json'));
    await cp(path.resolve('packages/core/dist'), path.join(installed, 'dist'), { recursive: true });
    // Reuse installed dependencies, not Core source or its workspace package link.
    const metadata = JSON.parse(await readFile(path.join(installed, 'package.json'), 'utf8'));
    for (const dependency of [...Object.keys(metadata.dependencies), '@types']) {
      await mkdir(path.dirname(path.join(modules, dependency)), { recursive: true });
      // Core's installed version takes precedence over a different hoisted version.
      const local = path.resolve('packages/core/node_modules', dependency);
      const source = existsSync(local) ? local : path.resolve('node_modules', dependency);
      await symlink(source, path.join(modules, dependency), 'dir');
    }
    await writeFile(path.join(cwd, 'package.json'), '{"type":"module"}');
    await run(cwd);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}

const declarations = `
import {
  AI_HARNESS_CORE_API_VERSION, createAgentSession, createAgentResourceLoader,
  AiProvider, JsonlSessionStore, SessionManager, deserializeSession, serializeSession,
  type SessionCompactionOptions, type SessionCompactionSource,
  getCompactionModelMessages, prepareCompactionContext, selectCompactionCut,
  type PreparedCompactionContext, type CompactionReason, type CompactionCut,
  type AgentSession, type AgentProvider, type AgentProviderConfig,
  type CreateAgentSessionOptions, type SessionStore, type AgentCredential,
  type AgentAuthDescriptor, type AgentModel, type AgentResourceLoader,
  type AgentEvent, type AgentPromptOptions, ExtensionRegistry, type AgentRunTrigger,
  TerminalComponentSession, type TerminalComponentContext, type ExtensionRuntimeContext, createExtensionHostControl, createExtensionHostSelection,
  type PluginService, type PluginReleaseNotes, ownMessageBlocks, type InputMessageBlock, createExtensionHostActivity, createExtensionHostContext, type ExtensionHostContextState, readExtensionCatalogue, type ExtensionHostCatalogueState, createExtensionHostEditor, type ExtensionHostEditor, createExtensionHostSession, type ExtensionHostSession, type ExtensionDirectChatHost, bindExtensionProviderHost,
  createExtensionHostUsage, type ExternalUsageReceipt,
  withExtensionProviderTransport, interceptProviderRequest, interceptProviderHeaders, observeProviderResponse, observeProviderStreamEvent,
  type ExtensionProviderRequestEvent, type ExtensionProviderResponseEvent, type ExtensionProviderStreamEvent, type ExtensionProviderHeadersEvent, type ExtensionProviderHeadersPatch,
} from '@ai-harness/core';
const recordExternal = createExtensionHostUsage({sessionManager:new SessionManager(), scope:{sessionId:'owned',cwd:'/tmp'},
  signal:new AbortController().signal, authorize:()=>true});
const external: ExternalUsageReceipt = {id:'external',usage:{costUsd:0.25,totalTokens:7}};
await recordExternal(external);
// @ts-expect-error a receipt cannot override the host's session scope
await recordExternal({...external,sessionId:'foreign'});
// @ts-expect-error price is explicit, never inferred from the current model
await recordExternal({id:'missing-price',usage:{totalTokens:7}});
const cachedContext = createExtensionHostContext({ scope: {sessionId:'owned',cwd:'/tmp'}, signal: new AbortController().signal,
  authorize: () => true, read: () => ({systemPrompt:'native',tokens:0,contextWindow:null}) });
const cachedResult = await cachedContext.read();
if(cachedResult.status==='accepted') { const state: ExtensionHostContextState = cachedResult.state;
  // @ts-expect-error cached context values cannot be mutated
  state.tokens = 42;
}
const commandSession: ExtensionHostSession = createExtensionHostSession({scope:{sessionId:'owned',cwd:'/tmp'},signal:new AbortController().signal,
  authorize:()=>true,apply:(_action,_scope,_signal,commit)=>{commit();return 'next';}});
await commandSession.waitForIdle?.({signal:new AbortController().signal});
// @ts-expect-error a command cannot select another session/run to wait on
await commandSession.waitForIdle?.({sessionId:'foreign'});
await commandSession.apply({kind:'new'});
await commandSession.apply({kind:'reload'});
// @ts-expect-error reload grants neither a target host nor a replacement controller
await commandSession.apply({kind:'reload',controller:{},cwd:'/foreign'});
await commandSession.apply({kind:'clone'});
// @ts-expect-error owned clone cannot specify a foreign source or destination workspace
await commandSession.apply({kind:'clone',sessionId:'foreign',cwd:'/foreign'});
await commandSession.apply({kind:'fork',entryId:'native-user-entry'});
// @ts-expect-error independent entry fork cannot override destination or prefix semantics
await commandSession.apply({kind:'fork',entryId:'native-user-entry',before:false,cwd:'/foreign'});
const forked=await commandSession.apply({kind:'forkBefore',entryId:'native-user-entry'});
if(forked.status==='accepted'){const selectedText:string|undefined=forked.text;void selectedText;}
// @ts-expect-error fork-before cannot submit or select a foreign session
await commandSession.apply({kind:'forkBefore',entryId:'native-user-entry',submit:true,sessionId:'foreign'});
await commandSession.apply({kind:'navigate',entryId:'native-entry'});
await commandSession.apply({kind:'navigate',entryId:'native-entry',summarize:true,instructions:'Preserve decisions'});
// @ts-expect-error tree summary cannot override admitted provider/model selection
await commandSession.apply({kind:'navigate',entryId:'native-entry',summarize:true,model:'foreign'});
const sessionResult = await commandSession.apply({kind:'switch',sessionId:'native-id'});
if(sessionResult.status==='accepted') {
  const nextId: string = sessionResult.sessionId; void nextId;
  // @ts-expect-error accepted navigation result is readonly, not a new controller
  sessionResult.sessionId = 'foreign';
}
// @ts-expect-error session actions cannot supply workspace authority
await commandSession.apply({kind:'new',cwd:'/foreign'});
// @ts-expect-error no raw host controller is exported
commandSession.runtime;
await commandSession.apply({kind:'compact',instructions:'Preserve decisions'});
// @ts-expect-error compaction cannot supply an unadmitted physical model
await commandSession.apply({kind:'compact',model:'foreign'});
const directHost: ExtensionDirectChatHost={sessionManager:new SessionManager(),authorize:()=>true};void directHost;
// @ts-expect-error a direct model host cannot supply a raw runtime or implicit scope grant
const badDirectHost: ExtensionDirectChatHost={...directHost,runtime:{}};void badDirectHost;
const catalogue:ExtensionHostCatalogueState=readExtensionCatalogue(new ExtensionRegistry(),[{provider:'native',id:'scoped',name:'Scoped model'}],['native/scoped']);
// @ts-expect-error cached catalogue rows are readonly snapshots
catalogue.models![0].id='foreign';
// @ts-expect-error catalogue declarations cannot supply a native controller
readExtensionCatalogue(new ExtensionRegistry(),[{provider:'native',id:'scoped',name:'Scoped model',runtime:{}}]);
const draftHost:ExtensionHostEditor=createExtensionHostEditor({scope:{sessionId:'owned',cwd:'/tmp'},signal:new AbortController().signal,authorize:()=>true,read:()=>({text:'draft',cursor:5,revision:0}),apply:()=>true});
await draftHost.apply({kind:'replace',text:'inert',revision:0});
// @ts-expect-error editor changes cannot submit input or supply a host controller
await draftHost.apply({kind:'replace',text:'inert',revision:0,submit:true});
await new ExtensionRegistry().load('shortcut-types',api=>{api.registerShortcut('ctrl+alt+k',{description:'Owned shortcut',handler:async ctx=>{await ctx.hostControl?.editor?.read();}});});
const displayRegistry=new ExtensionRegistry();
await displayRegistry.load('markdown-types',api=>{api.registerMarkdownRenderer(event=>event.text+' display');});
await displayRegistry.load('custom-render-types',api=>{api.registerMessageRenderer('review:state',event=>event.type+': '+event.text);});
// @ts-expect-error message renderer results cannot replace durable details or usage
await displayRegistry.load('bad-custom-render',api=>{api.registerMessageRenderer('review:state',()=>({content:'new',usage:{}}));});
await displayRegistry.load('tool-view-types',api=>{api.registerToolRenderer('work','progress',event=>event.callId+': '+event.text);});
// @ts-expect-error display renderers cannot return a replacement ToolCall
await displayRegistry.load('bad-tool-render',api=>{api.registerToolRenderer('work','call',()=>({id:'fake',name:'work',input:{}}));});
const display=await displayRegistry.renderMarkdown('model text',{scope:{sessionId:'owned',cwd:'/tmp'},signal:new AbortController().signal,authorize:()=>true});
if(display){const inert:string=display.text;void inert;}
// @ts-expect-error render registration is display text, not a browser component/controller
await displayRegistry.load('bad-markdown',api=>{api.registerMarkdownRenderer(()=>({controller:{},html:'<script>'}));});
declare const wireEvent: ExtensionProviderHeadersEvent;
const wirePatch: ExtensionProviderHeadersPatch = { headers: { authorization: 'Bearer synthetic', 'x-remove': null } };
// @ts-expect-error actual assembled data is a readonly Node snapshot
wireEvent.headers.authorization = 'mutation';
// @ts-expect-error scope cannot be replaced by a transport callback
wireEvent.cwd = '/other';
const wireRegistry = new ExtensionRegistry(), wireSignal = new AbortController().signal;
await wireRegistry.load('wire-types', api => {
  api.before('before:provider:headers', event => ({ headers: { ...event.headers, ...wirePatch.headers } }));
  api.before('before:provider:request', event => ({ payload: { ...event.payload, temperature: 0.25 } }));
  api.on('provider:transport:response', event => { const response: ExtensionProviderResponseEvent = event; void response; });
  api.on('provider:transport:event', event => { const stream: ExtensionProviderStreamEvent = event; void stream; });
});
declare const wireRequest: ExtensionProviderRequestEvent;
// @ts-expect-error the payload view is readonly; explicit own-data replacement is required
wireRequest.payload.model = 'foreign';
await withExtensionProviderTransport({ registry: wireRegistry, scope: { sessionId: 'owned', cwd: '/tmp', provider: 'native' }, signal: wireSignal, authorize: () => true, current() {} }, async () => {
  const result = await interceptProviderHeaders({ authorization: 'Bearer synthetic' }, 'http', wireSignal); result.current();
  await interceptProviderRequest({ model: 'native', temperature: 0.25 });
  const response = new Response('{}'); await observeProviderResponse(response, wireSignal);
  await observeProviderStreamEvent({ vendor: true }, { api: 'native', transport: 'http', response });
});
// @ts-expect-error native transport authority needs an explicit fresh authorizer and current-scope guard
withExtensionProviderTransport({ registry: wireRegistry, scope: { sessionId: 'owned', cwd: '/tmp', provider: 'native' }, signal: wireSignal }, async () => {});
const terminal = new TerminalComponentSession<string>(context => ({ render: size => [String(size.columns)], handleInput: data => { context.complete(data); } }),
  { size: { columns: 80, rows: 24 }, signal: new AbortController().signal, onInvalidate() {} });
await terminal.ready;
const frame = terminal.render();
// @ts-expect-error frames are readonly host snapshots
frame?.lines.push('mutation');
// @ts-expect-error input is native text, not a foreign key object
terminal.input({ key: 'Enter' });
declare const componentContext: TerminalComponentContext<string>;
// @ts-expect-error results retain the factory's native value type
componentContext.complete(3);
// @ts-expect-error no Pi theme/TUI alias is implicitly provided
componentContext.theme;
terminal.close();
declare const nativeContext: ExtensionRuntimeContext;
await nativeContext.requestTerminalComponent?.(context => ({ render: () => ['native'], handleInput: text => { context.complete(text); } }), { title: 'Native' });
// @ts-expect-error native requests require host display metadata
nativeContext.requestTerminalComponent?.(() => ({ render: () => [] }));
// @ts-expect-error executable components return frame lines, not an HTML payload
nativeContext.requestTerminalComponent?.(() => '<b>unsupported</b>', { title: 'Native' });
declare const plugins: PluginService;
const notes: PluginReleaseNotes = await plugins.getReleaseNotes({ cwd: '/tmp', afterVersions: { 'native-key': '1.0.0' } });
const noteBody: string | undefined = notes.packages[0]?.entries[0]?.markdown;
// @ts-expect-error baseline values are version strings
await plugins.getReleaseNotes({ afterVersions: { key: 42 } });
// @ts-expect-error native notes do not accept Pi metadata aliases
await plugins.getReleaseNotes({ piChangelogPath: 'CHANGELOG.md' });
await plugins.initializeReleaseNotes({ cwd: '/tmp' });
await plugins.acknowledgeReleaseNotes({ key: 'native-key', receipt: 'opaque-receipt', cwd: '/tmp' });
// @ts-expect-error acknowledgement never accepts client version authority
await plugins.acknowledgeReleaseNotes({ key: 'native-key', version: '99.0.0' });
void noteBody;
const control = createExtensionHostControl({ scope: { sessionId: 'native', cwd: '/tmp' }, signal: new AbortController().signal,
  authorize: async () => true, send: async () => true, stop: async () => true });
await control.send({ kind: 'custom', type: 'review:message', content: 'native', triggerTurn: true, delivery: 'followUp' });
const nativeBlocks:InputMessageBlock[]=ownMessageBlocks([{type:'image',mediaType:'image/png',url:'data:image/png;base64,AA=='}]);
await control.send({kind:'user',content:'',blocks:nativeBlocks});
// @ts-expect-error rich sends never accept assistant reasoning authority
await control.send({kind:'custom',type:'media:native',content:'x',blocks:[{type:'reasoning',text:'private'}]});
await nativeContext.hostControl?.stop();
await nativeContext.hostControl?.selection?.apply({kind:'model',provider:'mock',model:'mock-model'});
const activity=createExtensionHostActivity({scope:control.scope,signal:new AbortController().signal,authorize:()=>true,read:()=>({idle:true,steering:0,followUp:0,nextTurn:1})});
const activityState=await activity.read();if(activityState.status==='accepted'){
  // @ts-expect-error passive activity is an immutable snapshot
  activityState.state.nextTurn=2;
}
// @ts-expect-error activity never accepts a target session or runtime authority
await activity.read({sessionId:'foreign'});
const selection = createExtensionHostSelection({scope:control.scope,signal:new AbortController().signal,authorize:()=>true,
  read:()=>({provider:'mock',thinking:'off',activeTools:[],availableTools:[]}),apply:()=>true});
await selection.apply({kind:'thinking',level:'max'});
// @ts-expect-error extension selection cannot write global defaults
await selection.apply({kind:'model',provider:'mock',model:'mock-model',persist:true});
const selectionState = await selection.read();
if(selectionState.status==='accepted') {
  // @ts-expect-error state tool arrays are immutable
  selectionState.state.activeTools.push('foreign');
}
// @ts-expect-error host scope is immutable, not caller retargetable
control.scope.sessionId = 'foreign';
// @ts-expect-error no process-wide shutdown authority
control.shutdown();
// @ts-expect-error no arbitrary runtime/controller exposure
control.runtime;
// @ts-expect-error a user message does not accept private next-turn delivery
await control.send({ kind: 'user', content: 'native', delivery: 'nextTurn' });
const version: 2 = AI_HARNESS_CORE_API_VERSION;
declare const provider: AiProvider;
const binding: AgentProvider = { kind: 'instance', name: 'custom', provider };
const config: AgentProviderConfig = { type: 'openai', apiKey: 'disposable', httpIdleTimeoutMs: 100, transport: 'sse' };
const cerebrasBinding: AgentProvider = { kind: 'config', config: { type: 'cerebras', apiKey: 'disposable', model: 'qwen-3.8-27b' } };
const mistralBinding: AgentProvider = { kind: 'config', config: { type: 'mistral-conversations', apiKey: 'disposable', model: 'mistral-small-latest' } };
const store: SessionStore = new JsonlSessionStore('/tmp/disposable-sdk-declarations');
const credential: AgentCredential = { version: 1, type: 'oauth', accessToken: 'disposable', expiresAt: 123 };
const descriptor: AgentAuthDescriptor = { provider: 'openai', type: 'oauth', source: 'memory', refreshable: false };
declare const model: AgentModel;
const loader: AgentResourceLoader = createAgentResourceLoader({ disableSkills: true, disablePrompts: true });
const options: CreateAgentSessionOptions = {
  cwd: '/tmp', provider: binding, store, resourceLoader: loader,
  isProjectTrusted: cwd => cwd === '/tmp', auth: { secrets: ['disposable'] },
  session: { kind: 'resume', id: 'session-id' },
  compaction: { settings: { keepRecentTokens: 100 }, summarize: async (_id, _old, _kept, signal) => {
    if (signal?.aborted) throw new Error('cancelled');
    return { summary: 'summary', usage: { totalTokens: 4 } };
  } },
};
const sdk: AgentSession = await createAgentSession(options);
const protocol: 1 = sdk.capabilities.eventProtocolVersion;
const prompt: AgentPromptOptions = { model: model.id, thinking: 'high', blocks: [{ type: 'text', text: 'input' }] };
await sdk.prompt('input', prompt);
await sdk.wait();
const trigger: AgentRunTrigger = { kind: 'custom', type: 'review:check' };
await sdk.promptAndWait('review context', { trigger });
const extensions = new ExtensionRegistry();
const graph = new Map<string, AiProvider>([['mock', provider]]);
const host = bindExtensionProviderHost({registry:extensions,providers:graph,configure:(type,definition,original)=>({ ...definition.defaultConfig, type })});
const live: AgentProvider = {kind:'host',name:'mock',providers:graph};
// @ts-expect-error a borrowed graph is read-only through facade options
live.providers.set('foreign',provider);
const hosted = await createAgentSession({cwd:'/tmp',provider:live});
host.refresh(); host.dispose(); await hosted.dispose();
await extensions.load('review', api => {
  const remove: () => void = api.registerProvider('mock',{overlay:true,create:(_config,original)=>original ?? provider});
  remove();
  api.before('before:message', data => ({ content: data.content.toUpperCase() }));
   api.before('before:input', data => {
     // @ts-expect-error source is immutable host metadata, not transform authority
     data.source='server';
     return {input:{content:data.input.content.toUpperCase()}};
   });
   // @ts-expect-error input hooks cannot change the current workspace or model
   api.before('before:input', () => ({cwd:'/foreign'}));
   api.before('before:shell', async data => { await data.write('owned', 'stdout'); return {result:{exitCode:0}}; });
   // @ts-expect-error shell result cannot retarget a workspace or replace context authority
   api.before('before:shell', () => ({cwd:'/foreign'}));
   void extensions.executeOperatorShell({command:'native',excludeFromContext:true},nativeContext);
   // @ts-expect-error operator shell admission cannot accept a replacement target
   void extensions.executeOperatorShell({command:'native',cwd:'/foreign'},nativeContext);
  api.before('before:tool:result', () => ({ result: { content: 'owned', structuredContent: { valid: true }, details: { reviewed: true }, usage: { totalTokens: 4 } } }));
  api.before('before:tool:result', () => ({ result: { usage: { costUsd: 0.01 } } }));
  api.before('before:turn:end', data => data.trigger.kind === 'user'
    ? { continuation: { type: 'review:check', content: 'Check again' } } : undefined);
  api.before('before:agent:settle', () => ({ continuation: null }));
  // @ts-expect-error unsupported event names are not native lifecycle listeners
  api.on('turn_end', () => undefined);
  // @ts-expect-error hooks cannot replace authentic provider usage
  api.before('before:message', () => ({ usage: { totalTokens: 999 } }));
});
// @ts-expect-error custom triggers require a type, not a foreign source shortcut
await sdk.prompt('review', { trigger: { kind: 'custom' } });
await sdk.stop();
sdk.steer('input'); sdk.followUp('later'); sdk.clearQueue('steer');
sdk.respondToInteraction('request-id', { cancelled: false, value: true });
const unsubscribe = sdk.subscribe((event: AgentEvent) => { const sequence: number = event.sequence; void sequence; });
sdk.events(0); sdk.state(); sdk.messages(); sdk.history(); sdk.effectiveContext();
const wire = sdk.exportSession();
const date: Date = deserializeSession(wire).messages[0].timestamp;
const iso: string = serializeSession(sdk.snapshot()).messages[0].timestamp;
await sdk.rename('name'); await sdk.setModel('model'); await sdk.setThinking('max');
const fork: AgentSession = await sdk.fork('user-id', { before: true });
await sdk.branchBefore('user-id'); await sdk.clone('copy');
sdk.compactionTarget(); await sdk.applyCompaction('summary', 'first-kept', { usage: { totalTokens: 5 } });
const manager = new SessionManager();
void manager.appendCustomMessage('session','media:review','compat',{blocks:[{type:'text',text:'rich'},{type:'image',mediaType:'image/png',url:'data:image/png;base64,AA=='}]});
// @ts-expect-error custom input blocks do not grant reasoning/assistant authority
void manager.appendCustomMessage('session','media:review','compat',{blocks:[{type:'reasoning',text:'private'}]});
const reason: CompactionReason = 'manual';
const preparation: PreparedCompactionContext | null = prepareCompactionContext(manager, 'session-id', reason);
const cut: CompactionCut | null = selectCompactionCut([], [], 1, reason);
if (preparation) {
  preparation.toCompact.push(...getCompactionModelMessages(manager, 'session-id'));
  // @ts-expect-error preparation grants no private source, store or publication authority
  preparation.source;
}
void cut;
const source: Readonly<SessionCompactionSource> | null = manager.captureCompactionSource('session-id');
if (source) {
  const publication: SessionCompactionOptions = { signal: new AbortController().signal, source };
  await manager.applyCompaction('session-id', 'supplied summary', 'first-kept', {}, publication);
  // @ts-expect-error manager-local source views are readonly identities, not mutable sessions
  source.sourceSessionId = 'other';
  // @ts-expect-error source views do not expose private journals or store authority
  source.entries;
  // @ts-expect-error optional publication options do not add a high-level facade capability
  await sdk.applyCompaction('summary', 'first-kept', {}, publication);
}
// @ts-expect-error a structural aborted boolean is not an authentic AbortSignal contract
await manager.applyCompaction('session-id', 'summary', 'first-kept', {}, { signal: { aborted: false } });
// @ts-expect-error publication options admit only signal/source, not persistence replacement
await manager.applyCompaction('session-id', 'summary', 'first-kept', {}, { store });
await sdk.reloadResources(); sdk.resources(); sdk.resourceDiagnostics();
await sdk.expandPrompt('template', ['value']); await sdk.invokeSkill('skill', 'question');
unsubscribe(); await fork.dispose(); await sdk.dispose();
void [version, protocol, config, credential, descriptor, date, iso];
// @ts-expect-error cwd is a required allowed-root boundary
await createAgentSession({ provider: binding });
// @ts-expect-error factories cannot auto-load custom executable provider registrations
const badConfig: AgentProviderConfig = { type: 'plugin-defined' };
// @ts-expect-error unknown factory capabilities are not silently supported
await createAgentSession({ cwd: '/tmp', provider: binding, extensions: ['unsafe.js'] });
// @ts-expect-error unsupported imported wire shortcuts must go through Date hydration + new-session options
await createAgentSession({ cwd: '/tmp', provider: binding, session: wire });
// @ts-expect-error provider identity is bound by the factory, not a per-prompt escape hatch
await sdk.prompt('input', { provider: 'other' });
// @ts-expect-error interaction cancellation is explicit in the Core response contract
sdk.respondToInteraction('request-id', { value: true });
// @ts-expect-error input is text; attachments use existing typed blocks
await sdk.prompt({ text: 'input' });
// @ts-expect-error unknown thinking levels fail declarations
await sdk.setThinking('extreme');
// @ts-expect-error no undocumented fork position shortcut
await sdk.fork(3);
// @ts-expect-error no SDK credential reveal surface
sdk.apiKey;
// @ts-expect-error no implicit OAuth login
await sdk.login();
// @ts-expect-error no automatic model discovery/read-time networking
await sdk.discoverModels();
// @ts-expect-error no implicit MCP connection hosting
await sdk.connectMcp();
// @ts-expect-error no direct shell execution facade
await sdk.shell('echo unsupported');
// @ts-expect-error no settings-file auto-loading facade
await sdk.reloadSettings();
// @ts-expect-error capability declarations are readonly
sdk.capabilities.oauthLogin = false;
// @ts-expect-error events retain Core's unknown payload rather than inventing a shape
sdk.subscribe(event => { event.data.content; });
// @ts-expect-error stores must implement raw-history preservation, not just get/set
const invalidStore: SessionStore = { loadSession: async () => null, saveSession: async () => {} };
// @ts-expect-error auth values use the versioned Core credential union
const invalidCredential: AgentCredential = { type: 'api-key', apiKey: 'disposable' };
void [badConfig, invalidStore, invalidCredential];
`;

const runtime = `
import assert from 'node:assert/strict';
import { readFile, readdir, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import {
  AI_HARNESS_CORE_API_VERSION, createAgentSession, createAgentResourceLoader,
  AiProvider, JsonlSessionStore, deserializeSession, ExtensionRegistry, TerminalComponentSession, SessionManager,
  PluginService, WorkspaceManager, ProjectTrustManager, createExtensionHostControl, createExtensionHostSelection, ownMessageBlocks, createExtensionHostActivity, ShellCommandRuntime, interceptExtensionShell, registerWorkspaceTools, bindExtensionProviderHost,
} from '@ai-harness/core';
const owner = new AbortController(); let componentContext, disposed = 0;
const terminal = new TerminalComponentSession(context => {
  componentContext = context;
  return { render: size => [String(size.columns)], handleInput: text => { context.complete(text); }, dispose: () => { disposed++; } };
}, { size: { columns: 80, rows: 24 }, signal: owner.signal, onInvalidate() {} });
await terminal.ready;
assert.deepEqual(terminal.render().lines, ['80']);
assert.equal(terminal.input('native result'), true);
assert.deepEqual(await terminal.result, { status: 'completed', value: 'native result' });
assert.equal(disposed, 1); assert.equal(componentContext.signal.aborted, true);
assert.equal(componentContext.requestRender(), false); assert.equal(terminal.render(), undefined);
owner.abort(); assert.equal(disposed, 1);
const controlLifetime = new AbortController(), admitted = [];
const hostControl = createExtensionHostControl({ scope: { sessionId: 'native', cwd: process.cwd() }, signal: controlLifetime.signal,
  authorize: async () => true, send: async message => { admitted.push(message); return true; }, stop: async () => true });
assert.deepEqual(await hostControl.send({ kind: 'user', content: 'explicit host admission', delivery: 'steer' }), { status: 'accepted' });
assert.deepEqual(admitted, [{ kind: 'user', content: 'explicit host admission', delivery: 'steer' }]);
assert.deepEqual(await hostControl.send({kind:'custom',type:'media:native',content:'',blocks:ownMessageBlocks([{type:'image',mediaType:'image/png',url:'data:image/png;base64,AA=='}])}),{status:'accepted'});assert.equal(admitted.at(-1).content,'[Image]');assert.equal(admitted.at(-1).blocks[0].type,'image');assert.equal(Object.isFrozen(admitted.at(-1).blocks),true);
const selection = createExtensionHostSelection({scope:hostControl.scope,signal:controlLifetime.signal,authorize:()=>true,
  read:()=>({provider:'mock',thinking:'off',activeTools:['read'],availableTools:['read']}),apply:change=>{ admitted.push(change);return true; }});
assert.deepEqual(await selection.apply({kind:'tools',names:[]}),{status:'accepted'});
const selectionState=await selection.read();assert.equal(selectionState.status,'accepted');assert.equal(Object.isFrozen(selectionState.state.activeTools),true);
let activityReads=0;const activity=createExtensionHostActivity({scope:hostControl.scope,signal:controlLifetime.signal,authorize:()=>true,read:()=>{activityReads++;return{idle:true,steering:0,followUp:0,nextTurn:1};}});assert.equal(activityReads,0);const activityState=await activity.read();assert.deepEqual(activityState,{status:'accepted',state:{idle:true,steering:0,followUp:0,nextTurn:1}});assert.equal(Object.isFrozen(activityState.state),true);
controlLifetime.abort(); assert.deepEqual(await activity.read(),{status:'cancelled'});assert.equal(activityReads,1);assert.deepEqual(await hostControl.stop(), { status: 'cancelled' });
assert.deepEqual(await selection.read(),{status:'cancelled'});
assert.equal(AI_HARNESS_CORE_API_VERSION, 2);
assert.ok(import.meta.resolve('@ai-harness/core').startsWith(new URL('./node_modules/@ai-harness/core/', import.meta.url).href));
class Mock extends AiProvider {
  validateConfig() { return true; }
  async chat() { throw new Error('Must use runtime stream'); }
  async getAvailableModels() { throw new Error('Must never discover'); }
  async streamChat(_messages, chunk, complete, _error, options) {
    assert.equal(options.model, 'external-mock');
    await chunk('consumer:disposable-');
    await chunk('credential');
    complete({ content: 'consumer:disposable-credential', model: 'external-mock', usage: { promptTokens: 2, completionTokens: 1, totalTokens: 3 } });
  }
}
const provider = new Mock({ type: 'mock' });
const cwd = process.cwd();
const shellSessions=new SessionManager(),shellSession=await shellSessions.create({cwd}),shellExtensions=new ExtensionRegistry();
await shellExtensions.load('copied-shell',api=>{api.before('before:shell',async data=>{await data.write('copied-native-shell');return{result:{exitCode:0}};});});
const shellRuntime=new ShellCommandRuntime(shellSessions,{intercept:operation=>interceptExtensionShell(shellExtensions,operation,{sessionManager:shellSessions,currentSessionId:shellSession.id,cwd,notify:()=>{}},()=>true)});
const shell=shellRuntime.start({sessionId:shellSession.id,cwd,command:'must-not-execute',excludedFromContext:true});
assert.equal((await shellRuntime.wait(shell.id)).output,'copied-native-shell');assert.equal(shellSessions.get(shellSession.id).commands[0].excludedFromContext,true);await shellRuntime.shutdown();
const shellWorkspace=new WorkspaceManager({allowedRoots:[cwd],defaultCwd:cwd});await shellWorkspace.initialize();await registerWorkspaceTools(shellExtensions,shellWorkspace);
assert.equal((await shellExtensions.executeOperatorShell({command:'must-not-execute',excludeFromContext:true},{sessionManager:shellSessions,currentSessionId:shellSession.id,cwd,projectTrusted:true,notify:()=>{}})).content,'copied-native-shell');assert.equal(shellSessions.get(shellSession.id).commands.length,2);
await shellExtensions.unloadAll();
const options = {
  cwd, provider: { kind: 'instance', name: 'fixture', provider },
  auth: { secrets: ['disposable-credential'] }, isProjectTrusted: () => true,
  runDefaults: { model: 'external-mock', maxRetries: 0 },
};
const inputRegistry=new ExtensionRegistry();await inputRegistry.load('consumer-input',api=>{api.before('before:input',event=>{assert.equal(event.source,'sdk');return event.input.content==='HANDLE_ONLY'?{handled:true}:{input:{content:'first'}};});});
const inputSdk=await createAgentSession({...options,extensionRegistry:inputRegistry});assert.deepEqual(await inputSdk.submit('HANDLE_ONLY'),{disposition:'handled'});assert.equal(await inputSdk.wait(),undefined);assert.deepEqual(inputSdk.messages(),[]);assert.equal(inputSdk.state().run,undefined);
assert.equal((await inputSdk.submit('replace this')).disposition,'started');await inputSdk.wait();assert.equal(inputSdk.messages()[0].content,'first');await inputSdk.dispose();await inputRegistry.unloadAll();
const graphRegistry=new ExtensionRegistry(),graphProviders=new Map([['mock',provider]]),graphHost=bindExtensionProviderHost({registry:graphRegistry,providers:graphProviders,configure:(type,definition)=>({...definition.defaultConfig,type})});let graphApi;
await graphRegistry.load('consumer-provider',api=>{graphApi=api;});const graphSdk=await createAgentSession({...options,extensionRegistry:graphRegistry,provider:{kind:'host',name:'mock',providers:graphProviders}});
const graphRemove=graphApi.registerProvider('mock',{overlay:true,create:()=>{const instance=new Mock({type:'mock'});instance.streamChat=async(_messages,_chunk,complete)=>complete({content:'COPIED_CORE_OVERLAY',model:'external-mock'});return instance;}});
assert.equal((await graphSdk.promptAndWait('live provider')).phase,'completed');assert.ok(graphSdk.messages().some(message=>message.content==='COPIED_CORE_OVERLAY'));graphRemove();assert.equal(graphProviders.get('mock'),provider);assert.equal((await graphSdk.promptAndWait('restored provider')).phase,'completed');assert.equal(graphSdk.messages().at(-1).content,'consumer:[REDACTED]');await graphSdk.dispose();graphHost.dispose();await graphRegistry.unloadAll();
const memory = await createAgentSession(options);
const events = [];
memory.subscribe(event => events.push(event.type));
assert.equal(memory.capabilities.persistence, 'memory');
assert.ok(Object.isFrozen(memory.capabilities));
assert.ok(Object.isFrozen(memory.ownership));
assert.equal(memory.capabilities.mcpHosting, false);
assert.equal(memory.capabilities.oauthLogin, false);
assert.equal((await memory.promptAndWait('first')).phase, 'completed');
assert.equal(memory.messages().at(-1).content, 'consumer:[REDACTED]');
assert.equal(memory.snapshot().usage.totalTokens, 3);
assert.ok(events.includes('run.completed'));
assert.ok(deserializeSession(memory.exportSession()).createdAt instanceof Date);
const fork = await memory.fork(memory.messages()[0].id, { before: true });
assert.equal(fork.messages().length, 0);
const clone = await memory.clone('clone');
assert.equal(clone.snapshot().metadata.clonedFromSessionId, memory.id);
await memory.dispose();
assert.equal((await fork.promptAndWait('fork')).phase, 'completed');
await fork.dispose(); await clone.dispose();
const disk = new JsonlSessionStore(path.join(cwd, 'disposable-sessions'));
// Not a JsonlSessionStore instance: a genuine caller-supplied structural store.
const store = Object.fromEntries(['setRedaction', 'listSessionIds', 'loadSession', 'saveSession', 'getRawEntries', 'deleteSession'].map(name => [name, disk[name].bind(disk)]));
const persisted = await createAgentSession({ ...options, store });
await persisted.promptAndWait('persist');
const id = persisted.id;
await persisted.dispose();
const journal = await readFile(path.join(cwd, 'disposable-sessions', id + '.jsonl'), 'utf8');
assert.ok(!journal.includes('disposable-credential'));
const resumed = await createAgentSession({ ...options, store, session: { kind: 'resume', id } });
assert.equal(resumed.messages().length, 2);
assert.equal((await resumed.history()).filter(entry => entry.type === 'message').length, 2);
await resumed.dispose();
const loader = createAgentResourceLoader({ disableSkills: true, disablePrompts: true });
const resources = await createAgentSession({ ...options, resourceLoader: loader });
assert.deepEqual(resources.resources(), []);
assert.deepEqual(await resources.reloadResources(), []);
await resources.dispose();
assert.ok(!(await readdir(cwd)).includes('.ai-harness'));
const noteSource = path.join(cwd, 'synthetic-publisher'), noteData = path.join(cwd, 'notes-data');
await mkdir(noteSource); await mkdir(noteData);
await writeFile(path.join(noteSource, 'package.json'), JSON.stringify({ name: 'synthetic-publisher', version: '2.0.0', aiHarness: { prompts: ['prompt.md'] } }));
await writeFile(path.join(noteSource, 'prompt.md'), '# Synthetic prompt');
await writeFile(path.join(noteSource, 'CHANGELOG.md'), '## 3.0.0\\nFUTURE\\n## 2.0.0\\nPUBLISHER_NOTE\\n## 1.0.0\\nOLD');
const noteWorkspace = new WorkspaceManager({ allowedRoots: [cwd], defaultCwd: cwd }); await noteWorkspace.initialize();
const noteTrust = new ProjectTrustManager(path.join(noteData, 'trust.json')); await noteTrust.trust(cwd);
const plugins = new PluginService(noteWorkspace, noteTrust, path.join(noteData, 'plugins.json'), noteData); await plugins.load();
const noteCatalog = await plugins.install({ cwd, scope: 'global', source: noteSource });
const noteKey = noteCatalog.packages[0].key, noteState = await readFile(path.join(noteData, 'plugins.json'));
const releaseNotes = await plugins.getReleaseNotes({ cwd, afterVersions: { [noteKey]: '1.0.0' } });
assert.deepEqual(releaseNotes.packages[0].entries, [{ version: '2.0.0', markdown: '## 2.0.0\\nPUBLISHER_NOTE' }]);
assert.equal(releaseNotes.packages[0].state, 'available'); assert.deepEqual(await readFile(path.join(noteData, 'plugins.json')), noteState);
const initialNotes = await plugins.initializeReleaseNotes({ cwd });
assert.equal(initialNotes.packages[0].firstEncounter, false); assert.deepEqual(initialNotes.packages[0].unreadEntries, []);
await plugins.acknowledgeReleaseNotes({ cwd, key: noteKey, receipt: initialNotes.packages[0].receipt });
const richStore=new JsonlSessionStore(path.join(cwd,'rich-journal')),richManager=new SessionManager({store:richStore}),richSession=await richManager.create({title:'Rich custom'});
const richBlocks=[{type:'text',text:'PUBLIC_RICH'},{type:'image',mediaType:'image/png',url:'data:image/png;base64,AA=='}];
const richEntry=await richManager.appendCustomMessage(richSession.id,'media:review','compat',{blocks:richBlocks,display:false,details:{private:'PRIVATE_RICH'}});richBlocks[0].text='mutated';assert.equal(richEntry.blocks[0].text,'PUBLIC_RICH');assert.equal(richSession.messages.length,0);
const richCold=new SessionManager({store:new JsonlSessionStore(path.join(cwd,'rich-journal'))});await richCold.loadAllSessions();assert.deepEqual((await richCold.getRawEntries(richSession.id)).find(entry=>entry.id===richEntry.id).blocks,richEntry.blocks);
const extensions = new ExtensionRegistry();
const triggerKinds = [];let customRenders=0;
await extensions.load('review', api => {
  api.registerMessageRenderer('review:next',event=>{customRenders++;return 'VIEW_ONLY '+event.text;});
  api.before('before:agent', data => { triggerKinds.push(data.trigger.kind); });
  api.before('before:message', data => ({ content: 'owned:' + data.content }));
  api.before('before:agent:settle', data => data.round === 0
    ? { continuation: { type: 'review:next', content: 'public continuation' } } : undefined);
});
const reviewed = await createAgentSession({ ...options, extensionRegistry: extensions });
assert.equal((await reviewed.promptAndWait('public custom context', { trigger: { kind: 'custom', type: 'automation:review' }, blocks:[{type:'image',mediaType:'image/png',url:${JSON.stringify('data:image/png;base64,'+modelImagePng(8,4).toString('base64'))}}] })).phase, 'completed');
assert.deepEqual(triggerKinds, ['custom']);
assert.equal(reviewed.messages().filter(message => message.role === 'user').length, 0);
assert.equal(reviewed.messages().at(-1).content, 'owned:consumer:[REDACTED]');
assert.equal((await reviewed.history()).filter(entry => entry.type === 'custom_message').length, 2);
assert.equal((await reviewed.history()).find(entry=>entry.type==='custom_message').blocks[0].type,'image');
assert.equal(reviewed.snapshot().usage.totalTokens, 6);assert.equal(customRenders,0);
const nextEntry=(await reviewed.history()).find(entry=>entry.customType==='review:next');const view=await extensions.renderCustomMessage(nextEntry.customType,nextEntry.content,{scope:{sessionId:reviewed.snapshot().id,cwd},signal:new AbortController().signal,authorize:()=>true});assert.equal(view.text,'VIEW_ONLY public continuation');assert.equal(customRenders,1);assert.ok(!JSON.stringify(await reviewed.history()).includes('VIEW_ONLY'));
await reviewed.dispose();
assert.equal(extensions.list().length, 1);
await extensions.unloadAll();
let ownedUi, capturedRequester;
await extensions.load('component-owner', api => api.registerCommand('component-owner', { description: 'Native component ownership', handler: async (_args, context) => {
  capturedRequester = context.requestTerminalComponent;
  return JSON.stringify(await capturedRequester(() => ({ render: () => ['owned component'] }), { title: 'Native' }));
} }));
const componentOperation = extensions.getCommand('component-owner').handler('', { sessionManager: new SessionManager(), notify() {}, requestTerminalComponent: (factory, options) => {
  ownedUi = new TerminalComponentSession(factory, { size: { columns: 80, rows: 24 }, signal: options.signal, onInvalidate() {} }); return ownedUi.result;
} });
await ownedUi.ready; assert.deepEqual(ownedUi.render().lines, ['owned component']);
await extensions.unload('component-owner'); assert.equal(await componentOperation, JSON.stringify({ status: 'cancelled' }));
assert.deepEqual(await capturedRequester(() => { throw new Error('Retired factory must not execute'); }, { title: 'Late' }), { status: 'cancelled' });
console.log('SDK public consumer: memory, custom store, resume, events, redaction, usage, fork/clone, resources, typed triggers and continuation hooks OK');
`;

const reviewRuntime = `
import assert from 'node:assert/strict';
import { mkdir, symlink } from 'node:fs/promises';
import path from 'node:path';
import { createAgentSession, AiProvider, MockProvider, ExtensionRegistry, ProjectTrustManager, JsonlSessionStore } from '@ai-harness/core';
function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}
class Provider extends AiProvider {
  constructor() { super({ type: 'mock' }); this.turns = []; }
  validateConfig() { return true; }
  async chat() { throw new Error('Use shared stream loop'); }
  async streamChat(messages, _chunk, complete, _error, options) {
    this.turns.push({ messages: structuredClone(messages), options });
    complete({ content: 'answer', usage: { promptTokens: 3, completionTokens: 2, totalTokens: 5 } });
  }
}
const cwd = process.cwd();
const workspace = path.join(cwd, 'workspace');
await mkdir(workspace);
const alias = path.join(cwd, 'workspace-alias');
await symlink(workspace, alias, 'dir');
const trustFile = path.join(cwd, 'host-policy', 'trust.json');
const host = new ProjectTrustManager(trustFile);
const otherHost = new ProjectTrustManager(trustFile);
await host.setDecision(cwd, true);
const trustedProvider = new Provider();
const checked = [];
const trusted = await createAgentSession({ cwd: alias, allowedRoots: [cwd], provider: { kind: 'instance', name: 'review', provider: trustedProvider }, isProjectTrusted: candidate => { checked.push(candidate); return host.isTrusted(candidate); } });
assert.equal(trusted.cwd, workspace);
assert.equal((await trusted.promptAndWait('inherited allow')).phase, 'completed');
await otherHost.setDecision(workspace, false);
await assert.rejects(trusted.prompt('fresh refusal'), error => error.code === 'PROJECT_TRUST_REQUIRED');
assert.equal(trustedProvider.turns.length, 1);
assert.ok(checked.every(candidate => candidate === workspace));
await trusted.dispose();

const registry = new ExtensionRegistry();
let cleanups = 0;
await registry.load('borrowed', () => () => { cleanups++; });
const provider = new Provider();
const delegate = new JsonlSessionStore(path.join(cwd, 'review-store'));
const writing = deferred();
const releaseWrite = deferred();
const writes = [];
const store = {
  // Intentionally ignores callbacks: adapter must scrub before crossing boundary.
  setRedaction() {},
  listSessionIds: () => delegate.listSessionIds(),
  loadSession: id => delegate.loadSession(id),
  getRawEntries: id => delegate.getRawEntries(id),
  deleteSession: id => delegate.deleteSession(id),
  async saveSession(value, entries, options) {
    writes.push(structuredClone({ value, entries }));
    if (value.title === 'held rename') { writing.resolve(); await releaseWrite.promise; }
    await delegate.saveSession(value, entries, options);
    value.title = 'store mutated its input';
    if (value.messages[0]) value.messages[0].content = 'store mutated its input';
  },
};
const options = { cwd, provider: { kind: 'instance', name: 'review', provider }, store, extensionRegistry: registry, isProjectTrusted: () => true, auth: { secrets: ['review-boundary-secret'] },
  onUsage(_name, _model, usage) { usage.totalTokens = 999; usage.promptTokens = 900; return 0.04; },
  compaction: { summarize: async () => 'summary', policy(session) { session.title = 'policy mutation'; session.messages[0].content = 'policy mutation'; return false; } },
};
await assert.rejects(createAgentSession({ ...options, store: { ...store, setRedaction() { throw new Error('store initialization: review-boundary-secret'); } } }), error => error.message === 'store initialization: [REDACTED]');
const sdk = await createAgentSession(options);
options.extensionRegistry = undefined;
const rename = sdk.rename('held rename');
await writing.promise;
const promptOptions = { model: 'admitted-model', blocks: [{ type: 'text', text: 'admitted-block' }] };
const prompt = sdk.prompt('review-boundary-secret', promptOptions);
promptOptions.model = 'mutated-model';
promptOptions.blocks[0].text = 'mutated-block';
releaseWrite.resolve();
await rename; await prompt; await sdk.wait();
assert.equal(provider.turns[0].options.model, 'admitted-model');
assert.equal(sdk.messages()[0].blocks[0].text, 'admitted-block');
assert.equal(sdk.snapshot().usage.totalTokens, 5);
assert.equal(sdk.snapshot().usage.costUsd, 0.04);
await sdk.promptAndWait('second');
assert.equal(sdk.messages()[0].content, '[REDACTED]');
assert.notEqual(sdk.snapshot().title, 'policy mutation');
assert.ok(!JSON.stringify(writes).includes('review-boundary-secret'));
assert.equal(sdk.snapshot().usage.totalTokens, 10);
await sdk.dispose();
assert.equal(cleanups, 0);
await registry.unloadAll();
assert.equal(cleanups, 1);

const held = deferred();
const entered = deferred();
const tools = new ExtensionRegistry();
await tools.load('progress', api => api.registerTool({ name: 'hold', description: 'hold', parameters: { type: 'object' }, execute: async () => { entered.resolve(); await held.promise; return { content: 'late' }; } }));
class Nested extends MockProvider {
  async classify() { return { label: 'yes', usage: { inputTokens: 3, outputTokens: 1, totalTokens: 4 } }; }
  async streamChat(_messages, _chunk, complete) {
    complete({ content: '', toolCalls: [{ id: 'nested', name: 'codemode', input: { code: "await models.classify({model:'virtual-chat:classifier',input:'review-progress-secret',labels:['yes']}); return await tools.hold({});" } }] });
  }
}
const nested = await createAgentSession({ cwd, provider: { kind: 'instance', name: 'mock', provider: new Nested({ type: 'mock', model: 'virtual-chat' }) }, extensionRegistry: tools, isProjectTrusted: () => true, auth: { secrets: ['review-progress-secret'] }, runDefaults: { codemode: { enabled: true } } });
let progressEvents = 0;
const observed = [];
nested.subscribe(event => {
  observed.push(structuredClone(event));
  if (event.type === 'tool.progress') { progressEvents++; event.data.kind = 'observer mutation'; }
});
await nested.prompt('nested');
await Promise.race([entered.promise, nested.wait().then(run => { throw new Error('Run settled before held tool: ' + JSON.stringify(run)); })]);
assert.ok(progressEvents > 0);
assert.ok(!JSON.stringify(observed).includes('review-progress-secret'));
const state = nested.state();
assert.ok(state.run.activeTool.nestedCalls.length > 0);
state.run.activeTool.nestedCalls[0].name = 'observer mutation';
assert.notEqual(nested.state().run.activeTool.nestedCalls[0].name, 'observer mutation');
assert.ok(nested.events().events.filter(event => event.type === 'tool.progress').every(event => event.data.kind === 'codemode'));
assert.ok(!JSON.stringify([nested.state(), nested.events()]).includes('review-progress-secret'));
const waiting = nested.wait();
assert.equal((await nested.stop()).phase, 'stopped');
assert.equal((await waiting).phase, 'stopped');
assert.equal(nested.messages().at(-1).metadata.interrupted, true);
const replay = nested.events();
held.resolve();
await new Promise(done => setTimeout(done, 30));
assert.deepEqual(nested.events(), replay);
await nested.dispose(); await tools.unloadAll();
console.log('SDK public review: fresh persisted canonical trust, queued options, accounting copies, policy copies, store boundary/init error redaction, ownership, nested progress copies and durable stop OK');
`;

describe('SDK emitted public package contract', () => {
  it.each(['file','eval'] as const)('runs a genuine built-Core consumer outside the installation (%s)', async mode => {
    await consumer(async cwd => {
      await writeFile(path.join(cwd, 'consumer.mjs'), runtime);
      const result = await exec(process.execPath, mode==='file'?['consumer.mjs']:['--input-type=module','--eval',runtime], { cwd, timeout: 30_000, maxBuffer: 1024 * 1024 });
      expect(result.stdout).toContain('SDK public consumer:');
      expect(result.stderr).toBe('');
      console.log(String(result.stdout).trim());
    });
  }, 40_000);

  it('runs boundary regressions and nested progress/stop through the genuine public built entry', async () => {
    await consumer(async cwd => {
      await writeFile(path.join(cwd, 'review.mjs'), reviewRuntime);
      const result = await exec(process.execPath, ['review.mjs'], { cwd, timeout: 30_000, maxBuffer: 1024 * 1024 });
      expect(result.stdout).toContain('SDK public review:');
      expect(result.stderr).toBe('');
      console.log(String(result.stdout).trim());
    });
  }, 40_000);

  it('runs native request/header/response/event effects through the copied emitted SDK and durable public store', async () => {
    await consumer(async cwd => {
      const probe = path.join(cwd, 'provider-transport-probe.mjs');
      await cp(path.resolve('packages/core/src/sdk/fixtures/provider-transport-probe.mjs'), probe);
      const result = await exec(process.execPath, [probe], { cwd });
      expect(result.stdout).toBe('PUBLIC_SDK_NATIVE_TRANSPORT_OK\n'); expect(result.stderr).toBe('');
    });
  });

  it('composes an idempotent journal receipt through the public SDK package', async () => {
    await consumer(async cwd => {
      const result = await exec(process.execPath, ['--input-type=module','--eval',`
        import assert from 'node:assert/strict';
        import {createExtensionHostUsage,getSessionAccounting,JsonlSessionStore,SessionManager} from '@ai-harness/core';
        const cwd=process.cwd(),store=new JsonlSessionStore(cwd+'/journal');
        const manager=new SessionManager({store}),session=await manager.create({cwd});
        const owner=new AbortController(),scope={cwd,sessionId:session.id};
        const record=createExtensionHostUsage({sessionManager:manager,scope,signal:owner.signal,authorize:()=>true});
        const receipt={id:'sdk-external',usage:{totalTokens:7,costUsd:0.25}};
        assert.deepEqual(await record(receipt),{status:'accepted'});
        assert.deepEqual(await record(receipt),{status:'accepted'});
        const cold=new SessionManager({store});await cold.loadAllSessions();
        const saved=cold.get(session.id),entries=await cold.getRawEntries(session.id);
        assert.equal(getSessionAccounting(entries,saved.activeLeafId).active.knownCostUsd,0.25);
        assert.deepEqual(saved.messages,[]);
        assert.equal(entries.filter(row=>row.type==='custom').length,1);
        console.log('SDK_EXTERNAL_USAGE_OK');
      `], {cwd});
      expect(result.stdout).toBe('SDK_EXTERNAL_USAGE_OK\n');
      expect(result.stderr).toBe('');
    });
  });

  it('checks positive and rejected public declaration calls using real package exports', async () => {
    await consumer(async cwd => {
      await writeFile(path.join(cwd, 'consumer.ts'), declarations);
      const result = await exec(process.execPath, [path.resolve('node_modules/typescript/bin/tsc'),
        '--noEmit', '--strict', '--skipLibCheck', '--target', 'ES2022', '--module', 'NodeNext',
        '--moduleResolution', 'NodeNext', '--types', 'node', 'consumer.ts'], { cwd, timeout: 30_000, maxBuffer: 1024 * 1024 });
      expect(result.stdout).toBe('');
      expect(result.stderr).toBe('');
    });
  }, 40_000);
});
