import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createAgentSession, SessionManager, SettingsManager } from '@earendil-works/pi-coding-agent';
import { createAssistantMessageEventStream } from '@earendil-works/pi-ai';
import { getModel } from '@earendil-works/pi-ai/compat';

// A fresh synthetic session and replacement streaming function for every case.
process.env.OPENAI_API_KEY = 'disposable-pi-tree-peer';
globalThis.fetch = () => { throw new Error('Unowned network transport refused.'); };
const root = await mkdtemp(path.join(tmpdir(), 'pi-tree-recall-'));
const model = getModel('openai', 'gpt-5');
assert.ok(model);
const user = content => ({ role: 'user', content, timestamp: Date.now() });
const assistant = text => ({ role: 'assistant', content: [{ type: 'text', text }], provider: model.provider, model: model.id, api: model.api,
  usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
  stopReason: 'stop', timestamp: Date.now() });
const evidence = [];
try {
  for (const kind of ['root-reset', 'root-summary', 'user-ancestor', 'custom-leaf', 'assistant-leaf']) {
    const journal = SessionManager.inMemory(root);
    const { session } = await createAgentSession({ cwd: root, agentDir: path.join(root, 'agent'), model,
      sessionManager: journal, settingsManager: SettingsManager.inMemory(), noTools: 'all' });
    const summaries = [];
    try {
      session.agent.streamFunction = (_model, context) => {
        summaries.push(JSON.stringify(context.messages));
        const stream = createAssistantMessageEventStream();
        stream.push({ type: 'done', reason: 'stop', message: assistant('Fixed summary') });
        return stream;
      };
      // The public SDK records model selection during setup. Start the fixture on the actual root.
      journal.resetLeaf();
      const marker = 'Recalled selected message';
      const isRoot = kind.startsWith('root-');
      const parent = isRoot ? null : journal.appendMessage(user('Kept branch prefix'));
      const target = kind === 'custom-leaf' ? journal.appendCustomMessageEntry('note', marker, true)
        : kind === 'assistant-leaf' ? journal.appendMessage(assistant(marker)) : journal.appendMessage(user(marker));
      if (kind === 'user-ancestor') journal.appendMessage(assistant('Abandoned answer'));
      const result = await session.navigateTree(target, { summarize: kind !== 'root-reset' });
      assert.equal(result.cancelled, false);
      if (kind === 'assistant-leaf') {
        assert.equal(result.editorText, undefined);
        assert.equal(journal.getLeafId(), target);
        assert.equal(summaries.length, 0);
      } else {
        assert.equal(result.editorText, marker);
        if (kind === 'root-reset') {
          assert.equal(journal.getLeafId(), null);
          assert.equal(summaries.length, 0);
        } else {
          assert.equal(result.summaryEntry.parentId, parent);
          assert.equal(journal.getLeafId(), result.summaryEntry.id);
          assert.equal(summaries.length, 1);
          assert.ok(summaries[0].includes(marker));
          assert.ok(!summaries[0].includes('Kept branch prefix'));
          assert.equal(summaries[0].includes('Abandoned answer'), kind === 'user-ancestor');
        }
      }
      evidence.push({ kind, draft: result.editorText !== undefined, requests: summaries.length });
    } finally { session.dispose(); }
  }
  console.log(JSON.stringify({ cases: evidence }));
} finally { await rm(root, { recursive: true, force: true }); }
