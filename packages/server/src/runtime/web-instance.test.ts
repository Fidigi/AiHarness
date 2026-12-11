import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { listWebInstances, publishWebInstance } from './web-instance.js';

function latch() {
  let release!: () => void;
  const promise = new Promise<void>(resolve => { release = resolve; });
  return { promise, release };
}

describe('local Web instance control', () => {
  let directory: string;
  const owned: Array<Awaited<ReturnType<typeof publishWebInstance>>> = [];
  beforeEach(async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'aih-web-instance-'));
    vi.stubEnv('TMPDIR', directory);
  });
  afterEach(async () => {
    try { await Promise.all(owned.splice(0).map(instance => instance.close())); }
    finally { vi.unstubAllEnvs(); await rm(directory, { recursive: true, force: true }); }
  });

  it('lists by Web port, reports a pending stop and then retires only that instance', async () => {
    const entered = latch(), finish = latch(), retired = latch();
    const stop = vi.fn(async () => { entered.release(); await finish.promise; });
    const exited = vi.fn(() => retired.release());
    const otherStop = vi.fn(async () => {});
    expect(await listWebInstances()).toEqual([]);
    owned.push(await publishWebInstance(41322, 'http://127.0.0.1:41322/', otherStop, vi.fn()));
    owned.push(await publishWebInstance(41321, 'http://127.0.0.1:41321/', stop, exited));
    const before = await listWebInstances();
    expect(before.map(instance => instance.status.port)).toEqual([41321, 41322]);
    const [target] = before;
    expect(await target.refresh()).toEqual({ pid: process.pid, port: 41321, url: 'http://127.0.0.1:41321/', stopping: false });

    const pending = target.stop();
    // Don't abandon an admitted stop if a mid-flight assertion fails.
    try {
      await Promise.race([entered.promise, pending.then(() => { throw new Error('Stop returned before its gate'); })]);
      expect((await target.refresh()).stopping).toBe(true);
      expect(exited).not.toHaveBeenCalled();
      expect(otherStop).not.toHaveBeenCalled();
    } finally { finish.release(); await pending; }
    await retired.promise;

    expect(stop).toHaveBeenCalledOnce();
    expect(exited).toHaveBeenCalledExactlyOnceWith(true);
    expect((await listWebInstances()).map(instance => instance.status.port)).toEqual([41322]);
    await expect(target.refresh()).rejects.toThrow('Le reçu de cette instance a changé.');
  });

  it('rejects a failed stop instead of acknowledging it, and retires the failed owner', async () => {
    const retired = latch();
    const exited = vi.fn(() => retired.release());
    const stop = vi.fn(async () => { throw new Error('synthetic shutdown failure'); });
    owned.push(await publishWebInstance(41323, 'http://127.0.0.1:41323/', stop, exited));
    const instances = await listWebInstances();
    expect(instances).toHaveLength(1);
    await expect(instances[0].stop()).rejects.toThrow('L’arrêt de cette instance n’a pas été confirmé.');
    await retired.promise;
    expect(stop).toHaveBeenCalledOnce();
    expect(exited).toHaveBeenCalledExactlyOnceWith(false);
    expect(await listWebInstances()).toEqual([]);
  });
});
