import assert from 'node:assert/strict';

// Only newly streamed captures change. The archived replay cases still supply
// their original blocks verbatim, as does the non-streaming JSON facade.
export function indexedCapture(row, facade) {
  const { expectedBlocks } = row, { expectedBody } = row.cases[0];
  if (facade === 'chat') return { expectedBlocks, expectedBody };
  assert.equal(facade, 'stream');
  const [left, right] = row.seedResponseEvents.flatMap(event => event.choices[0].delta.reasoning_details ?? []);
  assert.deepEqual([left.index, right.index, left.text, right.text], [0, 1, 'private-left', '-right']);
  const blocks = structuredClone(expectedBlocks), body = structuredClone(expectedBody);
  const thought = blocks.find(block => block.type === 'reasoning');
  const details = JSON.parse(thought.thinkingSignature);
  assert.deepEqual(details[0], { ...left, text: left.text + right.text, id: right.id });
  const assistant = body.messages.find(message => message.role === 'assistant');
  assert.deepEqual(assistant.reasoning_details, details);
  assistant.reasoning_details = [left, right, ...details.slice(1)];
  thought.thinkingSignature = JSON.stringify(assistant.reasoning_details);
  return { expectedBlocks: blocks, expectedBody: body };
}

// Packed consumers compare the capture, then replay each original archived case.
export function* indexedFacades(rows) {
  for (const row of rows) for (const facade of ['chat', 'stream']) {
    yield [{ ...row, expectedBlocks: indexedCapture(row, facade).expectedBlocks }, facade];
  }
}
