import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const cli = fileURLToPath(new URL('../../dist/index.js', import.meta.url));
const core = fileURLToPath(new URL('../../../core/dist/index.js', import.meta.url));
const indexed = JSON.parse(await readFile(new URL('../../../../tests/fixtures/openrouter-indexed-reasoning.json', import.meta.url), 'utf8'));

describe('emitted CLI explicit OpenRouter composition', () => {
  it.each((['print', 'json', 'rpc'] as const).flatMap(mode => (mode === 'rpc' ? [false, true] : [false]).flatMap(native => [
    { mode, model: 'anthropic/claude-sonnet-4.6', api: 'anthropic-messages', native },
    { mode, model: 'google/gemini-3-pro-image', api: 'openai-completions', native },
    ...(native ? [{ mode, model: '~z-ai/glm-latest', api: 'openai-completions', native }] : []),
  ])))('$mode/native=$native preserves $api and explicit credential composition for $model', async ({ mode, model, api, native }) => {
    const provider = native ? 'openrouter' : 'router-native';
    const root = await mkdtemp(path.join(os.tmpdir(), 'aih-router-cli-'));
    const cwd = path.join(root, 'work'), agent = path.join(root, 'agent'), sessions = path.join(root, 'sessions');
    const key = 'disposable-cli-router-key';
    const malformedFirst = mode === 'json' && api === 'openai-completions';
    const imageRun = native && mode === 'rpc' && api === 'openai-completions';
    const imageModel = 'black-forest-labs/flux-3-image';
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6L3sAAAAASUVORK5CYII=';
    const decision = 'baseten/bison-1';
    const code = `const classifiers = await models.getAvailableOfType('classifier');
      if (classifiers.some(row => row.id === 'liquid/d1') || (await models.getModelsOfType('image')).some(row => row.id === 'openai/gpt-image-1')) throw Error('Retired operation');
      if (classifiers.some(row => row.id === '~z-ai/glm-latest:classifier' && row.imageInput)) throw Error('Unexpected virtual image grant');
      const descriptor = classifiers.find(model => model.id === ${JSON.stringify(decision)});
      if (!descriptor?.imageInput) throw Error('Missing vision classifier');
      const label = await models.classify({model:descriptor.id,input:'Approved',labels:['safe','review'],images:[{mediaType:'image/png',data:${JSON.stringify(png)}}]}); if (label.responseId !== ['gen','private','cli','classifier'].join('-')) throw Error('Missing classifier ID'); store('label',label.label);
      const result = await models.generateImages({model:${JSON.stringify(imageModel)},prompt:'One pixel',resolution:'2K'}); await image(result.images[0]); store('generated',true);`;
    const calls: Array<{ url?: string; headers: import('node:http').IncomingHttpHeaders; body: Record<string, unknown> }> = [];
    let fixtureError: unknown;
    const wire = createServer(async (request, response) => {
      try {
        let text = ''; for await (const chunk of request) { text += chunk; expect(text.length).toBeLessThan(2_000_000); }
        const body = JSON.parse(text); calls.push({ url: request.url, headers: request.headers, body });
        if (imageRun && request.url === '/proxy/api/v1/systemone') {
          expect(body).toMatchObject({ model: decision, state: [{ type: 'image_url', image_url: { url: 'data:image/png;base64,' + png } }, { input: 'Approved' }] });
          expect(request.headers['typesafe-danger-zone-images']).toBeUndefined();
          response.writeHead(200, { 'content-type': 'application/json' });
          response.end(JSON.stringify({ id: 'gen-private-cli-classifier', answers: { label: { type: 'choice', choice: 'safe', confidence: 1,
            probabilities: { safe: 1, review: 0 } } }, usage: { input_tokens: 10, output_tokens: 2,
            input_tokens_details: { cached_tokens: 4, cache_write_tokens: 1 }, cost: 0.004, is_byok: true,
            cost_details: { upstream_inference_cost: 0.006 } } }));
          return;
        }
        if (imageRun && request.url === '/proxy/api/v1/images') {
          expect(body).toEqual({ model: imageModel, prompt: 'One pixel', response_format: 'b64_json', resolution: '2K' });
          expect(request.headers['x-session-id']).toBeUndefined();
          response.writeHead(200, { 'content-type': 'application/json' });
          response.end(JSON.stringify({ data: [{ b64_json: png, media_type: 'image/png' }], usage: {
            prompt_tokens: 4, completion_tokens: 7, completion_tokens_details: { reasoning_tokens: 3, image_tokens: 4 }, cost: 0.042,
          } }));
          return;
        }
        response.writeHead(200, { 'content-type': 'text/event-stream' });
        if (imageRun && calls.length === 1) {
          expect(body.tools).toContainEqual(expect.objectContaining({ function: expect.objectContaining({ name: 'codemode' }) }));
          const tool = { index: 0, id: 'native-image', type: 'function', function: { name: 'codemode', arguments: JSON.stringify({ code }) } };
          for (const reasoning_details of indexed.deltas) response.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { reasoning_details } }] })}\n\n`);
          response.end(`data: ${JSON.stringify({ model, choices: [{ index: 0, delta: { tool_calls: [tool] }, finish_reason: 'tool_calls', native_finish_reason: 'TOOL_STOP' }] })}\n\ndata: [DONE]\n\n`);
          return;
        }
        if (malformedFirst && calls.length === 1) {
          response.write(`data: ${JSON.stringify({ choices: [{ native_finish_reason: 'MALFORMED_RESPONSE', delta: {} }] })}\n\n`);
          response.end(`data: ${JSON.stringify({ choices: [{ finish_reason: 'stop', delta: {} }] })}\n\ndata: [DONE]\n\n`);
          return;
        }
        const events = api === 'anthropic-messages' ? [
          { type: 'message_start', message: { model, usage: { input_tokens: 5, output_tokens: 2, cache_read_input_tokens: 4, cache_creation_input_tokens: 1, cache_creation: { ephemeral_1h_input_tokens: 1 } } } },
          { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
          { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'native-router-cli-ok' } },
          { type: 'content_block_stop', index: 0 }, { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 2 } }, { type: 'message_stop' },
        ] : [{ model, choices: [{ index: 0, delta: { content: 'native-router-cli-ok' } }] },
          { choices: [{ index: 0, delta: {}, finish_reason: 'stop', native_finish_reason: 'VENDOR_CODE_9' }], usage: { prompt_tokens: 10, completion_tokens: 2, prompt_tokens_details: { cached_tokens: 4, cache_write_tokens: 1 } } }];
        response.end(events.map(event => `data: ${JSON.stringify(event)}\n\n`).join('') + (api === 'openai-completions' ? 'data: [DONE]\n\n' : ''));
      } catch (error) { fixtureError = error; response.statusCode = 500; response.end('Invalid OpenRouter CLI fixture'); }
    });
    await new Promise<void>(resolve => wire.listen(0, '127.0.0.1', resolve));
    try {
      await mkdir(cwd); await mkdir(path.join(agent, 'extensions'), { recursive: true });
      await writeFile(path.join(agent, 'settings.json'), JSON.stringify({ cacheWarming: 'off', ...(imageRun ? { codemode: {} } : {}) }));
      if (!native) await writeFile(path.join(agent, 'extensions/router.mjs'), `import { OpenRouterProvider } from ${JSON.stringify(core)};
        export default api => api.registerProvider('router-native', { defaultConfig: { model:'openai/gpt-4o',baseUrl:'http://127.0.0.1:${(wire.address() as { port: number }).port}/proxy/api' }, create(config) { return new OpenRouterProvider(config); } });`);
      const result = await new Promise<{ code: number | null; signal: NodeJS.Signals | null; stdout: string; stderr: string }>((resolve, reject) => {
        const child = spawn(process.execPath, [cli, '--approve', '--offline', '--session-dir', sessions, ...(native ? ['--no-extensions'] : ['--api-key', key]),
          ...(imageRun ? ['-e', 'builtin:codemode', '--no-context-files', '--tools', 'codemode'] : []), '--model', `${provider}/${model}`, '--thinking', 'off', ...(mode === 'print' ? ['--print'] : ['--mode', mode]), ...(mode === 'rpc' ? [] : ['hello'])], {
          cwd, env: { PATH: process.env.PATH, HOME: path.join(root, 'home'), TMPDIR: root, NO_COLOR: '1', AI_HARNESS_AGENT_DIR: agent,
            ...(native ? { OPENROUTER_API_KEY: key, OPENROUTER_BASE_URL: `http://127.0.0.1:${(wire.address() as { port: number }).port}/proxy/api` } : {}) }, stdio: ['pipe', 'pipe', 'pipe'],
        });
        let stdout = '', stderr = '';
        const timer = setTimeout(() => child.kill('SIGKILL'), 20_000);
        child.stdout.setEncoding('utf8').on('data', text => { stdout += text; }); child.stderr.setEncoding('utf8').on('data', text => { stderr += text; });
        child.once('error', error => { clearTimeout(timer); reject(error); });
        child.once('close', (code, signal) => { clearTimeout(timer); resolve({ code, signal, stdout, stderr }); });
        child.stdin.end(mode === 'rpc' ? [{ type: 'get_available_models', id: 'router-models' }, { type: 'get_state', id: 'router-state' },
          { type: 'prompt', id: 'router-prompt', message: 'hello' }].map(command => JSON.stringify(command)).join('\n') + '\n' : '');
      });
      expect(result, result.stderr).toMatchObject({ code: 0, signal: null });
      expect(result.stdout).toContain('native-router-cli-ok'); expect(result.stdout + result.stderr).not.toContain(key);
      if (mode !== 'print') {
        const records = result.stdout.trim().split('\n').map(line => JSON.parse(line));
        expect(records.find(record => record.type === 'message_end' && record.message?.role === 'assistant')?.message.api).toBe(api);
        if (api === 'openai-completions') expect(records.filter(record => record.type === 'message_end' && record.message?.role === 'assistant')
          .map(record => record.message.rawStopReason)).toEqual(imageRun ? ['tool_calls.TOOL_STOP', 'stop.VENDOR_CODE_9'] : ['stop.VENDOR_CODE_9']);
        if (malformedFirst) {
          expect(records.filter(record => record.type === 'auto_retry_start')).toHaveLength(1);
          expect(records.filter(record => record.type === 'auto_retry_end')).toEqual([expect.objectContaining({ success: true })]);
        }
        if (mode === 'rpc') {
          const profile = api === 'anthropic-messages'
            ? { id: model, api, name: 'Anthropic: Claude Sonnet 4.6', reasoning: true, input: ['text', 'image'], contextWindow: 1000000, maxTokens: 128000,
              cost: { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 } }
            : model === '~z-ai/glm-latest' ? { id: model, api, name: 'Z.ai: GLM Latest', reasoning: true, input: ['text', 'image'], contextWindow: 1048576,
              maxTokens: 943718, cost: { input: 0.7, output: 2.2, cacheRead: 0.13, cacheWrite: 0 } }
            : { id: model, api, name: 'Google: Nano Banana Pro (Gemini 3 Pro Image)', reasoning: true, input: ['text', 'image'], contextWindow: 65536, maxTokens: 32768,
              cost: { input: 2, output: 12, cacheRead: 0.2, cacheWrite: 0.375 } };
          expect(records.find(record => record.id === 'router-state')?.data.model).toMatchObject(profile);
          const models = records.find(record => record.id === 'router-models')?.data.models;
          expect(models.filter((entry: { provider: string }) => entry.provider === provider)).toHaveLength(405);
          expect(models).toContainEqual(expect.objectContaining({ provider, ...profile }));
        }
      }
      expect(fixtureError).toBeUndefined(); expect(calls).toHaveLength(imageRun ? 4 : malformedFirst ? 2 : 1);
      for (const call of calls) {
        const attributed = native && call.body.stream === true;
        expect(call.headers['http-referer']).toBe(attributed ? 'https://github.com/Fidigi/AiHarness' : undefined);
        expect(call.headers['x-openrouter-title']).toBe(attributed ? 'AiHarness' : undefined);
        expect(call.headers['x-openrouter-categories']).toBe(attributed ? 'cli-agent' : undefined);
      }
      if (malformedFirst) expect(calls[1]).toMatchObject({ url: calls[0]?.url, body: calls[0]?.body, headers: { authorization: `Bearer ${key}` } });
      expect(calls[0]).toMatchObject({ url: `/proxy/api/v1/${api === 'anthropic-messages' ? 'messages' : 'chat/completions'}`, body: { model, stream: true } });
      if (api === 'anthropic-messages') { expect(calls[0]?.headers['x-api-key']).toBe(key); expect(calls[0]?.headers.authorization).toBeUndefined(); }
      else { expect(calls[0]?.headers.authorization).toBe(`Bearer ${key}`); expect(calls[0]?.headers['x-api-key']).toBeUndefined(); }
      const entries = (await Promise.all((await readdir(sessions)).filter(name => name.endsWith('.jsonl')).map(name => readFile(path.join(sessions, name), 'utf8'))))
        .flatMap(text => text.trim().split('\n').map(line => JSON.parse(line)));
      expect(entries).toContainEqual(expect.objectContaining({ type: 'message', role: 'assistant', provider, model, api,
        usage: expect.objectContaining({ inputTokens: 5, cacheReadTokens: 4, cacheWriteTokens: 1, outputTokens: 2, totalTokens: 12 }) }));
      if (api === 'openai-completions') expect(entries.filter(entry => entry.role === 'assistant').map(entry => entry.metadata?.rawStopReason))
        .toEqual(imageRun ? ['tool_calls.TOOL_STOP', 'stop.VENDOR_CODE_9'] : ['stop.VENDOR_CODE_9']);
      if (imageRun) {
        expect(JSON.stringify(calls[3].body)).not.toContain('TOOL_STOP');
        expect(calls.map(call => call.url)).toEqual(['/proxy/api/v1/chat/completions', '/proxy/api/v1/systemone', '/proxy/api/v1/images', '/proxy/api/v1/chat/completions']);
        expect(calls.every(call => call.headers.authorization === `Bearer ${key}`)).toBe(true);
        const messages = calls[3].body.messages as Array<Record<string, unknown>>;
        if (model === '~z-ai/glm-latest') {
          expect(JSON.stringify(messages).split('data:image/png;base64,' + png)).toHaveLength(2);
          expect(entries.find(row => row.role === 'assistant' && row.content === 'native-router-cli-ok')?.usage.costUsd).toBeCloseTo(0.00000842, 12);
        }
        expect(messages.find(message => message.role === 'assistant')?.reasoning_details).toEqual(indexed.stream);
        const captured = entries.find(entry => entry.type === 'message' && entry.role === 'assistant' && entry.toolCalls?.length);
        expect(JSON.parse(captured.blocks.find((block: { type: string }) => block.type === 'reasoning').thinkingSignature)).toEqual(indexed.stream);
        expect(result.stdout + result.stderr).not.toMatch(/synthetic-indexed|Indexed internal text/);
        const tool = entries.find(entry => entry.type === 'message' && entry.role === 'tool');
        expect(tool?.metadata?.codemode).toMatchObject({ store: { generated: true, label: 'safe' }, costComplete: true,
          usage: { outputTokens: 9, reasoningTokens: 3, imageOutputTokens: 4, totalTokens: 23, costUsd: 0.01 + 0.042 },
          nestedCalls: [
            { kind: 'classifier', state: 'completed', usage: { totalTokens: 12, inputTokens: 5, cacheReadTokens: 4, cacheWriteTokens: 1, costUsd: 0.01 } },
            { kind: 'image', state: 'completed', usage: { outputTokens: 7, reasoningTokens: 3, imageOutputTokens: 4, totalTokens: 11, costUsd: 0.042 } },
          ] });
        expect(result.stdout + JSON.stringify(entries)).not.toContain('gen-private-cli-classifier');
      }
      expect(JSON.stringify(entries)).not.toContain(key);
    } finally { wire.closeAllConnections(); await new Promise<void>(resolve => wire.close(() => resolve())); await rm(root, { recursive: true, force: true }); }
  }, 30_000);
});
