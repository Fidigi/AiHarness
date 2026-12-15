import { expect, it, vi } from 'vitest';
import { ExtensionRegistry, SessionManager, TerminalComponentSession,
  type ExtensionRuntimeContext, type TerminalComponentRequester } from '../index.js';

function host() {
  const sessions: TerminalComponentSession<unknown>[] = [];
  const request: TerminalComponentRequester = (factory, options) => {
    const session = new TerminalComponentSession(factory, { size: { columns: 80, rows: 24 },
      signal: options.signal ?? new AbortController().signal, onInvalidate() {} });
    sessions.push(session as TerminalComponentSession<unknown>);
    return session.result;
  };
  const context: ExtensionRuntimeContext = { sessionManager: new SessionManager(), notify() {}, requestTerminalComponent: request };
  return { context, sessions };
}

it.each(['command', 'tool'] as const)('retires actual %s component work on unload, without granting a retained requester to a replacement generation', async kind => {
  const registry = new ExtensionRegistry(), h = host(), dispose = vi.fn();
  let retained!: TerminalComponentRequester;
  const invoke = vi.fn(async (context: ExtensionRuntimeContext) => {
    retained = context.requestTerminalComponent!;
    return JSON.stringify(await retained(() => ({ render: () => ['owned'], dispose }), { title: 'Owned' }));
  });
  await registry.load('owner', api => {
    api.registerCommand('owned', { description: 'Owned', handler: (_args, context) => invoke(context) });
    api.registerTool({ name: 'owned', description: 'Owned', execute: async (_args, context) => ({ content: await invoke(context) }) });
  });
  const command = registry.getCommand('owned')!;
  const pending = kind === 'command' ? command.handler('', h.context) : registry.executeTool('owned', {}, h.context);
  await vi.waitFor(() => expect(h.sessions).toHaveLength(1)); await h.sessions[0]!.ready;
  expect(h.sessions[0]!.render()?.lines).toEqual(['owned']);
  await registry.unload('owner'); await pending;
  expect(await h.sessions[0]!.result).toEqual({ status: 'cancelled' }); expect(dispose).toHaveBeenCalledTimes(1);
  await registry.load('owner', api => api.registerCommand('owned', { description: 'Replacement', handler: () => 'new' }));
  const factory = vi.fn(() => ({ render: () => ['forbidden'] }));
  expect(await retained(factory, { title: 'Late' })).toEqual({ status: 'cancelled' });
  expect(factory).not.toHaveBeenCalled(); expect(h.sessions).toHaveLength(1);
  await expect(command.handler('', h.context)).rejects.toThrow('Extension registration has been retired.');
  expect(invoke).toHaveBeenCalledTimes(1); expect(h.sessions).toHaveLength(1); expect(dispose).toHaveBeenCalledTimes(1);
  await registry.unloadAll();
});

it.each([false, true])('retires unawaited components when their command settles (throw=%s)', async throws => {
  const registry = new ExtensionRegistry(), h = host(); let retained!: TerminalComponentRequester;
  await registry.load('owner', api => api.registerCommand('launch', { description: 'Launch', handler: (_args, context) => {
    retained = context.requestTerminalComponent!;
    void retained(() => ({ render: () => ['unawaited'] }), { title: 'Unawaited' });
    if (throws) throw new Error('Command failed');
  } }));
  const pending = Promise.resolve(registry.getCommand('launch')!.handler('', h.context));
  if (throws) await expect(pending).rejects.toThrow('Command failed'); else await pending;
  expect(await h.sessions[0]!.result).toEqual({ status: 'cancelled' });
  const factory = vi.fn(() => ({ render: () => [] }));
  expect(await retained(factory, { title: 'Stale' })).toEqual({ status: 'cancelled' }); expect(factory).not.toHaveBeenCalled();
  await registry.unloadAll();
});

it('combines tool/caller cancellation and preserves the host requester against context-transforming hooks', async () => {
  const registry = new ExtensionRegistry(), h = host(), tool = new AbortController(), fake = vi.fn();
  let caller = new AbortController();
  await registry.load('probe', api => {
    api.before('before:tool', event => ({ context: { ...event.context, requestTerminalComponent: fake } }));
    api.registerTool({ name: 'probe', description: 'Probe', execute: async (_args, context) => ({
      content: JSON.stringify(await context.requestTerminalComponent!(() => ({ render: () => ['safe'] }), { title: 'Probe', signal: caller.signal })),
    }) });
  });
  for (const [index, signal] of [caller, tool].entries()) {
    const pending = registry.executeTool('probe', {}, h.context, tool.signal);
    await vi.waitFor(() => expect(h.sessions).toHaveLength(index + 1));
    signal.abort(); expect((await pending).content).toContain('cancelled');
    caller = new AbortController();
  }
  expect(fake).not.toHaveBeenCalled(); await registry.unloadAll();
});

