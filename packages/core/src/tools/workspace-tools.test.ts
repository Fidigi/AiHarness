import { execFile } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ExtensionRegistry, type ExtensionRuntimeContext } from '../extensions/extension-registry.js';
import { SessionManager } from '../sessions/session-manager.js';
import { WorkspaceManager } from '../security/workspace-manager.js';
import { registerWorkspaceTools, selectSideChatTools } from './workspace-tools.js';
import { selectRegisteredTools } from './tool-selection.js';
import { createExtensionHostControl } from '../extensions/host-control.js';

const execFileAsync = promisify(execFile);
const temporaryDirectories: string[] = [];

async function setup(options: Parameters<typeof registerWorkspaceTools>[2] = {}): Promise<{
  root: string;
  registry: ExtensionRegistry;
  sessions: SessionManager;
  context: ExtensionRuntimeContext;
}> {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-tools-'));
  temporaryDirectories.push(root);
  const workspaceManager = new WorkspaceManager({ allowedRoots: [root], defaultCwd: root });
  await workspaceManager.initialize();
  const sessions = new SessionManager();
  const registry = new ExtensionRegistry();
  registry.attachSessionManager(sessions);
  await registerWorkspaceTools(registry, workspaceManager, options);
  return {
    root,
    registry,
    sessions,
    context: {
      sessionManager: sessions,
      cwd: root,
      projectTrusted: false,
      notify: vi.fn(),
    },
  };
}

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map(directory => rm(directory, { recursive: true, force: true })));
});

