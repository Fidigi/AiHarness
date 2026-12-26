// Copy the released coding-agent/dist/core/usage-totals.js files to /tmp/{old,reference}.mjs.
import assert from 'node:assert/strict';
import { MockProvider, runCodemode } from '/app/packages/core/dist/index.js';
import { combineUsage as old } from '/tmp/old.mjs';
import { combineUsage as reference } from '/tmp/reference.mjs';

const base = { input: 1, output: 3, totalTokens: 4, cacheRead: 0, cacheWrite: 0,
  cost: { input: 0, output: 1, cacheRead: 0, cacheWrite: 0, total: 1 } };
for (const parts of [[{},{}], [{imageOutput:0,reasoning:0},{}], [{imageOutput:2,reasoning:1},{imageOutput:1},{}]]) {
  const rows = parts.map(part => ({ ...base, ...part }));
  const before = rows.reduce(old), after = rows.reduce(reference);
  assert(!('imageOutput' in before));
  const provider = new MockProvider({ type:'mock', model:'virtual-chat' });
  const generate = provider.generateImages.bind(provider);
  let calls = 0;
  provider.generateImages = async (...args) => {
    const {imageOutput,reasoning} = parts[calls++];
    return { ...await generate(...args), usage: { inputTokens:1, outputTokens:3, totalTokens:4, costUsd:1,
      ...(imageOutput === undefined ? {} : {imageOutputTokens:imageOutput}),
      ...(reasoning === undefined ? {} : {reasoningTokens:reasoning}) } };
  };
  const result = await runCodemode({ context:{provider}, tools:()=>[], execute:async()=>{ throw Error('Unexpected tool'); },
    code:'await models.generateImages({model:"mock-image",prompt:"pixel"});'.repeat(parts.length) });
  assert.equal(result.isError,false); assert.equal(calls,parts.length);
  assert.deepEqual(result.details.usage,{ inputTokens:after.input,outputTokens:after.output,totalTokens:after.totalTokens,costUsd:after.cost.total,
    ...(after.imageOutput === undefined ? {} : { imageOutputTokens:after.imageOutput }),
    ...(after.reasoning === undefined ? {} : { reasoningTokens:after.reasoning }) });
  console.log(calls,result.details.usage);
}
