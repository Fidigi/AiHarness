import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { MockProvider, ExtensionRegistry, SessionManager, JsonlSessionStore, AgentRuntime, resolveRoutedImageTarget, type Message, type ChatOptions, type ChatResponse, type PublishedModelMetadata, type MessageContentBlock } from '../index.js';
import { VirtualSelectionProvider } from '../providers/virtual-models.js';
import { modelImagePng } from '../../../../tests/fixtures/model-image.mjs';
const roots: string[] = [];
afterEach(async () => { await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true }))); });
type Image = Extract<MessageContentBlock, { type: 'image' }>;
const image = (width = 320): Image => ({ type: 'image', mediaType: 'image/png', url: 'data:image/png;base64,' + modelImagePng(width, width / 2).toString('base64') });
const width = (block: Image) => Buffer.from(block.url.split(',')[1], 'base64').readUInt32BE(16);
class ImageProvider extends MockProvider {
  readonly calls: Message[][] = [];
  override getPublishedModels(): PublishedModelMetadata[] { return ['wide', 'small'].map((id, index) => ({ id, name: id,
    capabilities: { imageInput: true, reasoning: false, toolCalls: true }, inputLimits: { images: { resize: { maxWidth: index ? 16 : 64, maxHeight: index ? 16 : 64, maxBytes: 4718592, jpegQuality: 80 } } } })); }
  override async streamChat(messages: Message[], _chunk: (chunk: string) => void, complete?: (response?: ChatResponse) => void, _error?: (error: Error) => void, options?: ChatOptions): Promise<void> {
    this.calls.push(structuredClone(messages)); const last = messages.at(-1); complete?.({ content: last?.role === 'user' && last.content.includes('tool') ? '' : 'image-ready', model: options?.model ?? 'wide',
      ...(last?.role === 'user' && last.content.includes('tool') ? { toolCalls: [{ id: 'image-call-' + this.calls.length, name: 'image_probe', input: {} }] } : {}), usage: { promptTokens: 8, completionTokens: 2, totalTokens: 10 } });
  }
}
async function fixture(autoResize = true, toolImage: Image = image(360)) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-image-append-')); roots.push(root); const manager = new SessionManager({ store: new JsonlSessionStore(root) }), registry = new ExtensionRegistry(), provider = new ImageProvider({ type: 'mock' });
  await registry.load('synthetic-images', api => { api.registerTool({ name: 'image_probe', description: 'Synthetic image', execute: () => ({ content: 'tool-image', blocks: [toolImage] }) }); });
  const settings = { autoResize, blockImages: false };
  const runtime = new AgentRuntime({ sessionManager: manager, extensionRegistry: registry, resolveProvider: () => provider, isProjectTrusted: () => true, resolveImageOptions: () => settings }), session = await manager.create({ title: 'Image append' });
  const run = async (input: string, blocks?: MessageContentBlock[], model = 'wide') => { const started = await runtime.start({ sessionId: session.id, cwd: root, provider: 'mock', model, input, blocks }); expect((await runtime.wait(started.id))?.phase).toBe('completed'); };
  return { root, manager, registry, provider, runtime, session, run, settings };
}
it('prepares new prompt and post-hook tool images once before journal append, retains exact prepared bytes across reload/model switch', async () => {
  const f = await fixture(), input = image(), replacement = image(480); await f.registry.load('image-hook', api => { api.before('before:tool:result', data => ({ result: { ...data.result, blocks: [replacement] } })); });
  await f.run('tool probe', [{ type: 'text', text: 'tool probe' }, input]); const messages = f.manager.get(f.session.id)!.messages, user = messages.find(row => row.role === 'user')!, tool = messages.find(row => row.role === 'tool')!;
  expect(tool.blocks, tool.content).toContainEqual(expect.objectContaining({ type: 'image' })); const userImage = user.blocks!.find(block => block.type === 'image') as Image, toolImage = tool.blocks!.find(block => block.type === 'image') as Image; expect(width(userImage)).toBe(64); expect(width(toolImage)).toBe(64); expect(user.content).toContain('original 320x160'); expect(tool.content).toContain('original 480x240'); expect(input.url).not.toBe(userImage.url); expect(width(replacement)).toBe(480); expect(f.provider.calls[1].filter(row => row.role === 'tool')[0].blocks).toContainEqual(toolImage);
  const journal = await readFile(path.join(f.root, f.session.id + '.jsonl'), 'utf8'); expect(journal).toContain(userImage.url); expect(journal).not.toContain(input.url); expect(journal).not.toContain(replacement.url); const loaded = new SessionManager({ store: new JsonlSessionStore(f.root) }); await loaded.loadAllSessions(); expect(loaded.get(f.session.id)?.messages.find(row => row.id === user.id)?.blocks).toContainEqual(userImage);
  await f.run('next prompt', [{ type: 'text', text: 'next prompt' }, input], 'small'); const last = f.manager.get(f.session.id)!.messages.filter(row => row.role === 'user').at(-1)!; expect(last.blocks, last.content).toContainEqual(expect.objectContaining({ type: 'image' })); expect(width(last.blocks!.find(block => block.type === 'image') as Image)).toBe(16); expect(f.provider.calls.at(-1)?.find(row => row.id === user.id)?.blocks).toContainEqual(userImage); expect(f.manager.get(f.session.id)!.messages.find(row => row.id === tool.id)?.blocks).toContainEqual(toolImage);
});
it('prepares native custom-trigger images before their first append and retains custom provenance after cold restore',async()=>{
  const f=await fixture(),input=image();
  const run=await f.runtime.start({sessionId:f.session.id,cwd:f.root,provider:'mock',model:'wide',input:'custom media',blocks:[{type:'text',text:'RICH_CUSTOM_TEXT'},input],trigger:{kind:'custom',type:'media:review'},maxRetries:0});expect((await f.runtime.wait(run.id))?.phase).toBe('completed');
  const custom=(await f.manager.getRawEntries(f.session.id)).find(entry=>entry.type==='custom_message')!;expect(custom).toMatchObject({type:'custom_message',customType:'media:review',display:true,blocks:expect.any(Array)});
  if(custom.type!=='custom_message')throw Error('Missing custom entry');const prepared=custom.blocks!.find(block=>block.type==='image') as Image;expect(width(prepared)).toBe(64);expect(f.session.messages.filter(message=>message.role==='user')).toEqual([]);
  const visible=f.provider.calls[0].find(message=>message.content.includes('[Custom Message: media:review]'))!;expect(visible.blocks).toContainEqual(prepared);expect(JSON.stringify(visible)).toContain('RICH_CUSTOM_TEXT');
  const cold=new SessionManager({store:new JsonlSessionStore(f.root)});await cold.loadAllSessions();expect((await cold.getRawEntries(f.session.id)).find(entry=>entry.id===custom.id)).toMatchObject({blocks:custom.blocks});
  for(const copy of [await f.manager.forkSession(f.session.id),await f.manager.cloneSession(f.session.id)]){expect(copy).not.toBeNull();expect((await f.manager.getRawEntries(copy!.id)).find(entry=>entry.type==='custom_message')).toMatchObject({blocks:custom.blocks});}
  await f.run('later',undefined,'small');expect(f.provider.calls.at(-1)?.find(message=>message.content.includes('[Custom Message: media:review]'))?.blocks).toContainEqual(prepared);
  f.settings.blockImages=true;await f.run('blocked media');expect(f.provider.calls.at(-1)?.find(message=>message.content.includes('[Custom Message: media:review]'))?.blocks?.some(block=>block.type==='image')).toBe(false);
  const journal=await readFile(path.join(f.root,f.session.id+'.jsonl'),'utf8');expect(journal).toContain(prepared.url);expect(journal).not.toContain(input.url);
});

