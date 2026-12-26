import assert from 'node:assert/strict';
import { createLlamaProvider } from './provider.ts';
import { LocalProvider } from '/app/packages/core/dist/index.js';

const origin = 'http://127.0.0.1:49123';
const apiKey = 'synthetic-llama-reference';
const pi = createLlamaProvider();
const native = new LocalProvider({ type: 'local', baseUrl: origin, apiKey, llamaCppRouter: true });
let stored, autoload, active, trace;
const initial = [
  { id: 'loaded', status: { value: 'loaded', args: ['--ctx-size', '8192'] }, meta: { n_ctx: 12288 } },
  { id: 'sleeping', status: { value: 'sleeping', args: ['-ctx', '4096'] }, context_length: 32768 },
  { id: 'model-directory', source: 'models-dir', status: { value: 'unloaded' }, context_length: 65536, architecture: { input_modalities: ['text', 'image'] } },
  { id: 'hf-cache', source: 'huggingface', status: { value: 'unloaded' }, context_length: 32768 },
  { id: 'unknown', source: 'preset', status: { value: 'unloaded' } },
  { id: 'downloading', status: { value: 'downloading' } },
  { id: 'failed', status: { value: 'unloaded', failed: true } },
  { id: 'decision-only', status: { value: 'loaded' }, architecture: { output_modalities: ['decisions'] } },
];
globalThis.fetch = async (target, init) => {
  const url = new URL(target);
  assert.equal(url.origin, origin);
  assert.equal(new Headers(init.headers).get('authorization'), `Bearer ${apiKey}`);
  assert.equal(init.method ?? 'GET', 'GET');
  trace.push(url.pathname + url.search);
  if (url.pathname === '/models') return Response.json({ data: active });
  if (url.pathname === '/props' && !url.search) return autoload === undefined
    ? new Response('synthetic unavailable', { status: 503 }) : Response.json({ models_autoload: autoload });
  assert.equal(url.pathname, '/props');
  assert.equal(url.searchParams.get('autoload'), 'false');
  assert.equal(active.find(model => model.id === url.searchParams.get('model'))?.status.value, 'loaded');
  return Response.json({});
};

const results = [];
for (const [label, enabled, rows] of [
  ['props unavailable', undefined, initial], ['autoload enabled', true, initial],
  ['cached runtime context', true, [{ id: 'loaded', status: { value: 'sleeping' }, context_length: 262144 }, ...initial.slice(1)]],
  ['autoload disabled', false, initial],
]) {
  active = rows;
  autoload = enabled;
  trace = [];
  await pi.provider.refreshModels({ allowNetwork: true, signal: new AbortController().signal,
    credential: { type: 'api_key', key: apiKey, env: { LLAMA_BASE_URL: origin } }, stored,
    publish: async publication => { publication.update?.(); if (publication.persist) stored = publication.persist; return true; },
  });
  const piRequests = trace;
  trace = [];
  const ids = await native.getAvailableModels();
  assert.deepEqual(trace, ['/models', '/props']);
  assert.deepEqual(ids, pi.provider.getModels().map(row => row.id));
  assert.deepEqual(native.getPublishedModels().map(row => [row.id, row.contextWindow, row.maxOutputTokens, row.capabilities.imageInput]),
    pi.provider.getModels().map(row => [row.id, row.contextWindow, row.maxTokens, row.input.includes('image')]));
  results.push({ label, ids, piRequests, nativeRequests: trace });
}
console.log(JSON.stringify({ results, mismatches: 0 }, null, 2));
