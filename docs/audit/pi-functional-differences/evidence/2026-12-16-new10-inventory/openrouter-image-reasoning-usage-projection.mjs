import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseOpenRouterImageUsage } from '/reference/node_modules/@earendil-works/pi-ai/dist/api/openrouter-images-shared.js';
import { openRouterImagesUsage } from '/app/packages/core/dist/providers/openrouter-images.js';

const catalogue = JSON.parse(readFileSync('/catalogues/new/openrouter.json'));
const profiles = [
  ['openrouter-images', 'openrouter-image-endpoint', 'black-forest-labs/flux-3-image'],
  ['openrouter-chat-images', 'openrouter-images', 'google/gemini-2.5-flash-image'],
];
let cases = 0;
for (const [piApi, nativeApi, model] of profiles) for (const [value, expected, piReasoning] of [
  [2, 2, 2], [0, 0, 0], [undefined, undefined, 0], [-1, undefined, 0], [1.5, undefined, 1.5], [8, undefined, 8],
]) {
  const base = { prompt_tokens: 4, completion_tokens: 7 }, wire = value === undefined ? base : { ...base, completion_tokens_details: { reasoning_tokens: value } };
  const reference = parseOpenRouterImageUsage(wire, catalogue[piApi][`image:${model}`]);
  const native = openRouterImagesUsage(wire, model, nativeApi), ordinary = openRouterImagesUsage(base, model, nativeApi);
  assert.equal(reference.reasoning, piReasoning);
  assert.equal(native.reasoningTokens, expected);
  assert.equal(native.outputTokens, reference.output);
  assert.equal(native.totalTokens, reference.totalTokens);
  assert.equal(native.costUsd, ordinary.costUsd);
  assert.deepEqual(native, { ...ordinary, ...(expected === undefined ? {} : { reasoningTokens: expected }) });
  cases++;
}
assert.equal(cases, 12);
console.log(JSON.stringify({ cases, routes: profiles.length, networkRequests: 0 }));
