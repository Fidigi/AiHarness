import assert from 'node:assert/strict';
import { AgentSession } from './node_modules/@earendil-works/pi-coding-agent/dist/core/agent-session.js';
import { AiProvider, createAgentSession } from '/app/packages/core/dist/index.js';

// Exercise Pi's actual prompt admission and queue decision, not its auth or provider.
for (const delivery of ['steer', 'followUp', undefined]) {
  const actions = [], verdicts = [], both = Promise.withResolvers();
  let arrivals = 0;
  const pi = {
    _promptPreflightCount: 0, isStreaming: false,
    _preparePrompt: AgentSession.prototype._preparePrompt,
    _queuePrompt: AgentSession.prototype._queuePrompt,
    async _runInputHandlers(text) { if (++arrivals === 2) both.resolve(); await both.promise; return { text }; },
    async _validateModelAndAuth() {},
    async _startRun({ prompt }, started) { this.isStreaming = true; actions.push(['start', prompt]); started(); },
    async _queueSteer(text) { actions.push(['steer', text]); },
    async _queueFollowUp(text) { actions.push(['followUp', text]); },
  };
  const results = await Promise.allSettled(['first', 'second'].map(text => AgentSession.prototype.prompt.call(pi, text, {
    expandPromptTemplates: false, streamingBehavior: delivery, preflightResult: result => verdicts.push(result),
  })));
  assert.deepEqual(actions, [['start', 'first'], ...(delivery ? [[delivery, 'second']] : [])]);
  assert.deepEqual(results.map(result => result.status), ['fulfilled', delivery ? 'fulfilled' : 'rejected']);
  assert.equal(pi._promptPreflightCount, 0);

  class Peer extends AiProvider {
    validateConfig() { return true; }
    async streamChat(_messages, _chunk, complete) { complete({ content: 'ok' }); }
  }
  const session = await createAgentSession({ cwd: '/tmp', provider: { kind: 'instance', name: 'mock', provider: new Peer({ type: 'mock' }) },
    isProjectTrusted: () => true, runDefaults: { allowedTools: [], maxRetries: 0 } });
  try {
    let starts = 0;
    session.subscribe(event => { if (event.type === 'run.started') starts++; });
    const native = await Promise.allSettled([session.submit('first'), session.submit('second', { delivery })]);
    assert.deepEqual(native.map(result => result.status), results.map(result => result.status));
    assert.deepEqual(native.filter(result => result.status === 'fulfilled').map(result => result.value.disposition), verdicts);
    if (delivery) assert.equal(native[0].value.run.id, native[1].value.run.id);
    assert.equal((await session.wait()).phase, 'completed');
    assert.deepEqual(session.messages().filter(message => message.role === 'user').map(message => message.content), actions.map(action => action[1]));
    assert.equal(starts, 1);
    console.log(JSON.stringify({ delivery: delivery ?? 'unspecified', verdicts, actions, starts }));
  } finally { await session.dispose(); }
}