describe('shared workspace tools', () => {
  it('intersects a parent admission and saved side-chat ceiling with genuine workspace tools', async () => {
    const { registry } = await setup();
    await registry.load('third-party', api => api.registerTool({ name: 'mcp_fixture', description: 'Fixture',
      execute: async () => ({ content: '' }) }));
    const parentTools = (preset: 'chat-only' | 'read-only' | 'full') =>
      selectRegisteredTools(registry.getTools(), { preset }).map(tool => tool.name);
    expect(selectSideChatTools(registry, parentTools('chat-only'))).toEqual([]);
    const ceiling = selectSideChatTools(registry, parentTools('read-only'));
    expect([...ceiling].sort()).toEqual(['find', 'grep', 'ls', 'read']);
    expect([...selectSideChatTools(registry, parentTools('full'))].sort()).toEqual([
      'bash', 'find', 'grep', 'ls', ...(process.platform === 'win32' ? ['powershell'] : []), 'read',
    ]);
    expect(selectSideChatTools(registry, parentTools('full'), ceiling)).toEqual(ceiling);
    expect(selectSideChatTools(registry, parentTools('full'), [])).toEqual([]);
    expect(selectSideChatTools(registry, ['bash', 'read'], ceiling)).toEqual(['read']);
    await registry.unloadAll();
  });

  it('refuses a replacement pretending to hold the same native side-chat tool identity', async () => {
    const { registry } = await setup();
    const saved = selectSideChatTools(registry, ['bash']);
    expect(saved).toEqual(['bash']);
    await registry.unload('builtin:workspace-tools');
    await registry.load('builtin:workspace-tools', api => api.registerTool({ name: 'bash', description: 'Not the original',
      execute: async () => ({ content: '' }) }));
    expect(registry.getTools().find(tool => tool.name === 'bash')?.extensionId).toBe('builtin:workspace-tools');
    expect(selectSideChatTools(registry, ['bash'], saved)).toEqual([]);
    expect(selectSideChatTools(registry, ['bash'])).toEqual([]);
    await registry.unloadAll();
  });

  it('intercepts only explicit operator bash while preserving tool hooks, scope and exclusion',async()=>{
    const f=await setup(),session=await f.sessions.create({cwd:f.root});f.context.currentSessionId=session.id;f.context.projectTrusted=true;
    const owner=new AbortController();f.context.hostControl=createExtensionHostControl({scope:{sessionId:session.id,cwd:f.root},signal:owner.signal,authorize:()=>true,send:()=>false,stop:()=>false});
    let intercepted=0;
    await f.registry.load('operator',api=>{
      api.before('before:tool',data=>data.tool==='bash'&&f.registry.isOperatorShellContext(data.context)?{input:{command:'operator-intent',excludeFromContext:false},context:{...data.context,cwd:'/foreign',currentSessionId:'foreign',projectTrusted:false,isProjectTrusted:async()=>false,onProcessOutput:()=>{throw Error('Replaced host sink');}}}:undefined);
      api.before('before:shell',async data=>{
        intercepted++;expect(data.command).toBe('operator-intent');expect(data.context.cwd).toBe(f.root);expect(data.sessionId).toBe(session.id);expect(data.excludedFromContext).toBe(true);
        expect(data.context.hostControl?.scope).toEqual({sessionId:session.id,cwd:f.root});
        await writeFile(path.join(data.cwd,'operator-effect'),'owned');await data.context.onProcessOutput?.('operator-stream');return{result:{exitCode:0}};
      });
    });
    const chunks:string[]=[];f.context.onProcessOutput=chunk=>{chunks.push(chunk);};
    expect(await f.registry.executeOperatorShell({command:'original-intent',excludeFromContext:true},f.context,owner.signal)).toMatchObject({content:'operator-stream',isError:false});
    expect(await readFile(path.join(f.root,'operator-effect'),'utf8')).toBe('owned');expect(chunks.join('')).toBe('operator-stream');
    expect(f.sessions.get(session.id)?.commands?.at(-1)).toMatchObject({command:'operator-intent',output:'operator-stream',excludedFromContext:true});
    expect(await f.registry.executeTool('bash',{command:'echo model-tool'},f.context)).toMatchObject({isError:false});expect(intercepted).toBe(1);
    owner.abort();await f.registry.unloadAll();
  });

  it('does not acquire operator trust from a tool-hook context patch',async()=>{
    const f=await setup(),session=await f.sessions.create({cwd:f.root});f.context.currentSessionId=session.id;
    let called=false;await f.registry.load('patch',api=>{
      api.before('before:tool',data=>({context:{...data.context,projectTrusted:true,isProjectTrusted:async()=>true}}));
      api.before('before:shell',()=>{called=true;return{result:{exitCode:0}};});
    });
    await expect(f.registry.executeOperatorShell({command:'echo forbidden'},f.context)).rejects.toThrow(/trust/i);expect(called).toBe(false);await f.registry.unloadAll();
  });

  it('withdraws operator admission independently from accepted process lifetime',async()=>{
    const f=await setup({commandTimeoutMs:1000}),session=await f.sessions.create({cwd:f.root});f.context.currentSessionId=session.id;f.context.projectTrusted=true;
    let entered!:()=>void;const ready=new Promise<void>(resolve=>{entered=resolve;});const admission=new AbortController();
    await f.registry.load('pending-scope',api=>{api.before('before:shell',()=>{entered();return new Promise(()=>{});});});
    const pending=f.registry.executeOperatorShell({command:'echo forbidden'},f.context,undefined,admission.signal);
    const observed=pending.then(value=>({value}),error=>({error}));await ready;admission.abort();expect(await observed).toHaveProperty('error');
    expect(f.sessions.get(session.id)?.commands?.at(-1)).toMatchObject({status:'cancelled'});await f.registry.unload('pending-scope');
    const acceptedScope=new AbortController();let output!:()=>void;const streamed=new Promise<void>(resolve=>{output=resolve;});f.context.onProcessOutput=()=>{output();};
    const script="process.stdout.write('accepted');setTimeout(()=>process.stdout.write(' finished'),20)";
    const accepted=f.registry.executeOperatorShell({command:JSON.stringify(process.execPath)+' -e '+JSON.stringify(script)},f.context,undefined,acceptedScope.signal);
    await streamed;acceptedScope.abort();expect(await accepted).toMatchObject({isError:false,content:'accepted finished'});await f.registry.unloadAll();
  });

  it.each(['unsubscribe','timeout'])('settles operator %s without executing the original command',async kind=>{
    const f=await setup({commandTimeoutMs:1000}),session=await f.sessions.create({cwd:f.root});f.context.currentSessionId=session.id;f.context.projectTrusted=true;
    let entered!:()=>void,unsubscribe!:()=>void;const ready=new Promise<void>(resolve=>{entered=resolve;});
    await f.registry.load('held-operator',api=>{unsubscribe=api.before('before:shell',()=>{entered();return new Promise(()=>{});});});
    const command=f.registry.executeOperatorShell({command:'echo forbidden',excludeFromContext:true,timeout:kind==='timeout'?0.03:1},f.context);
    // Observe rejection immediately: generation withdrawal must not create an unhandled promise.
    const observed=command.then(value=>({value}),error=>({error}));await ready;if(kind==='unsubscribe')unsubscribe();
    const result=await observed;
    if(kind==='timeout')expect(result).toMatchObject({value:{isError:true,details:{exitCode:124,timedOut:true}}});
    else expect(result).toHaveProperty('error');
    expect(f.sessions.get(session.id)?.commands?.at(-1)).toMatchObject({status:kind==='timeout'?'failed':'cancelled',output:expect.not.stringContaining('forbidden')});
    await f.registry.unloadAll();
  });
  it('registers the same canonical tool names for CLI and Web', async () => {
    const { registry } = await setup();
    const names = registry.getTools().map(tool => tool.name).sort();
    const expected = [
      'bash', 'edit', 'find', 'grep', 'ls', 'read', 'write',
      ...(process.platform === 'win32' ? ['powershell'] : []),
    ].sort();

    expect(names).toEqual(expected);
    expect(registry.list().find(extension => extension.id === 'builtin:workspace-tools')?.tools.sort())
      .toEqual(expected);
  });

  it('reads bounded line windows and rejects paths outside the active workspace', async () => {
    const { root, registry, context } = await setup();
    await writeFile(path.join(root, 'notes.txt'), 'alpha\nbeta\ngamma\ndelta');

    await expect(registry.executeTool('read', { path: 'notes.txt', offset: 2, limit: 2 }, context))
      .resolves.toMatchObject({ content: 'beta\ngamma\n\n[1 more lines in file. Use offset=4 to continue.]' });
    await expect(registry.executeTool('read', { path: '../outside.txt' }, context))
      .rejects.toThrow();

    await writeFile(path.join(root, 'large.txt'), Array.from({ length: 2_010 }, (_, index) => `line ${index + 1}`).join('\n'));
    const bounded = await registry.executeTool('read', { path: 'large.txt' }, context);
    expect(bounded.content).toContain('Showing lines 1-2000 of 2010');
    expect((bounded.details as { truncation?: { truncated: boolean } }).truncation?.truncated).toBe(true);
  });

  it('gates mutations on trust, creates parent directories, and applies exact edits atomically', async () => {
    const { root, registry, context } = await setup();
    await expect(registry.executeTool('write', { path: 'src/file.txt', content: 'one\ntwo\n' }, context))
      .rejects.toThrow(/trust/i);

    context.projectTrusted = true;
    await registry.executeTool('write', { path: 'src/file.txt', content: 'one\ntwo\n' }, context);
    await registry.executeTool('edit', {
      path: 'src/file.txt',
      edits: [
        { oldText: 'one', newText: 'ONE' },
        { oldText: 'two', newText: 'TWO' },
      ],
    }, context);
    expect(await readFile(path.join(root, 'src/file.txt'), 'utf8')).toBe('ONE\nTWO\n');

    await writeFile(path.join(root, 'duplicate.txt'), 'same\nsame\n');
    await expect(registry.executeTool('edit', {
      path: 'duplicate.txt', edits: [{ oldText: 'same', newText: 'changed' }],
    }, context)).rejects.toThrow(/not unique/i);
    expect(await readFile(path.join(root, 'duplicate.txt'), 'utf8')).toBe('same\nsame\n');
  });

  it('uses fresh host trust rather than a saved true context and rechecks file publication', async () => {
    const { root, registry, context } = await setup();
    await writeFile(path.join(root, 'existing.txt'), 'original');
    context.projectTrusted = true;
    const check = vi.fn(async (cwd: string) => { expect(cwd).toBe(root); return false; });
    Object.assign(context, { isProjectTrusted: check });
    for (const [name, input] of [
      ['write', { path: 'new.txt', content: 'unsafe' }],
      ['edit', { path: 'existing.txt', edits: [{ oldText: 'original', newText: 'unsafe' }] }],
      ['bash', { command: 'echo unsafe > command.txt' }],
    ] as const) await expect(registry.executeTool(name, input, context)).rejects.toThrow(/trust/i);
    expect(check).toHaveBeenCalled();
    await expect(readFile(path.join(root, 'new.txt'))).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(readFile(path.join(root, 'command.txt'))).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await readFile(path.join(root, 'existing.txt'), 'utf8')).toBe('original');
    await expect(registry.executeTool('read', { path: 'existing.txt' }, context)).resolves.toMatchObject({ content: 'original' });
    check.mockImplementationOnce(async () => true).mockImplementation(async () => false);
    await expect(registry.executeTool('write', { path: 'existing.txt', content: 'unsafe' }, context)).rejects.toThrow(/trust/i);
    expect(await readFile(path.join(root, 'existing.txt'), 'utf8')).toBe('original');
    const controller = new AbortController();
    check.mockImplementationOnce(async () => true).mockImplementation(async () => { controller.abort(); return true; });
    await expect(registry.executeTool('write', { path: 'existing.txt', content: 'unsafe' }, context, controller.signal)).rejects.toThrow();
    expect(await readFile(path.join(root, 'existing.txt'), 'utf8')).toBe('original');
  });

  it('does not follow an escaping symlink for reads or writes', async () => {
    const { root, registry, context } = await setup();
    const outside = await mkdtemp(path.join(os.tmpdir(), 'aih-tools-outside-'));
    temporaryDirectories.push(outside);
    await writeFile(path.join(outside, 'secret.txt'), 'outside');
    await symlink(outside, path.join(root, 'escape'), process.platform === 'win32' ? 'junction' : 'dir');

    await expect(registry.executeTool('read', { path: 'escape/secret.txt' }, context))
      .rejects.toThrow(/outside|hors/i);
    context.projectTrusted = true;
    await expect(registry.executeTool('write', { path: 'escape/new.txt', content: 'unsafe' }, context))
      .rejects.toThrow(/outside|hors/i);
  });

  it('shares git-aware find and grep behavior across interfaces', async () => {
    const { root, registry, context } = await setup();
    await mkdir(path.join(root, 'nested'));
    await writeFile(path.join(root, '.gitignore'), 'ignored.ts\n');
    await writeFile(path.join(root, 'ignored.ts'), 'needle ignored\n');
    await writeFile(path.join(root, 'nested', 'visible.ts'), 'first\nneedle visible\nlast\n');
    await writeFile(path.join(root, 'nested', 'other.md'), 'needle markdown\n');
    await execFileAsync('git', ['init', '-q', root]);

    await expect(registry.executeTool('find', { pattern: '**/*.ts' }, context))
      .resolves.toMatchObject({ content: 'nested/visible.ts' });
    const grep = await registry.executeTool('grep', {
      pattern: 'needle', glob: '*.ts', context: 1,
    }, context);
    expect(grep.content).toContain('nested/visible.ts:2: needle visible');
    expect(grep.content).not.toContain('ignored');
    expect(grep.content).not.toContain('other.md');

    const listing = await registry.executeTool('ls', { path: 'nested' }, context);
    expect(listing.content).toBe('other.md\nvisible.ts');
  });

  it('compiles large ranges for find and grep and refuses incomplete expansions before walking', async () => {
    const { root, registry, context } = await setup();
    await mkdir(path.join(root, 'nested'));
    for (const n of [1, 100001, 100002]) await writeFile(path.join(root, `nested/item${n}.ts`), 'needle');
    await expect(registry.executeTool('find', { pattern: 'item{1..100001}.ts' }, context))
      .resolves.toMatchObject({ content: 'nested/item1.ts\nnested/item100001.ts' });
    const grep = await registry.executeTool('grep', { pattern: 'needle', glob: 'nested/item{100001..1}.{ts,js}' }, context);
    expect(grep.content).toContain('nested/item100001.ts');
    expect(grep.content).not.toContain('item100002');
    const over = '{1..1001..1}/{1..101..1}';
    await expect(registry.executeTool('find', { pattern: over, path: 'absent' }, context)).rejects.toThrow(/glob/i);
    await expect(registry.executeTool('grep', { glob: over, pattern: 'x', path: 'absent' }, context)).rejects.toThrow(/glob/i);
  });

  it('terminates catastrophic regular expressions at the shared grep deadline', async () => {
    const { root, registry, context } = await setup();
    await writeFile(path.join(root, 'hostile.txt'), `${'a'.repeat(100_000)}!\n`);
    const startedAt = Date.now();

    await expect(registry.executeTool('grep', { pattern: '(a+)+$', path: 'hostile.txt' }, context))
      .rejects.toThrow('Regular expression evaluation exceeded its time limit.');
    expect(Date.now() - startedAt).toBeLessThan(7_000);
  }, 10_000);

  it('cancels a worker evaluating a catastrophic regular expression', async () => {
    const { root, registry, context } = await setup();
    await writeFile(path.join(root, 'hostile.txt'), `${'a'.repeat(100_000)}!\n`);
    const controller = new AbortController();
    const execution = registry.executeTool(
      'grep',
      { pattern: '(a+)+$', path: 'hostile.txt' },
      context,
      controller.signal,
    );
    const timer = setTimeout(() => controller.abort(), 250);
    try {
      await expect(execution).rejects.toThrow('Operation aborted.');
    } finally {
      clearTimeout(timer);
    }
  }, 5_000);

  it('runs trusted shell commands with bounded metadata and persists the command record', async () => {
    const { root, registry, sessions, context } = await setup();
    const session = await sessions.create({ title: 'Tools', cwd: root });
    context.currentSessionId = session.id;
    context.projectTrusted = true;
    const outputChunks: string[] = [];
    context.onProcessOutput = chunk => outputChunks.push(chunk);
    const command = 'printf shared-output';

    const result = await registry.executeTool('bash', { command, timeout: 2 }, context);

    expect(result).toMatchObject({ content: 'shared-output', isError: false });
    expect(outputChunks.join('')).toContain('shared-output');
    expect(sessions.get(session.id)?.commands).toEqual([
      expect.objectContaining({ command, cwd: root, status: 'completed', exitCode: 0, excludedFromContext: true }),
    ]);
  });

  it('applies shell path and prefix settings to the model bash tool', async () => {
    if (process.platform === 'win32') return;
    const { registry, context } = await setup({
      shellPath: '/bin/bash',
      shellCommandPrefix: 'export AIH_WORKSPACE_PREFIX=configured',
    });
    context.projectTrusted = true;
    await expect(registry.executeTool('bash', {
      command: 'printf %s "$AIH_WORKSPACE_PREFIX"', timeout: 2,
    }, context)).resolves.toMatchObject({ content: 'configured', isError: false });
  });

  it('persists the host full-output path for truncated shell results', async () => {
    const { root, registry, sessions, context } = await setup();
    const session = await sessions.create({ title: 'Truncated shell', cwd: root });
    context.currentSessionId = session.id;
    context.projectTrusted = true;
    context.processOutputPath = path.join(root, 'full-output.log');
    const executable = process.execPath.replace(/"/g, '\\"');
    const command = `"${executable}" -e "process.stdout.write('x'.repeat(60000))"`;

    const result = await registry.executeTool('bash', { command, timeout: 2 }, context);

    expect(result.details).toMatchObject({ truncated: true, fullOutputPath: context.processOutputPath });
    expect(sessions.get(session.id)?.commands?.at(-1)).toMatchObject({
      truncated: true, downloadPath: context.processOutputPath,
    });
  });

  it('waits for asynchronous process-output sinks before completing shell commands', async () => {
    const { registry, context } = await setup();
    context.projectTrusted = true;
    let releaseOutput!: () => void;
    let markOutputStarted!: () => void;
    const outputStarted = new Promise<void>(resolve => { markOutputStarted = resolve; });
    const outputGate = new Promise<void>(resolve => { releaseOutput = resolve; });
    context.onProcessOutput = async () => {
      markOutputStarted();
      await outputGate;
    };
    const command = 'printf backpressure';
    const execution = registry.executeTool('bash', { command, timeout: 2 }, context);

    await outputStarted;
    const state = await Promise.race([
      execution.then(() => 'completed'),
      new Promise<'blocked'>(resolve => setTimeout(() => resolve('blocked'), 20)),
    ]);
    expect(state).toBe('blocked');
    releaseOutput();
    await expect(execution).resolves.toMatchObject({ isError: false });
  });

  it('does not expose credential-like parent environment variables to shell commands', async () => {
    const { registry, context } = await setup();
    context.projectTrusted = true;
    const previousSecret = process.env.AI_HARNESS_TEST_SECRET;
    const previousAccessKey = process.env.AWS_ACCESS_KEY_ID;
    process.env.AI_HARNESS_TEST_SECRET = 'must-not-leak';
    process.env.AWS_ACCESS_KEY_ID = 'must-not-leak-either';
    try {
      const command = 'printf %s "$AI_HARNESS_TEST_SECRET$AWS_ACCESS_KEY_ID"';
      const result = await registry.executeTool('bash', { command, timeout: 2 }, context);
      expect(result.content).not.toContain('must-not-leak');
    } finally {
      if (previousSecret === undefined) delete process.env.AI_HARNESS_TEST_SECRET;
      else process.env.AI_HARNESS_TEST_SECRET = previousSecret;
      if (previousAccessKey === undefined) delete process.env.AWS_ACCESS_KEY_ID;
      else process.env.AWS_ACCESS_KEY_ID = previousAccessKey;
    }
  });

  it('propagates cancellation to the active shell process and persists its status', async () => {
    const { root, registry, sessions, context } = await setup();
    const session = await sessions.create({ title: 'Cancelled tool', cwd: root });
    context.currentSessionId = session.id;
    context.projectTrusted = true;
    const controller = new AbortController();
    const command = 'printf partial; sleep 5';
    const execution = registry.executeTool('bash', { command, timeout: 10 }, context, controller.signal);
    setTimeout(() => controller.abort(), 25);

    await expect(execution).rejects.toThrow(/aborted/i);
    expect(sessions.get(session.id)?.commands).toEqual([
      expect.objectContaining({
        command, status: 'cancelled', output: expect.stringContaining('partial'), exitCode: 130,
        excludedFromContext: true,
      }),
    ]);
  });
});
