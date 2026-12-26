import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { start, stop } from '../index.js';
import { createRuntimeServices, type RuntimeServices } from '../runtime/services.js';

it('projects four independent historical notices through authenticated pages, project settings and cold restart', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aih-cache-http-'));
  let services!: RuntimeServices;
  vi.stubEnv('AI_HARNESS_AUTH_TOKEN', 'notice-reader'); vi.stubEnv('AI_HARNESS_ADMIN_TOKEN', 'notice-admin');
  try {
    const launch = async () => (await start({ port: 0, host: '127.0.0.1', dataDir: path.join(root, 'data'), defaultCwd: root, allowedRoots: [root],
      enableMockProvider: true, runtimeServicesFactory: async (proxy, options) => { services = await createRuntimeServices(proxy, options); return services; } })).port;
    let base = `http://127.0.0.1:${await launch()}`;
    const request = (route: string, token = 'notice-reader', body?: unknown) => fetch(base + route, {
      method: body === undefined ? 'GET' : 'PATCH', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const manager = services.sessionManager;
    const session = await manager.create({ cwd: root });
    await manager.addMessage(session.id, { role: 'assistant', content: 'cached', provider: 'anthropic', model: 'claude-sonnet-4-6',
      usage: { inputTokens: 0, outputTokens: 1, cacheReadTokens: 100_000, totalTokens: 100_001 } });
    const first = session.messages[0].id;
    await manager.appendCustomEntry(session.id, 'provider.router_state', { private: 'NEVER_RETURN_ROUTER_STATE' });
    await manager.recordProviderUsage(session.id, { provider: 'anthropic', model: 'claude-sonnet-4-6',
      usage: { cacheReadTokens: 100_000, outputTokens: 1, costUsd: 0.03 } }, session.activeLeafId!);
    await manager.addMessage(session.id, { role: 'assistant', content: 'missed', api: 'anthropic-messages',
      provider: 'anthropic', model: 'claude-sonnet-4-6', metadata: { reasoningDrops: 2 },
      usage: { inputTokens: 100_000, outputTokens: 1, cacheReadTokens: 0, totalTokens: 100_001 } });
    const last = session.messages.at(-1)!.id, route = `/api/sessions/${session.id}`;
    await manager.applyCompaction(session.id, 'Synthetic retained summary', first, { usage: { totalTokens: 31, costUsd: 0.041 } });
    const leaf = manager.get(session.id)!.activeLeafId!;
    expect(leaf).not.toBe(last);
    const stateRoute = `/api/agent/sessions/${session.id}/state`, pageRoute = `${route}/messages?before=${last}&limit=1`;
    const get = async (target: string) => {
      const response = await request(target); expect(response.status).toBe(200); return response.json();
    };
    const patch = async (values: unknown, scope = 'global', scopeId?: string, status = 200, token = 'notice-admin') => {
      expect((await request('/api/configuration/scope', token, { scope, scopeId, values })).status).toBe(status);
    };
    const before = await manager.getRawEntries(session.id), billed = structuredClone(manager.get(session.id)!.usage);
    expect((await fetch(base + route)).status).toBe(401);
    const readBranch = vi.spyOn(manager, 'getActiveBranchEntries');
    expect(await get(route)).toMatchObject({ transcriptNotices: [], noticeKinds: [] });
    expect(await get(pageRoute)).toMatchObject({ transcriptNotices: [], noticeKinds: [] });
    expect((await get(stateRoute)).session).toMatchObject({ transcriptNotices: [], noticeKinds: [] });
    expect(readBranch).not.toHaveBeenCalled();
    await patch({ notices: { cacheMisses: true } }, 'global', undefined, 403, 'notice-reader');
    await patch({ notices: { cacheMisses: true } }, 'session', session.id, 400);
    for (const [key, kind] of Object.entries({ cacheMisses: 'cache_miss', cacheWarming: 'cache_warm',
      compactionCosts: 'summary_cost', reasoningDrops: 'reasoning_dropped' })) {
      await patch({ notices: { [key]: true } });
      expect((await get(route)).transcriptNotices).toEqual([expect.objectContaining({ kind })]);
      await patch({ notices: { [key]: null } });
    }
    await patch({ notices: { cacheMisses: true, cacheWarming: true, compactionCosts: true, reasoningDrops: true } });
    const older = await get(pageRoute), tail = await get(route + '?messageLimit=1');
    expect(older.transcriptNotices).toEqual([expect.objectContaining({ kind: 'cache_warm', afterEntryId: first, costUsd: 0.03 })]);
    expect(tail.transcriptNotices).toEqual([
      expect.objectContaining({ kind: 'reasoning_dropped', afterEntryId: last, count: 2 }),
      expect.objectContaining({ kind: 'cache_miss', afterEntryId: last, missedTokens: 100_000 }),
      expect.objectContaining({ kind: 'summary_cost', source: 'compaction', afterEntryId: last, tokens: 31, costUsd: 0.041 }),
    ]);
    const all = [...older.transcriptNotices, ...tail.transcriptNotices];
    const state = await get(stateRoute), stateTail = await get(stateRoute + '?messageLimit=1');
    expect(state.session.transcriptNotices).toEqual(all);
    expect(stateTail.session.transcriptNotices).toEqual(tail.transcriptNotices);
    expect(JSON.stringify([tail, older, state, stateTail])).not.toMatch(/NEVER_RETURN_ROUTER_STATE|provider\.cache_warm|"reasoningDrops"/u);
    const project = (await services.workspaceManager.describe(root, false)).id;
    await patch({ notices: { cacheWarming: false } }, 'project', project);
    expect((await get(route)).transcriptNotices).toEqual(tail.transcriptNotices);
    const other = await manager.create({ cwd: root, workspaceId: 'other-project' });
    expect((await get(`/api/sessions/${other.id}`)).noticeKinds).toContain('cache_warm');
    await patch({ notices: { cacheWarming: null } }, 'project', project);
    expect((await get(route)).transcriptNotices).toEqual(all);
    expect(await manager.getRawEntries(session.id)).toEqual(before);
    expect(manager.get(session.id)!.usage).toEqual(billed);

    const summarized = await manager.navigateTree(session.id, first, { summarize: true,
      summarizer: async () => ({ summary: 'Synthetic abandoned branch', usage: { totalTokens: 20, costUsd: 0.02 } }) });
    expect(summarized.status).toBe('navigated');
    expect((await get(route)).transcriptNotices).toEqual([expect.objectContaining({
      kind: 'summary_cost', source: 'branch_summary', afterEntryId: first, tokens: 20, costUsd: 0.02 })]);
    await manager.navigateTree(session.id, leaf);
    expect((await get(route)).transcriptNotices).toEqual(all);
    const cloned = await manager.cloneSession(session.id);
    const clone = await get(`/api/sessions/${cloned!.id}`);
    expect(clone.transcriptNotices.map((notice: { kind: string }) => notice.kind)).toEqual(all.map(notice => notice.kind));
    expect(clone.messages.map((message: { id: string }) => message.id)).not.toEqual([first, last]);
    await stop();
    base = `http://127.0.0.1:${await launch()}`;
    expect((await get(route)).transcriptNotices).toEqual(all);
  } finally { await stop(); vi.unstubAllEnvs(); await rm(root, { recursive: true, force: true }); }
});