it('admits owned rich custom journal data without a model and rejects accessors, authority fields and the unchanged custom-entry size bound',async()=>{
  const f=await fixture(),input=image(8),blocks=[{type:'text' as const,text:'CUSTOM_RICH'},input],entry=await f.manager.appendCustomMessage(f.session.id,'media:quiet','compat',{blocks,details:{private:'NOT_MODEL'},display:false});
  input.url='changed';blocks[0].text='changed';expect(entry).toMatchObject({display:false,blocks:[{type:'text',text:'CUSTOM_RICH'},expect.objectContaining({type:'image'})]});expect(f.provider.calls).toEqual([]);expect(f.session.messages).toEqual([]);
  let accessed=false;for(const invalid of [[null],[{type:'text',get text(){accessed=true;return 'secret';}}],[{type:'image',mediaType:'image/png',url:'https://example.invalid/image'}],[{type:'text',text:'x',sessionId:'foreign'}],[{type:'text',text:'x'.repeat(2*1024*1024)}]])await expect(f.manager.appendCustomMessage(f.session.id,'media:bad','compat',{blocks:invalid as never})).rejects.toThrow();expect(accessed).toBe(false);
  await f.run('inspect');const projected=JSON.stringify(f.provider.calls[0]);expect(projected).toContain('CUSTOM_RICH');expect(projected).not.toContain('NOT_MODEL');expect(projected).not.toContain('changed');
});

