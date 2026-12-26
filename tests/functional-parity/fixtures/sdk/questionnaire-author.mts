import assert from 'node:assert/strict';
import {
  createAgentSession, ExtensionRegistry, MockProvider,
  type ChatResponse, type ExtensionFactory,
} from '@ai-harness/core';

const author: ExtensionFactory = api => {
  api.registerTool({
    name: 'sdk_review', description: 'Ask for a review note',
    parameters: { type: 'object', properties: {} },
    async execute(_input, context, signal) {
      assert(context.requestInteraction);
      const answer = await context.requestInteraction({
        kind: 'custom', title: 'Review questionnaire', signal,
        fields: [{ name: 'note', label: 'Review note', type: 'textarea', required: true }],
      });
      return { content: answer.cancelled ? 'Cancelled' : JSON.stringify(answer.value) };
    },
  });
};

const note = 'Exact answer — été';
const result = JSON.stringify({ note });
const registry = new ExtensionRegistry();
const provider = new MockProvider({ type: 'mock' });
let calls = 0;
provider.streamChat = async (messages, _chunk, complete, _error, options) => {
  calls++;
  assert(options?.tools?.some(tool => tool.name === 'sdk_review'));
  const response: ChatResponse = calls === 1
    ? { content: '', toolCalls: [{ id: 'sdk-review-call', name: 'sdk_review', input: {} }] }
    : { content: 'Review received.' };
  if (calls !== 1) {
    assert.equal(calls, 2);
    assert.deepEqual(messages.filter(row => row.role === 'tool').map(row => [row.toolCallId, row.content]), [['sdk-review-call', result]]);
  }
  complete?.(response);
};

await registry.load('sdk-review-author', author);
const cwd = process.argv[2]!;
const sdk = await createAgentSession({
  cwd, allowedRoots: [cwd], provider: { kind: 'instance', name: 'mock', provider },
  extensionRegistry: registry, isProjectTrusted: path => path === cwd,
});
let requestId: string | undefined;
let requests = 0;
const unsubscribe = sdk.subscribe(event => {
  if (event.type !== 'extension.ui' || (event.data as { action?: string }).action !== 'request') return;
  requests++;
  const request = sdk.state().run?.extensionRequest;
  assert.equal(request?.title, 'Review questionnaire');
  assert(request);
  requestId = request.id;
  sdk.respondToInteraction(requestId, { cancelled: false, value: { note } });
});
try {
  const settled = await sdk.promptAndWait('Ask for a review note', { toolPreset: 'full', maxRetries: 0 });
  assert.equal(settled.phase, 'completed');
  assert.deepEqual(settled.extensionRequests, []);
  assert.equal(requests, 1);
  assert.equal(calls, 2);
  assert.deepEqual(sdk.messages().filter(row => row.role === 'tool').map(row => [row.toolCallId, row.content]), [['sdk-review-call', result]]);
  assert(requestId);
  assert.throws(() => sdk.respondToInteraction(requestId!, { cancelled: true }), { code: 'EXTENSION_INTERACTION_NOT_FOUND' });
  console.log('INSTALLED_SDK_QUESTIONNAIRE_OK');
} finally {
  unsubscribe();
  await sdk.dispose();
  await registry.shutdown();
}
