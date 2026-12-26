import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { OpenRouterProvider, VercelAiGatewayProvider } from '/app/packages/core/dist/index.js';
import { SpecializedModels } from '/app/packages/core/dist/providers/specialized-models.js';

import { runCodemode } from '/app/packages/core/dist/tools/codemode.js';

// A change of API name on a surviving typed ID is not a withdrawal of that model.
const data = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j1ioAAAAASUVORK5CYII=';
const withdrawn = process.argv.includes('--withdrawn');
const calls = [];
const totals = { moved: 0, removed: 0, visible: 0, absent: 0 };
for (const [provider, Adapter] of [['openrouter', OpenRouterProvider], ['vercel-ai-gateway', VercelAiGatewayProvider]]) {
  const rows = async pin => Object.values(JSON.parse(await readFile(`/catalogues/${pin}/${provider}.json`, 'utf8'))).flatMap(group => Object.values(group));
  const before = await rows('old'), after = await rows('new');
  const apiKey = `synthetic-${provider}`, origin = `https://${provider}.invalid`;
  const adapter = new Adapter({ type: provider, apiKey, baseUrl: `${origin}/proxy` });
  const models = new SpecializedModels(adapter);
  for (const type of ['classifier', 'image']) {
    const listed = models.getModelsOfType(type), available = models.getAvailableOfType(type);
    assert.deepEqual(listed, available);
    const scoped = listed.filter(x => !x.virtual);
    const released = after.filter(x => x.type === type);
    const retired = before.filter(x => x.type === type && !released.some(y => x.id === y.id));
    const moved = before.filter(x => x.type === type && released.some(y => x.id === y.id && x.api !== y.api));
    const visible = retired.filter(x => scoped.some(y => x.id === y.model));
    console.log(JSON.stringify({ provider, type, moved: moved.length, retired: retired.map(x => x.id), visible: visible.map(x => x.id), first: listed[0]?.id }));
    totals.moved += moved.length; totals.removed += retired.length; totals.visible += visible.length;
    for (const row of retired) {
      const model = scoped.find(x => x.model === row.id);
      globalThis.fetch = async (url, init) => {
        const body = JSON.parse(init.body);
        assert.equal(new URL(url).origin, origin); assert.equal(new Headers(init.headers).get('authorization'), `Bearer ${apiKey}`);
        assert.equal(body.model, row.id); calls.push({ provider, model: body.model, path: new URL(url).pathname });
        if (type === 'image') return Response.json({ choices: [{ message: { images: [{ image_url: { url: `data:image/png;base64,${data}` } }] } }] });
        return Response.json({ answers: { label: { type: 'choice', choice: 'safe', confidence: 0.75, probabilities: { safe: 0.75, review: 0.25 } } }, usage: { input_tokens: 10, output_tokens: 2 } });
      };
      const id = model?.id ?? row.id;
      const request = type === 'image' ? { model: id, prompt: 'A pixel' } : { model: id, input: 'Reviewed', labels: ['safe', 'review'] };
      const method = type === 'image' ? 'generateImages' : 'classify';
      const guest = await runCodemode({ context: { provider: adapter }, tools: () => [], execute: async () => { throw new Error('Unexpected tool'); },
        code: `const request = ${JSON.stringify(request)};
          const listed = await models.getAvailableOfType('${type}');
          if (listed.some(x => x.id === request.model) !== ${Boolean(model)}) throw new Error('Unexpected guest list');
          const result = await models.${method}(request); return ${type === 'image' ? 'result.images.length' : 'result.label'};` });
      assert.equal(guest.isError, !model, guest.content);
      if (model) assert(guest.content.endsWith(type === 'image' ? '1' : 'safe'), guest.content);
      else assert.match(guest.content, /not available/);
      const operation = models[method](request);
      if (!model) {
        await assert.rejects(operation, /not available/); totals.absent++;
        if (withdrawn && adapter.getSpecializedModels(type).some(x => !x.virtual && x.model === id)) {
          const direct = await adapter[method](request);
          if (type === 'image') assert.equal(direct.images[0].data, data);
          else assert.equal(direct.label, 'safe');
        }
        continue;
      }
      const finite = await operation, direct = await adapter[method](request);
      for (const result of [finite, direct]) {
        if (type === 'image') assert.equal(result.images[0].data, data);
        else assert.equal(result.label, 'safe');
      }
    }
  }
}
console.log(JSON.stringify({ totals, calls }));
assert.deepEqual(totals, { moved: 12, removed: 13, visible: withdrawn ? 0 : 7, absent: withdrawn ? 13 : 6 });
assert.equal(calls.length, withdrawn ? 7 : 21);