it('admits idle rich host sends through native preparation without a quiet model turn or fabricated custom users',async()=>{
  const f=await fixture();await f.manager.update(f.session.id,{cwd:f.root});const runtime=new AgentRuntime({sessionManager:f.manager,extensionRegistry:f.registry,resolveProvider:()=>f.provider,isProjectTrusted:()=>true,resolveImageOptions:()=>f.settings,resolveHostControlCwd:async cwd=>cwd,resolveHostControlRequest:async()=>({provider:'mock',model:'wide',maxRetries:0})});
  try{const control=runtime.createHostControl(f.session.id)!;
    expect(await control.send({kind:'custom',type:'media:quiet',content:'quiet media',blocks:[image()]})).toEqual({status:'accepted'});expect(f.provider.calls).toEqual([]);expect(runtime.getSessionRun(f.session.id)).toBeUndefined();expect(f.session.messages).toEqual([]);
    const quiet=(await f.manager.getRawEntries(f.session.id)).find(entry=>entry.type==='custom_message') as {blocks:MessageContentBlock[]};expect(width(quiet.blocks.find(block=>block.type==='image') as Image)).toBe(64);
    expect(await control.send({kind:'user',content:'',blocks:[image()]})).toEqual({status:'accepted'});await runtime.wait(runtime.getSessionRun(f.session.id)!.id);expect(f.provider.calls).toHaveLength(1);expect(f.session.messages.filter(message=>message.role==='user')).toHaveLength(1);
    expect(await control.send({kind:'custom',type:'media:turn',content:'custom media turn',triggerTurn:true,blocks:[image()]})).toEqual({status:'accepted'});await runtime.wait(runtime.getSessionRun(f.session.id)!.id);expect(f.provider.calls).toHaveLength(2);expect(f.session.messages.filter(message=>message.role==='user')).toHaveLength(1);expect((await f.manager.getRawEntries(f.session.id)).filter(entry=>entry.type==='custom_message')).toHaveLength(2);
    for(const call of f.provider.calls)expect(call.some(message=>message.blocks?.some(block=>block.type==='image'))).toBe(true);
  }finally{runtime.closeTerminalComponentHost();}
});

it('withdraws a quiet rich send during image-option admission without a run, image append or model call',async()=>{
  const f=await fixture();await f.manager.update(f.session.id,{cwd:f.root});let entered!:()=>void,release!:()=>void;const ready=new Promise<void>(resolve=>{entered=resolve;}),held=new Promise<void>(resolve=>{release=resolve;}),caller=new AbortController();
  const runtime=new AgentRuntime({sessionManager:f.manager,extensionRegistry:f.registry,resolveProvider:()=>f.provider,isProjectTrusted:()=>true,resolveImageOptions:async()=>{entered();await held;return f.settings;},resolveHostControlCwd:async cwd=>cwd,resolveHostControlRequest:async()=>({provider:'mock',model:'wide'})});
  try{const pending=runtime.createHostControl(f.session.id)!.send({kind:'custom',type:'media:cancelled',content:'Not admitted',blocks:[image()]},{signal:caller.signal});await ready;caller.abort();expect(await pending).toEqual({status:'cancelled'});release();await new Promise(resolve=>setTimeout(resolve,0));expect((await f.manager.getRawEntries(f.session.id)).filter(entry=>entry.type==='custom_message')).toEqual([]);expect(f.provider.calls).toEqual([]);expect(runtime.getSessionRun(f.session.id)).toBeUndefined();}finally{release();runtime.closeTerminalComponentHost();}
});

