import { expect, it, vi } from 'vitest';
import { TerminalComponentSession, type TerminalComponent, type TerminalComponentContext } from '../index.js';

const size = { columns: 80, rows: 24 };
function host() { return { size: { ...size }, signal: new AbortController().signal, onInvalidate: vi.fn() }; }

it('exports an executable lifecycle with detached frames, input, resize, invalidation and one result', async () => {
  const h = host(), lines = ['initial']; let context!: TerminalComponentContext<string>;
  const dispose = vi.fn();
  const session = new TerminalComponentSession<string>(ctx => {
    context = ctx;
    return { render: current => [String(current.columns), ...lines], dispose,
      handleInput: data => { if (data === 'done') ctx.complete(lines.join()); else lines.push(data); } };
  }, h);
  await session.ready;
  expect(h.onInvalidate).toHaveBeenCalledTimes(1); expect(session.needsRender).toBe(true);
  const frame = session.render()!;
  expect(frame).toEqual({ size, lines: ['80', 'initial'] }); expect(session.needsRender).toBe(false);
  expect(Object.isFrozen(frame.lines) && Object.isFrozen(frame.size)).toBe(true);
  expect(session.input('界')).toBe(true); expect(context.requestRender()).toBe(true);
  expect(session.resize({ columns: 40, rows: 10 })).toBe(true);
  expect(session.render()?.lines).toEqual(['40', 'initial', '界']); expect(frame.lines).toEqual(['80', 'initial']);
  expect(session.input('done')).toBe(true);
  expect(await session.result).toEqual({ status: 'completed', value: 'initial,界' });
  expect(context.signal.aborted).toBe(true); expect(dispose).toHaveBeenCalledTimes(1);
  expect(context.complete('late')).toBe(false); expect(context.requestRender()).toBe(false);
  expect(session.input('late')).toBe(false); expect(session.render()).toBeUndefined(); expect(session.close()).toBe(false);
});

it('retires pending factories immediately on owner/operation abort and disposes their late component once', async () => {
  const owner = new AbortController(), operation = new AbortController();
  let resolve!: (component: TerminalComponent) => void; let context!: TerminalComponentContext<unknown>;
  const h = { ...host(), signal: AbortSignal.any([owner.signal, operation.signal]) };
  const session = new TerminalComponentSession(ctx => { context = ctx; return new Promise(done => { resolve = done; }); }, h);
  operation.abort(); await session.ready;
  expect(await session.result).toEqual({ status: 'cancelled' }); expect(context.signal.aborted).toBe(true);
  expect(context.requestRender()).toBe(false); expect(context.complete('late')).toBe(false);
  const dispose = vi.fn(), render = vi.fn(() => ['late']); resolve({ render, dispose });
  await Promise.resolve(); await Promise.resolve();
  expect(dispose).toHaveBeenCalledTimes(1); expect(render).not.toHaveBeenCalled(); expect(h.onInvalidate).not.toHaveBeenCalled();
  owner.abort(); expect(dispose).toHaveBeenCalledTimes(1);
  const factory = vi.fn(() => ({ render: () => [] }));
  const already = new TerminalComponentSession(factory, { ...host(), signal: owner.signal });
  await already.ready; expect(factory).not.toHaveBeenCalled(); expect(await already.result).toEqual({ status: 'cancelled' });
});

it('captures host policy references, aborts mounted work and makes cleanup/result callbacks powerless', async () => {
  const owner = new AbortController(), h = { ...host(), signal: owner.signal };
  let ctx!: TerminalComponentContext<number>;
  const dispose = vi.fn(() => { expect(ctx.complete(99)).toBe(false); throw new Error('PRIVATE cleanup'); });
  const session = new TerminalComponentSession<number>(context => { ctx = context; return { render: () => [], dispose }; }, h);
  await session.ready; h.signal = new AbortController().signal; h.onInvalidate = vi.fn();
  owner.abort();
  expect(await session.result).toEqual({ status: 'cancelled' }); expect(dispose).toHaveBeenCalledTimes(1);
  expect(session.resize({ columns: 0, rows: 0 })).toBe(false); expect(session.needsRender).toBe(false);
});

