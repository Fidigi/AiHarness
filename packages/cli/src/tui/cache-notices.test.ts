import { SessionManager } from '@ai-harness/core';
import { expect, it, vi } from 'vitest';
import { cliTranscriptNotices, formatCliTranscriptNotices } from './cache-notices.js';

it('omits optional notices on unavailable ancestry without guessing from raw history', async () => {
  const manager = new SessionManager();
  const session = await manager.create({ cwd: process.cwd() });
  const ancestry = vi.spyOn(manager, 'getActiveBranchEntries').mockRejectedValue(new Error('Session ancestry is incomplete.'));
  const raw = vi.spyOn(manager, 'getRawEntries');
  expect(await cliTranscriptNotices(manager, session.id, undefined)).toEqual([]);
  expect(await cliTranscriptNotices(manager, session.id, { cacheWarming: false })).toEqual([]);
  expect(ancestry).not.toHaveBeenCalled();
  expect(await cliTranscriptNotices(manager, session.id, { cacheMisses: true })).toEqual([]);
  expect(ancestry).toHaveBeenCalledOnce();
  expect(raw).not.toHaveBeenCalled();
});

it('shows known branch usage including zero without the private summary', () => {
  const notices = formatCliTranscriptNotices([
    { type: 'message', id: 'm', timestamp: 1, role: 'user', content: 'hello' },
    { type: 'branch_summary', id: 's', timestamp: 2, branchName: 'private', summary: 'secret', usage: { costUsd: 0 } },
  ], { compactionCosts: true });
  expect(notices.map(row => [row.afterEntryId, row.content])).toEqual([['m', 'Branch summary · $0.00000']]);
});