it('omits failed prompt images with a hint but preserves failed post-hook tool bytes and successful tool accounting', async () => {
  const malformed: Image = { type: 'image', mediaType: 'image/png', url: 'data:image/png;base64,AA==' }, f = await fixture(true, malformed); await f.run('tool invalid', [{ type: 'text', text: 'tool invalid' }, malformed]); const messages = f.manager.get(f.session.id)!.messages, user = messages.find(row => row.role === 'user')!, tool = messages.find(row => row.role === 'tool')!; expect(user.blocks!.some(block => block.type === 'image')).toBe(false); expect(user.content).toContain('Image omitted'); expect(tool.blocks).toContainEqual(malformed); expect(tool.isError).toBe(false); expect(f.manager.get(f.session.id)?.usage?.totalTokens).toBe(20);
});
it('honors trusted autoResize=false for both new prompt and tool without rewriting their original data', async () => {
  const input = image(), toolInput = image(480), f = await fixture(false, toolInput); await f.run('tool raw', [{ type: 'text', text: 'tool raw' }, input]); const messages = f.manager.get(f.session.id)!.messages; expect(messages.find(row => row.role === 'user')?.blocks).toContainEqual(expect.objectContaining({ url: input.url })); expect(messages.find(row => row.role === 'tool')?.blocks).toContainEqual(expect.objectContaining({ url: toolInput.url })); expect(messages.filter(row => ['user', 'tool'].includes(row.role)).map(row => row.content).join('')).not.toContain('displayed at');
});
it('prepares queued follow-up images at their own first append without rewriting the initial image', async () => {
  const f = await fixture(), input = image(), next = image(480); let entered!: () => void, release!: () => void; const ready = new Promise<void>(resolve => { entered = resolve; }), gate = new Promise<void>(resolve => { release = resolve; }), stream = f.provider.streamChat.bind(f.provider);
  f.provider.streamChat = async (...args: Parameters<typeof stream>) => { if (!f.provider.calls.length) { entered(); await gate; } return stream(...args); };
  const run = await f.runtime.start({ sessionId: f.session.id, cwd: f.root, provider: 'mock', model: 'wide', input: 'initial', blocks: [input] });
  try { await ready; f.runtime.enqueue(run.id, 'follow-up', 'queued', [next]); } finally { release(); }
  expect((await f.runtime.wait(run.id))?.phase).toBe('completed'); const users = f.manager.get(f.session.id)!.messages.filter(row => row.role === 'user'); expect(users).toHaveLength(2); expect(users[0].blocks).toContainEqual({ type: 'text', text: 'initial' }); expect(users[1].blocks).toContainEqual({ type: 'text', text: 'queued' }); for (const row of users) expect(width(row.blocks!.find(block => block.type === 'image') as Image)).toBe(64); expect(f.provider.calls.at(-1)?.find(row => row.id === users[0].id)?.blocks).toEqual(users[0].blocks); const journal = await readFile(path.join(f.root, f.session.id + '.jsonl'), 'utf8'); expect(journal).not.toContain(input.url); expect(journal).not.toContain(next.url);
});
it.each(['ordinary','user','custom'] as const)('prepares a %s queued image for an extension-selected destination without rewriting the initial image',async kind=>{
  const f=await fixture(),initial=image(),queued=image(480),destination=new ImageProvider({type:'picked',model:'small'});
  await f.manager.update(f.session.id,{cwd:f.root});
  const providers=new Map([['mock',f.provider],['picked',destination]]);
  const runtime=new AgentRuntime({sessionManager:f.manager,extensionRegistry:f.registry,resolveProvider:name=>providers.get(name),isProjectTrusted:()=>true,resolveImageOptions:()=>f.settings,
    resolveHostControlCwd:async cwd=>cwd,resolveHostControlRequest:async()=>({provider:'mock',model:'wide'}),
    resolveHostSelection:async(session,_signal,current)=>({provider:current?.provider??session.providerConfig?.type??'mock',model:current?.model??session.model??'wide',thinking:'off',availableTools:['select_images'],activeTools:['select_images']}),
    applyHostSelection:async(session,change,signal,_current,isCurrent)=>{if(change.kind!=='model'||change.provider!=='picked'||change.model!=='small'||signal.aborted||isCurrent?.()===false)return false;await f.manager.update(session.id,{providerConfig:{type:'picked',model:'small'},model:'small'});return true;}});
  await f.registry.load('image-selection',api=>api.registerTool({name:'select_images',description:'Select the admitted image destination',execute:async(_input,context)=>({content:JSON.stringify(await context.hostControl!.selection!.apply({kind:'model',provider:'picked',model:'small'}))})}));
  let entered!:()=>void,release!:()=>void;const ready=new Promise<void>(resolve=>{entered=resolve;}),hold=new Promise<void>(resolve=>{release=resolve;});
  f.provider.streamChat=async(messages,_chunk,complete)=>{f.provider.calls.push(structuredClone(messages));entered();await hold;complete?.({content:'',model:'wide',toolCalls:[{id:'select-images',name:'select_images',input:{}}],usage:{promptTokens:8,completionTokens:2,totalTokens:10}});};
  const run=await runtime.start({sessionId:f.session.id,cwd:f.root,provider:'mock',model:'wide',input:'initial image',blocks:[initial],maxRetries:0});
  try{await ready;if(kind==='ordinary')runtime.enqueue(run.id,'follow-up','queued image',[queued]);else {
    const message={content:'queued image',blocks:[queued],delivery:'followUp' as const};
    expect(await runtime.createHostControl(f.session.id)!.send(kind==='custom'?{...message,kind,type:'media:queued'}:{...message,kind:'user'})).toEqual({status:'accepted'});
  }}finally{release();}
  expect((await runtime.wait(run.id))?.phase).toBe('completed');expect(f.provider.calls).toHaveLength(1);expect(destination.calls).toHaveLength(2);
  const users=f.session.messages.filter(message=>message.role==='user');expect(users).toHaveLength(kind==='custom'?1:2);
  const queuedEntry=kind==='custom'?(await f.manager.getRawEntries(f.session.id)).find(entry=>entry.type==='custom_message'&&entry.customType==='media:queued'):users[1];
  const first=users[0].blocks!.find(block=>block.type==='image') as Image,next=(queuedEntry as {blocks:MessageContentBlock[]}).blocks.find(block=>block.type==='image') as Image;
  expect(width(first)).toBe(64);expect(width(next)).toBe(16);expect(destination.calls.at(-1)?.find(message=>message.id===users[0].id)?.blocks).toEqual(users[0].blocks);
  expect(f.session.messages.at(-1)).toMatchObject({provider:'picked',model:'small'});expect(f.session.usage.totalTokens).toBe(30);
  const journal=await readFile(path.join(f.root,f.session.id+'.jsonl'),'utf8');expect(journal).not.toContain(initial.url);expect(journal).not.toContain(queued.url);expect(journal).toContain(next.url);
});