it.each(['factory', 'render', 'input', 'notification', 'sparse', 'invalid-component'] as const)('fails closed with value-free diagnostics for %s', async stage => {
  const dispose = vi.fn(), h = host();
  if (stage === 'notification') h.onInvalidate.mockImplementation(() => { throw new Error('PRIVATE host'); });
  const session = new TerminalComponentSession(() => {
    if (stage === 'factory') throw new Error('PRIVATE factory');
    if (stage === 'invalid-component') return { render: null, dispose } as unknown as TerminalComponent;
    return { dispose, render: () => {
      if (stage === 'render') throw new Error('PRIVATE render');
      return stage === 'sparse' ? Array<string>(1) : [];
    }, handleInput: () => { throw new Error('PRIVATE input'); } };
  }, h);
  await session.ready;
  if (stage === 'input') expect(session.input('key')).toBe(true);
  else if (stage === 'render' || stage === 'sparse') expect(session.render()).toBeUndefined();
  expect(await session.result).toEqual({ status: 'failed', code: 'TERMINAL_COMPONENT_FAILED' });
  expect(dispose).toHaveBeenCalledTimes(stage === 'factory' ? 0 : 1);
  expect(session.render()).toBeUndefined(); expect(session.input('late')).toBe(false);
});

it('suppresses frames after in-render completion, cleans early factory completion and consumes finishing input', async () => {
  const dispose = vi.fn();
  const early = new TerminalComponentSession<number>(ctx => { ctx.complete(1); return { render: () => [], dispose }; }, host());
  await early.ready; await Promise.resolve(); expect(await early.result).toEqual({ status: 'completed', value: 1 });
  expect(dispose).toHaveBeenCalledTimes(1);
  const rendering = new TerminalComponentSession<number>(ctx => ({ render: () => { ctx.complete(2); return ['stale']; }, dispose }), host());
  await rendering.ready; expect(rendering.render()).toBeUndefined(); expect(await rendering.result).toEqual({ status: 'completed', value: 2 });
  expect(dispose).toHaveBeenCalledTimes(2);
});

it('absorbs factory rejections before and after cancellation without changing the settled result', async () => {
  const failed = new TerminalComponentSession(async () => { throw new Error('PRIVATE asynchronous factory'); }, host());
  await failed.ready;
  expect(await failed.result).toEqual({ status: 'failed', code: 'TERMINAL_COMPONENT_FAILED' });
  let reject!: (reason: Error) => void;
  const late = new TerminalComponentSession(() => new Promise<TerminalComponent>((_resolve, fail) => { reject = fail; }), host());
  late.close(); await late.ready;
  reject(new Error('PRIVATE late rejection')); await Promise.resolve(); await Promise.resolve();
  expect(await late.result).toEqual({ status: 'cancelled' });
});

it.each(['render', 'input', 'dispose'] as const)('observes invalid asynchronous %s rejection without unhandled publication', async stage => {
  const component = { render: stage === 'render' ? async () => { throw new Error('PRIVATE render'); } : () => [],
    handleInput: async () => { throw new Error('PRIVATE input'); }, dispose: stage === 'dispose' ? async () => { throw new Error('PRIVATE cleanup'); } : () => {} };
  const session = new TerminalComponentSession(() => component as unknown as TerminalComponent, host());
  await session.ready;
  if (stage === 'render') session.render(); else if (stage === 'input') session.input('key'); else session.close();
  expect(await session.result).toEqual(stage === 'dispose' ? { status: 'cancelled' } : { status: 'failed', code: 'TERMINAL_COMPONENT_FAILED' });
  await Promise.resolve(); await Promise.resolve();
});

it('does not recursively invoke components or lose a dirty mark when a host renders inline', async () => {
  let session!: TerminalComponentSession<unknown>, ctx!: TerminalComponentContext<unknown>;
  const h = host(); h.onInvalidate.mockImplementation(() => { session?.render(); });
  const render = vi.fn(() => { ctx.requestRender(); return ['frame']; });
  session = new TerminalComponentSession(context => { ctx = context; return { render }; }, h);
  await session.ready;
  expect(render).toHaveBeenCalledTimes(1); expect(session.needsRender).toBe(true);
  session.close();
  expect(() => new TerminalComponentSession(() => ({ render: () => [] }), { ...host(), size: { columns: NaN, rows: 24 } })).toThrow('Invalid terminal component dimensions');
});
