import assert from 'node:assert/strict';

// Expected Pi 1.8 projection for the common archived Copilot C seed. Only the
// first merged entry changes. Do not edit the pre-1.8 archived stream or body.
function details(entries) {
  assert.deepEqual(entries[0], { type: 'reasoning.text', text: 'private-left-right', signature: 'opaque-copilot-c-first-signature',
    id: 'detail_text', format: 'owned-c', index: 0 });
  return [
    { type: 'reasoning.text', text: 'private-left', signature: 'opaque-copilot-c-first-signature', id: null, format: 'owned-c', index: 0 },
    { type: 'reasoning.text', text: '-right', signature: 'ignored-copilot-c-later-signature', id: 'detail_text', format: 'ignored-format', index: 1 },
    ...entries.slice(1),
  ];
}

export function indexedCopilotArchiveBlocks(blocks) {
  return blocks.map(block => block.type === 'reasoning' && block.thinkingSignature?.startsWith('[')
    ? { ...block, thinkingSignature: JSON.stringify(details(JSON.parse(block.thinkingSignature))) } : block);
}

export function indexedCopilotArchiveHistory(messages) {
  return messages.map(message => message.role === 'assistant' && Array.isArray(message.reasoning_details)
    ? { ...message, reasoning_details: details(message.reasoning_details) } : message);
}
