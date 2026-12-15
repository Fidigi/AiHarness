import { expect, it, vi } from 'vitest';
import { TerminalComponentHost } from './terminal-component-host.js';
import type { ExtensionInteractionSnapshot } from './events.js';
import type { TerminalComponent, TerminalComponentContext } from '../extensions/terminal-component.js';

function fixture() {
  let cwd = '/synthetic/work';
  const others: ExtensionInteractionSnapshot[] = [];
  const publish = vi.fn();
  const authorize = vi.fn(async () => cwd);
  const host = new TerminalComponentHost({ authorize, others: () => others, publish, redact: value => value.replaceAll('PRIVATE', '[redacted]') });
  const frame = async () => { await vi.waitFor(() => expect(host.snapshots('session')[0]?.revision).toBeGreaterThan(0)); return host.snapshots('session')[0]!; };
  return { host, frame, others, publish, authorize, changeWorkspace: () => { cwd = '/synthetic/other'; } };
}

it('keeps snapshots passive/detached and admits only current head input with bounded native dimensions', async () => {
  const f = fixture(); let count = 0;
  const pending = f.host.bind('session')(control => ({ render: size => ['PRIVATE \x1b[31m' + count + ' width ' + size.columns + '\x1b]52;c;discard\x07'],
    handleInput: data => { if (data === '\r') control.complete(count); else count++; } }), { title: 'Native' });
  const first = await f.frame(); expect(first.output).toContain('[redacted]'); expect(first.output).not.toContain('discard');
  const detached = f.host.snapshots('session'); detached[0]!.output = 'mutated'; expect(f.host.snapshots('session')[0]!.output).toBe(first.output);
  await f.host.input('session', first.id, { revision: first.revision, data: 'j' });
  const next = f.host.snapshots('session')[0]!; expect(next.revision).toBeGreaterThan(first.revision);
  await expect(f.host.input('session', first.id, { revision: first.revision, data: 'j' })).rejects.toMatchObject({ status: 409 }); expect(count).toBe(1);
  await expect(f.host.input('other', first.id, { revision: next.revision, data: 'j' })).rejects.toMatchObject({ status: 404 });
  await expect(f.host.input('session', first.id, { revision: next.revision, columns: 100, data: 'x'.repeat(16385) })).rejects.toMatchObject({ status: 400 });
  expect(f.host.snapshots('session')[0]!.columns).toBe(80);
  await f.host.input('session', first.id, { revision: next.revision, columns: 100, rows: 30 });
  const resized = f.host.snapshots('session')[0]!; expect(resized.output).toContain('width 100');
  await f.host.input('session', first.id, { revision: resized.revision, data: '\r' });
  expect(await pending).toEqual({ status: 'completed', value: 1 }); expect(f.host.snapshots('session')).toEqual([]);
});

it('delivers bounded key batches in order and discards keys after completion without replay', async () => {
  const f = fixture(), seen: string[] = []; let count = 0;
  const pending = f.host.bind('session')(control => ({ render: () => [String(count)], handleInput: key => {
    seen.push(key); if (key === '\r') control.complete(count); else count++;
  } }), { title: 'Batch' });
  const frame = await f.frame();
  await expect(f.host.input('session', frame.id, { revision:frame.revision, keys:Array(17).fill('j') })).rejects.toMatchObject({status:400});
  expect(seen).toEqual([]);
  await f.host.input('session', frame.id, { revision:frame.revision, keys:['j','j','\r','j'] });
  expect(await pending).toEqual({status:'completed',value:2});expect(seen).toEqual(['j','j','\r']);
});

