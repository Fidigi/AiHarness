import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { JsonlSessionStore, SessionManager } from './session-manager.js';
import { getSessionAccounting } from './session-accounting.js';
import { readSideChat, readSideChatOwnEntries, SIDE_CHAT_KEY } from './side-chat.js';

const usage = (totalTokens: number) => ({ totalTokens, inputTokens: totalTokens - 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 });
const host = () => ({ signal: new AbortController().signal, current: () => true, authorize: async () => true });

async function fixture() {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'aih-side-chat-'));
  const store = new JsonlSessionStore(dir);
  const manager = new SessionManager({ store });
  const source = await manager.create({ cwd: dir, toolPreset: 'read-only', messages: [
    { id: 'inherited-user', timestamp: new Date('2040-01-01'), role: 'user', content: 'Parent only' },
    { id: 'inherited-reply', timestamp: new Date('2040-01-02'), role: 'assistant', content: 'Inherited reply',
      parentMessageId: 'inherited-user', usage: usage(55) },
  ] });
  return { dir, store, manager, source };
}

describe('durable side chat', () => {
  it('freezes the committed parent context, survives restart and counts only side-owned usage', async () => {
    const { dir, store, manager, source } = await fixture();
    try {
      const ceiling = ['read'];
      const side = await manager.createSideChat(source.id, ceiling, { ...host(), authorize: async () => {
        await manager.addMessage(source.id, { role: 'user', content: 'Parent continued' });
        ceiling.push('bash');
        return true;
      } });
      expect(side).not.toBeNull();
      if (!side) throw new Error('Side session missing');
      const relation = readSideChat(side);
      expect(relation).toMatchObject({ sourceEntryId: 'inherited-reply', tools: ['read'] });
      expect(side.parentId).toBe(source.id);
      expect(side.messages.map(message => message.content)).toEqual(['Parent only', 'Inherited reply']);
      expect(side.messages.every(message => !message.usage)).toBe(true);
      expect(source.messages.map(message => message.content)).toContain('Parent continued');
      expect(source.messages.find(message => message.role === 'assistant')?.usage?.totalTokens).toBe(55);
      await manager.addMessage(side.id, { role: 'user', content: 'Side question' });
      await manager.addMessage(side.id, { role: 'assistant', content: 'Side reply', usage: usage(7) });
      const cold = new SessionManager({ store });
      const reloaded = await cold.loadFromStore(side.id);
      expect(reloaded).not.toBeNull();
      expect(readSideChat(reloaded!)).toEqual(relation);
      expect(cold.getEffectiveContext(side.id).map(row => row.type === 'message' ? row.content : '')).toEqual([
        'Parent only', 'Inherited reply', expect.stringContaining('This side chat starts here.'), 'Side question', 'Side reply',
      ]);
      if (!relation) throw new Error('Side metadata missing');
      const owned = readSideChatOwnEntries(await cold.getRawEntries(side.id), reloaded!.activeLeafId, relation.boundaryEntryId);
      expect(owned?.map(row => row.type === 'message' && row.content)).toEqual(['Side question', 'Side reply']);
      expect(getSessionAccounting(owned ?? []).history).toMatchObject({ requests: 1, usage: { totalTokens: 7 } });
      await expect(cold.update(side.id, { metadata: null })).rejects.toThrow(/immutable/);
      expect(await cold.createSideChat(side.id, ['read'], host())).toBeNull();
      expect(await cold.forkSession(side.id)).toBeNull();
      expect(await cold.cloneSession(side.id)).toBeNull();
      expect(await cold.branchBeforeEntry(side.id, 'inherited-user')).toBeNull();
    } finally { await rm(dir, { recursive: true, force: true }); }
  });

  it('does not create a side journal on withdrawn admission', async () => {
    const { dir, store, manager, source } = await fixture();
    try {
      const controller = new AbortController();
      const pending = manager.createSideChat(source.id, [], { ...host(), signal: controller.signal,
        authorize: async () => { controller.abort(); return true; } });
      await expect(pending).rejects.toThrow();
      expect(await store.listSessionIds()).toEqual([source.id]);
    } finally { await rm(dir, { recursive: true, force: true }); }
  });

  it('distinguishes regular sessions from malformed reserved side authority', () => {
    expect(readSideChat({ id: 'side' })).toBeUndefined();
    expect(readSideChat({ id: 'side', parentId: 'parent', metadata: { [SIDE_CHAT_KEY]: null } })).toBe(false);
    expect(readSideChat({ id: 'side', parentId: 'parent', metadata: { [SIDE_CHAT_KEY]: {
      version: 1, sourceEntryId: 'tip', boundaryEntryId: 'boundary', tools: ['unknown'],
    } } })).toBe(false);
  });
});