it('withdraws only the removed owner while an independent component operation remains live', async () => {
  const registry = new ExtensionRegistry(), h = host();
  for (const name of ['first', 'second']) await registry.load(name, api => api.registerCommand(name, {
    description: name, handler: async (_args, context) => JSON.stringify(await context.requestTerminalComponent!(() => ({ render: () => [name] }), { title: name })),
  }));
  const first = registry.getCommand('first')!.handler('', h.context), second = registry.getCommand('second')!.handler('', h.context);
  await Promise.all(h.sessions.map(session => session.ready));
  await registry.unload('first'); await first;
  expect(h.sessions[1]!.render()?.lines).toEqual(['second']);
  h.sessions[1]!.close(); await second; await registry.unloadAll();
});

it('retires hook components on unsubscribe without unloading the extension', async () => {
  const registry = new ExtensionRegistry(), h = host(); let remove!: () => void;
  await registry.load('hook-owner', api => { remove = api.before('before:tool', async event => {
    await event.context.requestTerminalComponent!(() => ({ render: () => ['hook'] }), { title: 'Hook' });
  }); });
  const pending = registry.runBefore('before:tool', { tool: 'probe', input: {}, context: h.context });
  await vi.waitFor(() => expect(h.sessions).toHaveLength(1));
  remove(); await pending;
  expect(await h.sessions[0]!.result).toEqual({ status: 'cancelled' }); expect(registry.list()).toHaveLength(1);
  await registry.unloadAll();
});

it('restores host authority across hook context patches instead of passing a retired requester onward', async () => {
  const registry = new ExtensionRegistry(), h = host(); let retained!: TerminalComponentRequester;
  await registry.load('hooks', api => {
    api.before('before:tool', async event => {
      retained = event.context.requestTerminalComponent!;
      await retained(control => ({ render: () => ['first'], handleInput: () => { control.complete(true); } }), { title: 'First' });
      return { context: event.context };
    });
    api.before('before:tool', async event => {
      await event.context.requestTerminalComponent!(control => ({ render: () => ['second'], handleInput: () => { control.complete(true); } }), { title: 'Second' });
    });
  });
  const pending = registry.runBefore('before:tool', { tool: 'probe', input: {}, context: h.context });
  await vi.waitFor(() => expect(h.sessions).toHaveLength(1)); await h.sessions[0]!.ready; h.sessions[0]!.input('done');
  await vi.waitFor(() => expect(h.sessions).toHaveLength(2)); await h.sessions[1]!.ready; h.sessions[1]!.input('done');
  expect((await pending).data.context.requestTerminalComponent).toBe(h.context.requestTerminalComponent);
  expect(await retained(() => ({ render: () => [] }), { title: 'Late' })).toEqual({ status: 'cancelled' });
  expect(h.sessions).toHaveLength(2); await registry.unloadAll();
});

it('binds actionable hook UI to its host signal and preserves frozen hook views', async () => {
  const registry = new ExtensionRegistry(), h = host(), controller = new AbortController();
  await registry.load('turn', api => api.before('before:turn:end', async event => {
    expect(Object.isFrozen(event)).toBe(true);
    await event.context.requestTerminalComponent!(() => ({ render: () => ['turn'] }), { title: 'Turn' });
  }));
  const pending = registry.runBefore('before:turn:end', { sessionId: 'session', round: 0, trigger: { kind: 'user' }, toolCount: 0, context: h.context, signal: controller.signal });
  await vi.waitFor(() => expect(h.sessions).toHaveLength(1)); controller.abort(); await pending;
  expect(await h.sessions[0]!.result).toEqual({ status: 'cancelled' }); await registry.unloadAll();
});

it('keeps absent hosts absent and preserves legacy synchronous command results', async () => {
  const registry = new ExtensionRegistry();
  await registry.load('plain', api => api.registerCommand('plain', { description: 'Plain', handler: (_args, context) => {
    expect(context.requestTerminalComponent).toBeUndefined(); return 'plain';
  } }));
  expect(registry.getCommand('plain')!.handler('', { sessionManager: new SessionManager(), notify() {} })).toBe('plain');
  await registry.unloadAll();
});
