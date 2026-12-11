import { expect, it, vi } from 'vitest';
import { createExtensionHostContext, type ExtensionHostContextOptions } from '../index.js';

function fixture() {
  const lifetime = new AbortController(), scope = { sessionId: 'session', cwd: '/workspace' };
  const state = { systemPrompt: 'NATIVE_CONTEXT', tokens: 24, contextWindow: 128000 };
  const authorize = vi.fn<ExtensionHostContextOptions['authorize']>(() => true), read = vi.fn<ExtensionHostContextOptions['read']>(() => state);
  const options: ExtensionHostContextOptions = { scope, signal: lifetime.signal, authorize, read };
  return { lifetime, scope, state, authorize, read, options, context: createExtensionHostContext(options) };
}
it('reads only the supplied cached context and captures immutable native scope and callbacks', async () => {
  const f = fixture(); expect(f.read).not.toHaveBeenCalled(); f.scope.cwd = '/other'; f.options.read = () => undefined;
  const result = await f.context.read(); expect(result).toEqual({ status: 'accepted', state: f.state });
  f.state.systemPrompt = 'changed'; expect(result.status === 'accepted' && result.state.systemPrompt).toBe('NATIVE_CONTEXT');
  expect(Object.isFrozen(f.context.scope)).toBe(true); expect(result.status === 'accepted' && Object.isFrozen(result.state)).toBe(true);
  expect(f.read).toHaveBeenCalledWith({ sessionId: 'session', cwd: '/workspace' }, expect.any(AbortSignal)); expect(f.authorize).toHaveBeenCalledTimes(2);
});
it('returns only detached non-secret policy values without touching raw configuration getters', async () => {
  const f = fixture(), getter = vi.fn(() => 'SYNTHETIC_PRIVATE');
  const settings = { autoCompaction: false, toolPreset: 'read-only', httpProxy: 'SYNTHETIC_PROXY',
    providerApiKeyCommands: { mock: 'SYNTHETIC_COMMAND' }, externalEditor: 'SYNTHETIC_EDITOR' };
  Object.defineProperty(settings, 'cacheWarming', { get: getter, enumerable: true });
  f.read.mockReturnValue({ ...f.state, settings } as Parameters<typeof f.read.mockReturnValue>[0]);
  const result = await f.context.read();
  expect(result).toEqual({ status: 'accepted', state: { ...f.state, settings: { autoCompaction: false, toolPreset: 'read-only' } } });
  settings.autoCompaction = true;
  expect(result.status === 'accepted' && Object.isFrozen(result.state.settings)).toBe(true);
  expect(result.status === 'accepted' && result.state.settings?.autoCompaction).toBe(false);
  expect(getter).not.toHaveBeenCalled();
});
it('reports unresolved values without resolving a provider or fabricating a prompt/window', async () => {
  const f = fixture(); f.read.mockReturnValue({ tokens: null, contextWindow: null });
  expect(await f.context.read()).toEqual({ status: 'accepted', state: { tokens: null, contextWindow: null } });
});
it('withdraws a cached read when authorization changes across its await', async () => {
  const f = fixture(); let release!: (value: typeof f.state) => void;
  f.read.mockImplementation(() => new Promise(resolve => { release = resolve; }));
  const pending = f.context.read(); await vi.waitFor(() => expect(f.read).toHaveBeenCalledOnce());
  f.authorize.mockReturnValue(false); release(f.state); expect(await pending).toEqual({ status: 'refused' });
});
it('owns the snapshot before the final authorization await', async () => {
  const f = fixture(); let release!: (value: boolean) => void;
  f.authorize.mockReturnValueOnce(true).mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
  const pending = f.context.read(); await vi.waitFor(() => expect(f.authorize).toHaveBeenCalledTimes(2));
  f.state.tokens = 999; release(true);
  expect(await pending).toEqual({ status: 'accepted', state: { systemPrompt: 'NATIVE_CONTEXT', tokens: 24, contextWindow: 128000 } });
});
it('rejects invalid/executable/authority metadata without exposing private errors', async () => {
  const f = fixture(); let accessed = false;
  for (const state of [{ ...f.state, tokens: -1 }, { ...f.state, contextWindow: 0 }, { ...f.state, runtime: {} },
    { ...f.state, get systemPrompt() { accessed = true; return 'private'; } }]) {
    f.read.mockReturnValueOnce(state); expect(await f.context.read()).toEqual({ status: 'failed' });
  }
  f.read.mockImplementationOnce(() => { throw Error('PRIVATE_CONTEXT'); }); expect(await f.context.read()).toEqual({ status: 'failed' }); expect(accessed).toBe(false);
  f.authorize.mockReturnValue(false); expect(await f.context.read()).toEqual({ status: 'refused' });
});
it.each(['owner', 'caller'] as const)('retires ignored context reads and drains late rejections (%s)', async kind => {
  const f = fixture(), caller = new AbortController(); let reject!: (error: Error) => void;
  f.read.mockImplementation(() => new Promise((_resolve, no) => { reject = no; }));
  const pending = f.context.read({ signal: caller.signal }); await vi.waitFor(() => expect(f.read).toHaveBeenCalledOnce());
  (kind === 'owner' ? f.lifetime : caller).abort(); expect(await pending).toEqual({ status: 'cancelled' }); reject(Error('PRIVATE_LATE'));
  await new Promise(resolve => setTimeout(resolve, 0));
});
it('refuses a relative scope before cached callbacks execute', () => {
  const f = fixture(); expect(() => createExtensionHostContext({ ...f.options, scope: { sessionId: 'session', cwd: 'relative' } })).toThrow('Invalid host scope'); expect(f.read).not.toHaveBeenCalled();
});
