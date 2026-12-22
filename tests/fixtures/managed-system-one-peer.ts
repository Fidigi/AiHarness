import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

export const managedSystemOnePeers = [
  { dialect: 'opencode', chat: 'glm-5.3', decision: 'jev-1.13', cost: 0.00000021 },
  { dialect: 'opencode-go', chat: 'glm-5.3', decision: 'gpt-6-luna-decision', cost: 0.000000665 },
  { dialect: 'baseten', chat: 'deepseek-ai/DeepSeek-V4-Flash-0731', decision: 'decision-models/baseten-bison-latest', cost: 0.0000005 },
] as const;

export const managedSystemOneAuxiliaryPrompt = 'classify with the named auxiliary Zen';
export const vercelAuxiliaryPrompt = 'classify text with the named auxiliary Vercel';
export const imageRefusalPrompt = 'report the auxiliary image refusal';

/** Synthetic wire peer shared by the emitted host consumers. Never calls a vendor. */
export async function managedSystemOnePeer(auxiliaryZen = 'native-opencode') {
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jC1sAAAAASUVORK5CYII=';
  const calls: { path: string; key?: string; model: string; affinity?: string; client?: string }[] = [];
  let failure: unknown;
  const wire = createServer(async (request, response) => {
    try {
      let text = ''; for await (const chunk of request) { text += chunk; if (text.length > 200000) throw new Error('Oversized fixture body'); }
      const body = JSON.parse(text), url = request.url ?? '';
      if (url === '/openrouter/v1/chat/completions') {
        if (request.method !== 'POST' || body.model !== 'google/gemini-2.5-flash-image' || body.stream !== false) throw new Error('Unexpected image request');
        calls.push({ path: url, key: request.headers.authorization, model: body.model });
        response.setHeader('content-type', 'application/json');
        response.end(JSON.stringify({ choices: [{ finish_reason: 'error', native_finish_reason: 'VENDOR_CODE_9', message: {} }], usage: { prompt_tokens: 4, completion_tokens: 1 } }));
        return;
      }
      if (url === '/vercel-ai-gateway/typesafe/v1/systemone') {
        if (request.method !== 'POST' || body.model !== 'subquadratic/subq-snap-1.2' || body.state?.sample !== true
          || body.questions?.approved?.type !== 'noul' || request.headers['x-opencode-session'] || request.headers['x-api-key']) throw new Error('Unexpected Vercel classifier request');
        calls.push({ path: url, key: request.headers.authorization, model: body.model });
        response.setHeader('content-type', 'application/json');
        response.end(JSON.stringify({ id: 'gen-auxiliary-vercel', answers: { approved: { type: 'noul', noul: 0.75 } }, usage: { input_tokens: 10, output_tokens: 2 } }));
        return;
      }
      const owner = managedSystemOnePeers.find(row => url.startsWith(`/${row.dialect}/v1/`));
      if (!owner || request.method !== 'POST') throw new Error('Unexpected fixture request');
      const classifier = url.endsWith('/systemone'), affinity = request.headers['x-opencode-session'];
      calls.push({ path: url, key: request.headers.authorization, model: body.model,
        ...(classifier && typeof affinity === 'string' ? { affinity } : {}),
        ...(request.headers['x-opencode-client'] ? { client: String(request.headers['x-opencode-client']) } : {}) });
      if (classifier) {
        if (body.model !== owner.decision || body.state?.[0]?.image_url?.url !== `data:image/png;base64,${png}` || body.state?.[1]?.sample !== true
          || body.questions?.approved?.type !== 'noul' || (owner.dialect === 'baseten' && affinity !== undefined) || Array.isArray(affinity)
          || request.headers['x-session-affinity'] || request.headers['typesafe-danger-zone-images']
          || (typeof affinity === 'string' && text.includes(affinity))) throw new Error('Unexpected classifier request');
        response.setHeader('content-type', 'application/json');
        response.end(JSON.stringify({ id: `gen-managed-${owner.dialect}`, answers: { approved: { type: 'noul', noul: 0.75 } }, usage: {
          input_tokens: 10, output_tokens: 2, input_tokens_details: { cached_tokens: 4, cache_write_tokens: 1 },
        } }));
        return;
      }
      if (!url.endsWith('/chat/completions') || body.model !== owner.chat) throw new Error('Unexpected chat request');
      const done = body.messages.some((item: { role: string }) => item.role === 'tool');
      const auxiliary = body.messages.some((item: { role: string; content?: string }) => item.role === 'user' && item.content === managedSystemOneAuxiliaryPrompt);
      const model = auxiliary ? `${auxiliaryZen}::${managedSystemOnePeers[0].decision}` : owner.decision;
      const vercel = body.messages.some((item: { role: string; content?: string }) => item.role === 'user' && item.content === vercelAuxiliaryPrompt);
      const image = body.messages.some((item: { role: string; content?: string }) => item.role === 'user' && item.content === imageRefusalPrompt);
      const code = image ? `try { await models.generateImages({model:'native-openrouter::google/gemini-2.5-flash-image',prompt:'pixel'}); } catch (e) { text(e.message); }`
        : vercel ? `const result=await models.classifyQuestions({model:'native-vercel-ai-gateway::subquadratic/subq-snap-1.2',state:{sample:true},questions:{approved:{type:'boolean',prompt:'Approved?'}}});
        if (result.answers.approved.value) text('classified ' + result.responseId);` : `const id=${JSON.stringify(model)};
        const descriptor=(await models.getAvailableOfType('classifier')).find(model=>model.id===id);
        if (!descriptor || descriptor.api!=='typesafe-system-one' || !descriptor.imageInput) throw Error('Missing native descriptor');
        const result=await models.classifyQuestions({model:id,state:{sample:true},questions:{approved:{type:'boolean',prompt:'Approved?'}},images:[{mediaType:'image/png',data:${JSON.stringify(png)}}]});
        if (!result.responseId?.startsWith('gen-managed-')) throw Error('Missing generation ID');
        store('answer',result.answers.approved); text('classified');`;
      const delta = done ? { content: 'managed-system-one-ok' } : { tool_calls: [{ index: 0, id: 'guest-1', type: 'function',
        function: { name: 'codemode', arguments: JSON.stringify({ code }) } }] };
      const events = [{ model: body.model, choices: [{ index: 0, delta, finish_reason: done ? 'stop' : 'tool_calls' }],
        usage: { prompt_tokens: 4, completion_tokens: 1, total_tokens: 5 } }];
      response.writeHead(200, { 'content-type': 'text/event-stream' });
      response.end(events.map(event => `data: ${JSON.stringify(event)}\n\n`).join('') + 'data: [DONE]\n\n');
    } catch (error) { failure = error; response.writeHead(500).end(); }
  });
  await new Promise<void>(resolve => wire.listen(0, '127.0.0.1', resolve));
  return { calls, origin: `http://127.0.0.1:${(wire.address() as AddressInfo).port}`, get failure() { return failure; },
    async close() { wire.closeAllConnections(); await new Promise<void>(resolve => wire.close(() => resolve())); } };
}