it('shares queue capacity with declarations and refuses an excess factory before execution', async () => {
  const f = fixture(), factory = vi.fn(() => ({ render: () => [] }));
  f.others.push(...Array.from({ length: 16 }, (_, index) => ({ id: String(index), kind: 'confirm' as const, title: 'Reserved', createdAt: new Date().toISOString() })));
  await expect(f.host.bind('session')(factory, { title: 'Excess' })).rejects.toMatchObject({ code: 'EXTENSION_INTERACTION_QUEUE_FULL' });
  expect(factory).not.toHaveBeenCalled(); f.others.length = 0;
  const requests = Array.from({ length: 16 }, () => f.host.bind('session')(() => ({ render: () => [] }), { title: 'Queue' }));
  await vi.waitFor(() => expect(f.host.snapshots('session')).toHaveLength(16));
  await expect(f.host.bind('session')(factory, { title: 'Excess' })).rejects.toMatchObject({ code: 'EXTENSION_INTERACTION_QUEUE_FULL' });
  expect(factory).not.toHaveBeenCalled(); f.host.cancel(); expect((await Promise.all(requests)).every(result => result.status === 'cancelled')).toBe(true);
});

it('retires old captures and late factories on clear/shutdown without waiting for privileged code', async () => {
  const f = fixture(), captured = f.host.bind('session');
  let resolve!: (value: TerminalComponent) => void;
  const pending = captured(() => new Promise<TerminalComponent>(done => { resolve = done; }), { title: 'Held' });
  await vi.waitFor(() => expect(resolve).toBeTypeOf('function')); f.host.cancel(); expect(await pending).toEqual({ status: 'cancelled' });
  const dispose = vi.fn(); resolve({ render: () => ['late'], dispose }); await Promise.resolve(); await Promise.resolve();
  expect(dispose).toHaveBeenCalledTimes(1); expect(f.host.snapshots('session')).toEqual([]);
  const factory = vi.fn(() => ({ render: () => [] }));
  expect(await captured(factory, { title: 'Old' })).toEqual({ status: 'cancelled' });
  f.host.shutdown(); expect(await f.host.bind('session')(factory, { title: 'Closed' })).toEqual({ status: 'cancelled' }); expect(factory).not.toHaveBeenCalled();
});

it('rechecks trust and workspace before input and withdraws rather than executing stale callbacks', async () => {
  const f = fixture(), input = vi.fn();
  const one = f.host.bind('session')(() => ({ render: () => [], handleInput: input }), { title: 'Workspace' });
  const frame = await f.frame(); f.changeWorkspace();
  await expect(f.host.input('session', frame.id, { revision: frame.revision, data: 'j' })).rejects.toMatchObject({ status: 409 });
  expect(await one).toEqual({ status: 'cancelled' }); expect(input).not.toHaveBeenCalled();
  const two = f.host.bind('session')(() => ({ render: () => [], handleInput: input }), { title: 'Trust' });
  const next = await f.frame(); f.authorize.mockRejectedValueOnce(Object.assign(new Error('Trust required'), { status: 403 }));
  await expect(f.host.input('session', next.id, { revision: next.revision, data: 'j' })).rejects.toMatchObject({ status: 403 });
  expect(await two).toEqual({ status: 'cancelled' }); expect(input).not.toHaveBeenCalled();
});

it('bounds output, cleans failure and never publishes factory callbacks or arbitrary errors', async () => {
  const f = fixture(); let ctx!: TerminalComponentContext<unknown>;
  const pending = f.host.bind('session')(control => { ctx = control; return { render: () => ['PRIVATE'.repeat(10000)] }; }, { title: 'Limit' });
  expect(await pending).toEqual({ status: 'failed', code: 'TERMINAL_COMPONENT_FAILED' }); expect(ctx.requestRender()).toBe(false);
  expect(f.host.snapshots('session')).toEqual([]); expect(JSON.stringify(f.publish.mock.calls)).not.toContain('PRIVATE');
});

it('does not execute a factory when authorization resolves after owner retirement', async () => {
  const f = fixture(); let release!: () => void;
  f.authorize.mockImplementationOnce(() => new Promise<string>(done => { release = () => done('/synthetic/work'); }));
  const factory = vi.fn(() => ({ render: () => [] })), pending = f.host.bind('session')(factory, { title: 'Held admission' });
  f.host.cancel(); release(); expect(await pending).toEqual({ status: 'cancelled' }); expect(factory).not.toHaveBeenCalled();
});