it('uses last successful physical limits for virtual prompts and the current physical responder for tool images without speculative routing', async () => {
  const f = await fixture(), input = image(); let routes = 0;
  await f.registry.load('image-router', api => { api.registerVirtualModel({ provider: 'router', id: 'auto', route: () => ({ provider: 'physical', id: ++routes <= 2 ? 'wide' : 'small', state: { routes } }) }); });
  const virtual = new VirtualSelectionProvider(f.registry.virtualModels, 'router'), runtime = new AgentRuntime({ sessionManager: f.manager, extensionRegistry: f.registry, resolveProvider: name => name === 'physical' ? f.provider : virtual, isProjectTrusted: () => true });
  const run = async (inputText: string) => { const started = await runtime.start({ sessionId: f.session.id, cwd: f.root, provider: 'router', model: 'auto', input: inputText, blocks: [{ type: 'text', text: inputText }, input] }); expect((await runtime.wait(started.id))?.phase).toBe('completed'); };
  await run('tool first'); expect(routes).toBe(2); let messages = f.manager.get(f.session.id)!.messages; expect(width(messages.find(row => row.role === 'user')!.blocks!.find(block => block.type === 'image') as Image)).toBe(320); const firstTool = messages.find(row => row.role === 'tool')!; expect(width(firstTool.blocks!.find(block => block.type === 'image') as Image)).toBe(64);
  await f.manager.addMessage(f.session.id, { role: 'assistant', content: 'failed', provider: 'physical', model: 'small', metadata: { outputError: 'synthetic failure' } });
  await run('tool second'); expect(routes).toBe(4); messages = f.manager.get(f.session.id)!.messages; expect(width(messages.filter(row => row.role === 'user').at(-1)!.blocks!.find(block => block.type === 'image') as Image)).toBe(64); expect(width(messages.filter(row => row.role === 'tool').at(-1)!.blocks!.find(block => block.type === 'image') as Image)).toBe(16); expect(messages.find(row => row.id === firstTool.id)?.blocks).toEqual(firstTool.blocks); expect(f.provider.calls).toHaveLength(4);
});
it('cancels pending routed-image metadata resolution and rejects an asynchronously changed branch', async () => {
  const f = await fixture(); await f.manager.addMessage(f.session.id, { role: 'assistant', content: 'prior', provider: 'physical', model: 'wide' }); const controller = new AbortController(), pending = resolveRoutedImageTarget(f.manager, f.session.id, f.registry.virtualModels, () => new Promise(() => {}), controller.signal); controller.abort(); await expect(pending).rejects.toBeDefined();
  let entered!: () => void, release!: (provider: ImageProvider) => void; const ready = new Promise<void>(resolve => { entered = resolve; }), changed = resolveRoutedImageTarget(f.manager, f.session.id, f.registry.virtualModels, () => { entered(); return new Promise<ImageProvider>(resolve => { release = resolve; }); }); const outcome = expect(changed).rejects.toThrow('Image preparation context changed.'); await ready; await f.manager.appendCustomEntry(f.session.id, 'image-test', { changed: true }); release(f.provider); await outcome;
});
it('blocks conversation images after provider hooks without changing prepared history and restores them when trusted policy is disabled', async () => {
  const f = await fixture(), input = image(); f.settings.blockImages = true;
  await f.registry.load('inject-image', api => { api.before('before:provider', data => ({ ...data, messages: data.messages.map((message: Message) => message.role === 'user' ? { ...message, blocks: [...message.blocks ?? [], input] } : message) })); });
  await f.run('tool blocked', [{ type: 'text', text: 'tool blocked' }, input]); expect(f.provider.calls).toHaveLength(2); for (const call of f.provider.calls) { expect(call.flatMap(row => row.blocks ?? []).some(block => block.type === 'image')).toBe(false); expect(call.map(row => row.content).join('')).toContain('Image reading is disabled.'); }
  const saved = f.manager.get(f.session.id)!.messages.filter(row => ['user', 'tool'].includes(row.role)); for (const row of saved) expect(width(row.blocks!.find(block => block.type === 'image') as Image)).toBe(64); await f.registry.unload('inject-image'); f.settings.blockImages = false; await f.run('visible again'); for (const row of saved) { expect(f.provider.calls.at(-1)?.find(message => message.id === row.id)?.blocks).toEqual(row.blocks); expect(f.manager.get(f.session.id)?.messages.find(message => message.id === row.id)?.blocks).toEqual(row.blocks); }
});
it('withdraws pending image settings before append and never persists late image results after caller cancellation', async () => {
  const manager = new SessionManager(), registry = new ExtensionRegistry(), provider = new ImageProvider({ type: 'mock' }), controller = new AbortController(); let entered!: () => void; const ready = new Promise<void>(resolve => { entered = resolve; }); const runtime = new AgentRuntime({ sessionManager: manager, extensionRegistry: registry, resolveProvider: () => provider, isProjectTrusted: () => true, resolveImageOptions: () => { entered(); return new Promise(() => {}); } }), session = await manager.create({ title: 'Cancelled image' }); const started = await runtime.start({ sessionId: session.id, cwd: os.tmpdir(), provider: 'mock', model: 'wide', input: 'cancelled', blocks: [image()], signal: controller.signal }); await ready; controller.abort(); expect((await runtime.wait(started.id))?.phase).toBe('stopped'); expect(manager.get(session.id)?.messages).toEqual([]); expect(provider.calls).toEqual([]);
});
