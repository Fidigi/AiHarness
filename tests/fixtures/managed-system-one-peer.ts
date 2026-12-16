import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

export const managedSystemOnePeers = [
  { dialect: 'opencode', chat: 'glm-5.3', decision: 'jev-1.13', cost: 0.00000021 },
  { dialect: 'opencode-go', chat: 'glm-5.3', decision: 'gpt-6-luna-decision', cost: 0.000000665 },
  { dialect: 'baseten', chat: 'deepseek-ai/DeepSeek-V4-Flash-0731', decision: 'decision-models/baseten-bison-latest', cost: 0.0000005 },
] as const;

/** Synthetic wire peer shared by the separate emitted CLI and HTTP consumers. Never calls a vendor. */
export async function managedSystemOnePeer() {
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jC1sAAAAASUVORK5CYII=';
  const calls: { path: string; key?: string; model: string }[] = [];
  let failure: unknown;
  const wire = createServer(async (request, response) => {
    try {
      let text = ''; for await (const chunk of request) { text += chunk; if (text.length > 200000) throw new Error('Oversized fixture body'); }
      const body = JSON.parse(text), url = request.url ?? '';
      const owner = managedSystemOnePeers.find(row => url.startsWith(`/${row.dialect}/v1/`));
      if (!owner || request.method !== 'POST') throw new Error('Unexpected fixture request');
      calls.push({ path: url, key: request.headers.authorization, model: body.model });
      if (url.endsWith('/systemone')) {
        if (body.model !== owner.decision || body.state?.[0]?.image_url?.url !== `data:image/png;base64,${png}` || body.state?.[1]?.sample !== true
          || body.questions?.approved?.type !== 'noul' || request.headers['x-opencode-session'] || request.headers['x-session-affinity']
          || request.headers['typesafe-danger-zone-images']) throw new Error('Unexpected classifier request');
        response.setHeader('content-type', 'application/json');
        response.end(JSON.stringify({ answers: { approved: { type: 'noul', noul: 0.75 } }, usage: {
          input_tokens: 10, output_tokens: 2, input_tokens_details: { cached_tokens: 4, cache_write_tokens: 1 },
        } }));
        return;
      }
      if (!url.endsWith('/chat/completions') || body.model !== owner.chat) throw new Error('Unexpected chat request');
      const done = body.messages.some((item: { role: string }) => item.role === 'tool');
      const code = `const id=${JSON.stringify(owner.decision)};
        const descriptor=(await models.getAvailableOfType('classifier')).find(model=>model.id===id);
        if (!descriptor || descriptor.api!=='typesafe-system-one' || !descriptor.imageInput) throw Error('Missing native descriptor');
        const result=await models.classifyQuestions({model:id,state:{sample:true},questions:{approved:{type:'boolean',prompt:'Approved?'}},images:[{mediaType:'image/png',data:${JSON.stringify(png)}}]});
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
