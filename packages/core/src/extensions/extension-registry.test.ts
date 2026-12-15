import { describe, expect, it, vi } from 'vitest';
import { MockProvider, ProviderFactory } from '../providers';
import { SessionManager } from '../sessions/session-manager';
import { AI_HARNESS_EXTENSION_API_VERSION } from '../public-api-version';
import { ExtensionRegistry, type ExtensionAPI, type ExtensionRuntimeContext } from './extension-registry';

function context(sessionManager = new SessionManager()): ExtensionRuntimeContext {
  return {
    sessionManager,
    notify: vi.fn(),
  };
}

describe('ExtensionRegistry', () => {
  it('withdraws an entered selection veto hook without handing admission to a replacement',async()=>{
    const registry=new ExtensionRegistry(), foreign=vi.fn(),replacement=vi.fn();
    let entered!:(signal:AbortSignal)=>void, release!:()=>void;
    const started=new Promise<AbortSignal>(done=>entered=done), held=new Promise<void>(done=>release=done);
    const cwd='/source';
    await registry.load('foreign',api=>{api.before('before:session:select',foreign);},{cwd:'/peer',project:true});
    await registry.load('owner',api=>{api.before('before:session:select',async ({signal})=>{entered(signal);await held;});},{cwd,project:true});
    const gate=registry.captureSessionSelection({cwd,current:()=>true,authorize:()=>true},new AbortController().signal);
    const pending=gate.authorize({sessionId:'source',reason:'new'});
    try {
      const signal=await Promise.race([started,pending.then(()=>{throw Error('Selection hook did not enter.');})]);
      await registry.unload('owner');
      await registry.load('owner',api=>{api.before('before:session:select',replacement);},{cwd,project:true});
      expect(signal.aborted).toBe(true);
      expect(await pending).toBe(false);
      expect(gate.current()).toBe(false);
      expect(foreign).not.toHaveBeenCalled();expect(replacement).not.toHaveBeenCalled();
    } finally {release();await pending;await registry.shutdown();}
  });

  it('co-loads opted-in package contributions with kind-specific precedence and owned withdrawal', async () => {
    const registry = new ExtensionRegistry();
    const type = 'package-coexistence-test';
    const candidate = (id: string) => ({ id, packageContributions: true, factory: (api: Parameters<Parameters<ExtensionRegistry['load']>[1]>[0]) => {
      api.registerOption('coexist-flag', { type:'string', description:id, default:id });
      api.registerCommand('coexist', {description:id,handler:()=>id});
      api.registerTool({name:'coexist-tool',description:id,execute:()=>({content:id})});
      api.registerProvider(type,{defaultConfig:{model:id},create:config=>new MockProvider({...config,model:id})});
      api.before('before:agent', event=>({input:event.input+' '+id}));
    }});
    try {
      await registry.replaceManaged([], [candidate('temporary'),candidate('project')]);
      expect(registry.getOptions().find(option=>option.name==='coexist-flag')?.description).toBe('temporary');
      expect(registry.getCommand('coexist')).toBeUndefined();
      expect(await registry.getCommand('coexist:1')?.handler('',context())).toBe('temporary');
      expect(await registry.getCommand('coexist:2')?.handler('',context())).toBe('project');
      expect((await registry.executeTool('coexist-tool',{},context())).content).toBe('temporary');
      expect(ProviderFactory.create({type}).getConfiguredModel()).toBe('project');
      expect((await registry.runBefore('before:agent',{sessionId:'coexist',provider:'mock',input:'start'})).data.input).toBe('start temporary project');
      expect(registry.getContributionDiagnostics()).toHaveLength(4);
      await expect(registry.load('broken', api=>{
        api.registerProvider(type,{create:config=>new MockProvider({...config,model:'broken'})});
        throw new Error('Reject partial provider');
      },undefined,{packageContributions:true})).rejects.toThrow('Reject partial provider');
      expect(ProviderFactory.create({type}).getConfiguredModel()).toBe('project');
      await registry.unload('project');
      expect(ProviderFactory.create({type}).getConfiguredModel()).toBe('temporary');
      const project = candidate('project');
      await registry.load(project.id,project.factory,undefined,project);
      expect(registry.getContributionDiagnostics()).toHaveLength(4);
      await registry.unload('temporary');
      expect(await registry.getCommand('coexist')?.handler('',context())).toBe('project');
      expect((await registry.executeTool('coexist-tool',{},context())).content).toBe('project');
      expect(ProviderFactory.create({type}).getConfiguredModel()).toBe('project');
      await registry.unload('project');expect(ProviderFactory.has(type)).toBe(false);
      expect(registry.getCommands()).toEqual([]);expect(registry.getTools()).toEqual([]);
    } finally { await registry.unloadAll(); }
  });

  it('selects the same workspace tool for declarations and dispatch without masking a global peer', async () => {
    const registry = new ExtensionRegistry(), run = context();
    const local = await run.sessionManager.create({cwd:'/project'}), peer = await run.sessionManager.create({cwd:'/peer'});
    let trusted = true;
    const register = (label: string) => (api: ExtensionAPI) => {
      api.registerTool({name:'scoped-tool',description:label,execute:()=>({content:label})});
    };
    try {
      await registry.load('project',register('project'),{cwd:'/project',project:true,isTrusted:()=>trusted},{packageContributions:true});
      await registry.load('global',register('global'),undefined,{packageContributions:true});
      const invoke = (session: typeof local) => registry.executeTool('scoped-tool',{}, {...run,currentSessionId:session.id,cwd:session.cwd});
      expect(registry.getTools({projectCwd:local.cwd}).map(tool=>tool.extensionId)).toEqual(['project']);
      expect(registry.getTools({projectCwd:peer.cwd}).map(tool=>tool.extensionId)).toEqual(['global']);
      expect(await invoke(local)).toEqual({content:'project'});
      expect(await invoke(peer)).toEqual({content:'global'});
      trusted=false;
      await expect(invoke(local)).rejects.toThrow();
      expect(await invoke(peer)).toEqual({content:'global'});
    } finally {await registry.unloadAll();}
  });

  it('supplies the versioned public API to extension factories', async () => {
    const registry = new ExtensionRegistry();
    let observedVersion: number | undefined;

    await registry.load('version-probe', api => { observedVersion = api.version; });

    expect(observedVersion).toBe(AI_HARNESS_EXTENSION_API_VERSION);
  });

  it('keeps the optional write-only draft sink within a single invocation and refuses controls/oversize',async()=>{
    const registry=new ExtensionRegistry(),writes:string[]=[];let late:((text:string)=>void)|undefined;
    await registry.load('draft',api=>api.registerCommand('fill',{description:'Fill',handler:(_args,_ctx,set)=>{late=set;queueMicrotask(()=>set?.('late microtask'));set?.('\x1b[0m');set?.('é'.repeat(32769));set?.('');set?.('/literal\n!literal');}}));
    const fill=registry.getCommand('fill')!;await fill.handler('',context());expect(late).toBeUndefined();
    await fill.handler('',context(),text=>writes.push(text));late?.('late');expect(writes).toEqual(['','/literal\n!literal']);await registry.unloadAll();
  });
  it('exposes only the requested paste sink and ignores empty, invalid or late input',async()=>{
    const registry=new ExtensionRegistry(),writes:string[]=[];let late:((text:string)=>void)|undefined;
    await registry.load('paste',api=>api.registerCommand('put',{description:'Paste',handler:(_args,_ctx,set,view,paste)=>{expect(set).toBeUndefined();expect(view).toBeUndefined();late=paste;paste?.('');paste?.('\x1b[0m');paste?.('é'.repeat(32769));paste?.('/literal\n!literal');}}));
    await registry.getCommand('put')!.handler('',context(),undefined,undefined,text=>writes.push(text));late?.('late');expect(writes).toEqual(['/literal\n!literal']);await registry.unloadAll();
  });
  it('does not grant a draft or retained title writer to a title-only invocation',async()=>{
    const registry=new ExtensionRegistry(),titles:string[]=[];let late:((text:string)=>void)|undefined;
    await registry.load('title',api=>api.registerCommand('tab',{description:'Tab',handler:(_args,_ctx,draft,view)=>{
      expect(draft).toBeUndefined();expect(Object.isFrozen(view)).toBe(true);late=view?.setTitle;
      for(const value of ['','   ','x\u202ey','x\n','界'.repeat(342),'literal <b>tab</b>'])late?.(value);
      queueMicrotask(()=>late?.('too late'));
    }}));
    await registry.getCommand('tab')!.handler('',context(),undefined,{setTitle:text=>titles.push(text)});late?.('retained');expect(titles).toEqual(['literal <b>tab</b>']);await registry.unloadAll();
  });
  it('captures a command handler once and refuses a retained command after owner retirement',async()=>{
    const registry=new ExtensionRegistry(),original=vi.fn(()=> 'original'),replacement=vi.fn(()=> 'replacement');
    const definition={description:'Proof',handler:original};
    await registry.load('command-owner',api=>api.registerCommand('proof',definition));
    const captured=registry.getCommand('proof')!;definition.handler=replacement;
    expect(await captured.handler('',context())).toBe('original');await registry.unload('command-owner');
    expect(()=>captured.handler('',context())).toThrow('retired');expect(original).toHaveBeenCalledOnce();expect(replacement).not.toHaveBeenCalled();
  });
  it('loads, invokes and unloads extension commands', async () => {
    const registry = new ExtensionRegistry();
    await registry.load('hello', api => {
      api.registerCommand('hello', {
        description: 'Dire bonjour',
        handler: name => `Bonjour ${name || 'monde'}`,
      });
    });

    expect(await registry.getCommand('hello')?.handler('Ada', context())).toBe('Bonjour Ada');
    expect(registry.list()[0]).toMatchObject({ id: 'hello', commands: ['hello'] });

    await registry.unload('hello');
    expect(registry.getCommand('hello')).toBeUndefined();
  });

  it('registers and executes tools with structured details', async () => {
    const registry = new ExtensionRegistry();
    const onCall = vi.fn();
    const onResult = vi.fn();
    registry.on('tool:call', onCall);
    registry.on('tool:result', onResult);
    await registry.load('tools', api => {
      api.registerTool({
        name: 'sum',
        description: 'Additionner deux nombres',
        parameters: { type: 'object' },
        execute: input => {
          const values = input as { a: number; b: number };
          return { content: String(values.a + values.b), details: { operation: 'sum' } };
        },
      });
    });

    await expect(registry.executeTool('sum', { a: 2, b: 3 }, context())).resolves.toEqual({
      content: '5',
      details: { operation: 'sum' },
    });
    expect(onCall).toHaveBeenCalledWith({ tool: 'sum', input: { a: 2, b: 3 } });
    expect(onResult).toHaveBeenCalledWith({ tool: 'sum', isError: false, contentLength: 1 });
    await expect(registry.executeTool('missing', {}, context())).rejects.toThrow('Unknown extension tool');
  });

  it('runs transform hooks sequentially', async () => {
    const registry = new ExtensionRegistry();
    await registry.load('first', api => {
      api.before('before:agent', data => ({ input: `${data.input} one` }));
    });
    await registry.load('second', api => {
      api.before('before:agent', data => ({ input: `${data.input} two` }));
    });

    const result = await registry.runBefore('before:agent', {
      sessionId: 'session-1',
      provider: 'mock',
      input: 'start',
    });

    expect(result).toEqual({
      cancelled: false,
      data: { sessionId: 'session-1', provider: 'mock', input: 'start one two' },
    });
  });

  it('does not run subsequent model hooks after the operation signal is aborted', async () => {
    const registry = new ExtensionRegistry();
    const controller = new AbortController();
    const first = vi.fn(() => { controller.abort(); });
    const skipped = vi.fn();
    await registry.load('model-policy', api => {
      api.before('before:model', first); api.before('before:model', skipped);
    });
    const data = { type: 'classifier' as const, request: { model: 'virtual', input: 'x', labels: ['a'] },
      context: context(), signal: controller.signal };
    expect((await registry.runBefore('before:model', data)).cancelled).toBe(true);
    expect((await registry.runBefore('before:model', data)).cancelled).toBe(true);
    expect(first).toHaveBeenCalledTimes(1); expect(skipped).not.toHaveBeenCalled();
  });

  it('stops hooks on cancellation and preserves the reason', async () => {
    const registry = new ExtensionRegistry();
    const skipped = vi.fn();
    await registry.load('policy', api => {
      api.before('before:provider', () => ({ cancel: true, reason: 'Provider interdit' }));
      api.before('before:provider', skipped);
    });

    const result = await registry.runBefore('before:provider', {
      provider: 'openai',
      messages: [],
      options: {},
    });

    expect(result.cancelled).toBe(true);
    expect(result.reason).toBe('Provider interdit');
    expect(skipped).not.toHaveBeenCalled();
  });

  it('withdraws a pending scoped provider hook without waiting for its callback', async () => {
    const registry=new ExtensionRegistry(), subsequent=vi.fn();
    let enter!:()=>void, finish!:()=>void, remove!:()=>void;
    const entered=new Promise<void>(resolve=>{enter=resolve;}), held=new Promise<void>(resolve=>{finish=resolve;});
    await registry.load('project',api=>{remove=api.before('before:provider',async()=>{enter();await held;});},
      {cwd:'/workspace',project:true,isTrusted:()=>true});
    await registry.load('global',api=>{api.before('before:provider',subsequent);});
    const pending=registry.runBefore('before:provider',{provider:'mock',messages:[],options:{}},undefined,{cwd:'/workspace',current:()=>true});
    try {
      await entered;
      remove();
      expect(await pending).toMatchObject({cancelled:true});
      expect(subsequent).not.toHaveBeenCalled();
    } finally {finish();await registry.unloadAll();}
  });

  it('transforms tool input and can cancel tool execution', async () => {
    const registry = new ExtensionRegistry();
    const execute = vi.fn(input => ({ content: String((input as { value: number }).value) }));
    await registry.load('tool-policy', api => {
      api.registerTool({ name: 'number', description: 'Number', execute });
      api.before('before:tool', data => ({ input: { value: Number((data.input as any).value) * 2 } }));
    });

    await expect(registry.executeTool('number', { value: 3 }, context())).resolves.toEqual({ content: '6' });
    expect(execute).toHaveBeenCalledWith({ value: 6 }, expect.anything(), undefined);

    await registry.load('blocker', api => {
      api.before('before:tool', () => false);
    });
    await expect(registry.executeTool('number', { value: 4 }, context())).rejects.toThrow(
      'Tool execution cancelled by extension hook',
    );
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it('removes owned transform hooks when unloading', async () => {
    const registry = new ExtensionRegistry();
    await registry.load('temporary', api => {
      api.before('before:agent', data => ({ input: data.input.toUpperCase() }));
    });
    expect(registry.list()[0].hooks).toEqual(['before:agent']);

    await registry.unload('temporary');
    const result = await registry.runBefore('before:agent', {
      sessionId: 'session-1', provider: 'mock', input: 'unchanged',
    });
    expect(result.data.input).toBe('unchanged');
  });

  it('captures the longest matching draft completion without invoking it and retires exact registrations',async()=>{
    const registry=new ExtensionRegistry(),base=vi.fn(),specific=vi.fn(),successor=vi.fn();
    let remove!:()=>void;
    await registry.load('base',api=>{api.registerDraftCompletion('ticket:',base);});
    await registry.load('specific',api=>{
      expect(()=>api.registerDraftCompletion('/bad',specific)).toThrow();
      expect(()=>api.registerDraftCompletion('ticket:',specific)).toThrow();
      remove=api.registerDraftCompletion('ticket:team:',specific);
    },{cwd:'/project',project:true,isTrusted:()=>true});
    expect(registry.captureDraftCompletion('other')).toBeUndefined();
    const current=registry.captureDraftCompletion('ticket:team:17')!;
    expect(current).toMatchObject({complete:specific,projectCwd:'/project'});
    expect(base).not.toHaveBeenCalled();expect(specific).not.toHaveBeenCalled();
    remove();expect(current.signal.aborted).toBe(true);
    expect(registry.captureDraftCompletion('ticket:team:17')?.complete).toBe(base);
    await registry.load('successor',api=>{api.registerDraftCompletion('ticket:team:',successor);});
    const next=registry.captureDraftCompletion('ticket:team:17')!;
    remove();await registry.unload('specific');expect(next.signal.aborted).toBe(false);
    expect(registry.captureDraftCompletion('ticket:team:17')).toBe(next);
    await registry.unload('successor');expect(next.signal.aborted).toBe(true);
  });

  it('registers owned fullscreen UI components and removes them on unload', async () => {
    const registry = new ExtensionRegistry();
    await registry.load('ui', api => {
      api.registerUI({
        name: 'status',
        placement: 'status',
        render: context => `Session: ${context.currentSessionId ?? 'aucune'}`,
      });
    });

    const component = registry.getUIComponents()[0];
    expect(component.render({ currentSessionId: 's1' })).toBe('Session: s1');
    expect(registry.list()[0].uiComponents).toEqual(['status']);
    await registry.unload('ui');
    expect(registry.getUIComponents()).toEqual([]);
  });

  it('scopes explicit tool output preferences and retires captured views', async () => {
    const registry = new ExtensionRegistry();
    try {
      let addPanel!: () => void;
      await registry.load('collapse', api => {
        api.registerToolOutputView(false);
        addPanel = () => { api.registerUI({ name:'panel', render:()=>'Panel' }); };
      });
      const old = registry.captureToolOutputView('/project')!;
      addPanel();
      expect(old.current()).toBe(true);
      await registry.load('expand', api => { api.registerToolOutputView(true); }, { project:true, cwd:'/project' });
      const selected = registry.captureToolOutputView('/project')!;
      expect(old.current()).toBe(false);
      expect(selected.expanded).toBe(true);
      expect(registry.captureToolOutputView('/elsewhere')?.expanded).toBe(false);
      await registry.unload('expand');
      expect(selected.current()).toBe(false);
      expect(old.current()).toBe(false);
      expect(registry.captureToolOutputView('/project')?.expanded).toBe(false);
      await registry.unload('collapse');
      expect(registry.captureToolOutputView('/project')).toBeUndefined();
    } finally { await registry.shutdown(); }
  });

  it('copies working indicator frames without invoking array accessors', async () => {
    const registry = new ExtensionRegistry(), render = vi.fn(() => 'Working');
    const frames = ['a', 'b'], get = vi.fn(() => 'unsafe');
    const accessor = Object.defineProperty(['a'], '0', { get });
    try {
      await registry.load('indicator', api => {
        expect(() => api.registerUI({ name: 'invalid', placement: 'working', frames: accessor, render })).toThrow('Invalid working indicator.');
        api.registerUI({ name: 'indicator', placement: 'working', frames, render });
      });
      frames[0] = 'changed';
      expect(registry.getUIComponents()[0].frames).toEqual(['a', 'b']);
      expect(get).not.toHaveBeenCalled();
      expect(render).not.toHaveBeenCalled();
    } finally { await registry.shutdown(); }
  });

  it('rejects a UI registration retired during capture and never enters a retired panel callback',async()=>{
    const registry=new ExtensionRegistry(),render=vi.fn(()=> 'frame');let api!:ExtensionAPI;
    await registry.load('panel',value=>{api=value;api.registerUI({name:'first',render});});
    const captured=registry.getUIComponents()[0];let closed:Promise<boolean>|undefined;
    expect(()=>api.registerUI({name:'late',get render(){closed=registry.unload('panel');return render;}})).toThrow();await closed;
    await registry.load('panel',value=>value.registerUI({name:'first',render}));expect(()=>captured.render({})).toThrow();expect(render).not.toHaveBeenCalled();expect(registry.getUIComponents().map(row=>row.name)).toEqual(['first']);await registry.unloadAll();
  });
  it('retires the exact panel contribution even if its owner registers the name again',async()=>{
    const registry=new ExtensionRegistry(),render=vi.fn(()=> 'footer');let dispose!:()=>void, api!:ExtensionAPI;
    await registry.load('panel',value=>{api=value;dispose=api.registerUI({name:'slot',placement:'footer',render});});
    const old=registry.getUIComponents()[0];dispose();api.registerUI({name:'slot',placement:'footer',render});dispose();
    expect(()=>old.render({})).toThrow('UI component retired.');expect(render).not.toHaveBeenCalled();expect(registry.getUIComponents()[0].render({})).toBe('footer');await registry.unloadAll();
  });
  it('does not deliver captured selection receipts to replacement observers', async () => {
    const registry = new ExtensionRegistry(), original = vi.fn(), replacement = vi.fn(), peer = vi.fn(), foreign = vi.fn();
    try {
      await registry.load('owner', api => api.on('selection:model', original));
      await registry.load('peer', api => api.on('selection:model', peer), {project:true,cwd:'/workspace'});
      await registry.load('foreign', api => api.on('selection:model', foreign), {project:true,cwd:'/other'});
      const publish = registry.captureSelectionObservers({cwd:'/workspace',current:()=>true,authorize:()=>true});
      await registry.unload('owner');
      await registry.load('owner', api => api.on('selection:model', replacement));
      await publish('selection:model', {sessionId:'session',provider:'mock',model:'next',previousProvider:'mock',previousModel:'old'});
      expect(original).not.toHaveBeenCalled();
      expect(replacement).not.toHaveBeenCalled();
      expect(foreign).not.toHaveBeenCalled();
      expect(peer).toHaveBeenCalledOnce();
    } finally { await registry.shutdown(); }
  });

  it('bridges SessionManager lifecycle events', async () => {
    const registry = new ExtensionRegistry();
    const manager = new SessionManager();
    const listener = vi.fn();
    let unsubscribe: (() => void) | undefined;
    registry.attachSessionManager(manager);
    await registry.load('observer', api => {
      unsubscribe = api.on('session:create', listener);
    });

    const session = await manager.create({ title: 'Extension event' });
    expect(listener).toHaveBeenCalledWith({ sessionId: session.id, title: 'Extension event' });

    unsubscribe?.();
    await manager.create({ title: 'Ignored event' });
    expect(listener).toHaveBeenCalledOnce();
    await registry.shutdown();
  });

  it('registers dynamic providers and removes them on unload', async () => {
    const registry = new ExtensionRegistry();
    await registry.load('provider-extension', api => {
      api.registerProvider('example-provider', {
        defaultConfig: { model: 'example-model' },
        create: config => new MockProvider(config, ['Extension provider response']),
      });
    });

    expect(ProviderFactory.has('example-provider')).toBe(true);
    const provider = ProviderFactory.create({ type: 'example-provider' as never });
    expect(await provider.chat([])).toMatchObject({ content: 'Extension provider response' });

    await registry.unload('provider-extension');
    expect(ProviderFactory.has('example-provider')).toBe(false);
  });

  it('rolls back partial registrations when a factory fails', async () => {
    const registry = new ExtensionRegistry();

    await expect(registry.load('broken', api => {
      api.registerCommand('temporary', { description: 'Temporary', handler: () => undefined });
      throw new Error('Factory failure');
    })).rejects.toThrow('Factory failure');

    expect(registry.getCommand('temporary')).toBeUndefined();
    expect(registry.list()).toEqual([]);
  });

  it('supports an application-provided reload handler', async () => {
    const registry = new ExtensionRegistry();
    const reload = vi.fn().mockResolvedValue(undefined);
    registry.setReloadHandler(reload);

    await registry.reload();

    expect(reload).toHaveBeenCalledOnce();
  });
});
