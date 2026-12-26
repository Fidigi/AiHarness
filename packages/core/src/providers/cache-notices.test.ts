import { afterEach, describe, expect, it, vi } from 'vitest';
import { getCacheTranscriptNotices, getCacheWarmUsage, getTranscriptNotices } from './cache-notices.js';
import { SessionManager, type SessionEntry } from '../sessions/session-manager.js';
import { AnthropicProvider, OpenAiMixedProvider } from './index.js';
import { AgentRuntime } from '../agent/runtime.js';
import { ExtensionRegistry } from '../extensions/extension-registry.js';
import { serializeSession } from '../sessions/serialization.js';

afterEach(() => vi.unstubAllGlobals());

const reply = (id: string, cacheReadTokens: number, model = 'claude-sonnet-4-6', timestamp = 1): SessionEntry => ({
  id, type: 'message', role: 'assistant', content: 'answer', timestamp, provider: 'anthropic', model,
  usage: { inputTokens: 100_000 - cacheReadTokens, outputTokens: 1, cacheReadTokens, cacheWriteTokens: 0, totalTokens: 100_001 },
});
it.each(['anthropic', 'openai'] as const)('journals only the bounded successful %s drop count and suppresses repeated notices', async family => {
  const anthropic = family === 'anthropic';
  const model = anthropic ? 'claude-sonnet-4-6' : 'gpt-5.4';
  const config = { type: family, apiKey: 'fixture-key', baseUrl: 'https://notice.synthetic/v1', model, transport: 'sse' as const };
  const provider = anthropic ? new AnthropicProvider(config) : new OpenAiMixedProvider(config);
  const manager = new SessionManager();
  const session = await manager.create({ cwd: process.cwd(), model });
  const runtime = new AgentRuntime({ sessionManager: manager, extensionRegistry: new ExtensionRegistry(),
    isProjectTrusted: () => true, resolveProvider: () => provider });
  let count = 0;
  const sse = (events: unknown[]) => new Response(events.map(event => `data: ${JSON.stringify(event)}\n\n`).join(''),
    { headers: { 'Content-Type': 'text/event-stream' } });
  const transport = vi.fn(async (_url: unknown, init?: RequestInit) => {
    const drops = Array.from({ length: count }, () => anthropic
      ? { type: 'thinking_dropped', path: 'NEVER_JOURNAL_TRANSFORMATION', reason: 'prefix_mismatch' }
      : { type: 'reasoning', id: 'NEVER_JOURNAL_TRANSFORMATION', action: 'removed', reason: 'prefix_mismatch' });
    if (!anthropic) return sse([{ type: 'response.completed', response: { status: 'completed',
      output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Ready' }] }],
      input_transformations: [...drops, null, { type: 'reasoning', action: 'removed', reason: 'turn_boundary' },
        { type: 'reasoning', action: 'updated' }], usage: { input_tokens: 4, output_tokens: 1 } } }]);
    if (!JSON.parse(String(init?.body)).stream) return Response.json({ content: [{ type: 'text', text: 'Ready' }],
      stop_reason: 'end_turn', input_transformations: drops, usage: { input_tokens: 4, output_tokens: 1 } });
    return sse([
      { type: 'message_start', message: { input_transformations: [{ type: 'thinking_dropped' }], usage: { input_tokens: 4 } } },
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: 'Ready' } },
      { type: 'content_block_stop', index: 0 },
      { type: 'message_delta', delta: { stop_reason: 'end_turn' }, input_transformations: [...drops, null, { type: 'thinking_kept' }],
        usage: { output_tokens: 1 } }, { type: 'message_stop' },
    ]);
  });
  vi.stubGlobal('fetch', transport);
  if (anthropic) {
    count = 2;
    expect(await provider.chat([{ id: 'u', role: 'user', content: 'JSON probe', timestamp: new Date(0) }])).toMatchObject({ reasoningDrops: 2 });
  }
  for (const n of [1, 1, 2]) {
    count = n;
    const run = await runtime.start({ sessionId: session.id, cwd: process.cwd(), provider: family, model,
      input: 'Owned diagnostic', cacheWarming: 'off', toolPreset: 'chat-only' });
    expect((await runtime.wait(run.id))?.phase).toBe('completed');
  }
  const branch = await manager.getActiveBranchEntries(session.id);
  expect(JSON.stringify(branch)).not.toContain('NEVER_JOURNAL_TRANSFORMATION');
  expect(JSON.stringify(serializeSession(session))).not.toContain('reasoningDrops');
  expect(getTranscriptNotices(branch, {})).toEqual([]);
  expect(getTranscriptNotices(branch, { reasoningDrops: true }).map(notice => ({ ...notice, id: undefined, afterEntryId: undefined })))
    .toEqual([{ kind: 'reasoning_dropped', count: 1 }, { kind: 'reasoning_dropped', count: 2 }]);
  expect(transport).toHaveBeenCalledTimes(anthropic ? 4 : 3);
});

describe('derived non-context cache notices', () => {
  it('does not treat a first turn, unsupported provider, compaction or tiny miss as waste', () => {
    expect(getCacheTranscriptNotices([reply('first', 0), reply('second', 0)])).toEqual([]);
    expect(getCacheTranscriptNotices([reply('first', 100_000), reply('noise', 99_999)])).toEqual([]);
    expect(getCacheTranscriptNotices([reply('first', 100_000), { type: 'compaction', id: 'c', timestamp: 2,
      firstKeptEntryId: 'first', summary: 'new prefix' }, reply('second', 0)])).toEqual([]);
  });
  it('derives stable significant miss notices with model-switch and idle attribution', () => {
    const entries = [reply('first', 100_000), reply('second', 0, 'claude-3-7-sonnet-latest', 600_002)];
    const notices = getCacheTranscriptNotices(entries);
    expect(notices).toEqual([{ id: 'cache-miss:second', afterEntryId: 'second', kind: 'cache_miss',
      missedTokens: 100_000, costUsd: 0.27, modelChanged: true, idleMinutes: 10 }]);
    expect(getCacheTranscriptNotices(entries)).toEqual(notices);
    expect(getCacheTranscriptNotices([...entries, ...entries])).toEqual(notices);
  });
  it('uses authenticated long-retention cost instead of repricing one-hour writes as five-minute writes', () => {
    const missed = reply('long-write', 0);
    if (missed.type !== 'message') throw new Error('fixture');
    missed.usage = { inputTokens: 0, cacheWriteTokens: 100_000, outputTokens: 1, costUsd: 0.600015 };
    expect(getCacheTranscriptNotices([reply('cached', 100_000), missed])).toEqual([
      expect.objectContaining({ kind: 'cache_miss', missedTokens: 100_000, costUsd: 0.57 }),
    ]);
  });
  it('accepts only bounded plain-data usage and never executes accessors', () => {
    let reads = 0;
    const entry: SessionEntry = { id: 'warm', type: 'custom', timestamp: 1, customType: 'provider.cache_warm',
      data: { provider: 'anthropic', model: 'model', get usage() { reads++; return {}; } } };
    expect(getCacheWarmUsage(entry)).toBeUndefined(); expect(reads).toBe(0);
    expect(getCacheWarmUsage({ ...entry, data: { provider: 'anthropic', model: 'model', usage: { costUsd: Infinity } } })).toBeUndefined();
  });
});
