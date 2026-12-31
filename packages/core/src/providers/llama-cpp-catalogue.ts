import type { PublishedModelMetadata } from './model-metadata.js';

export const LLAMA_CPP_CATALOGUE_BYTES = 512 * 1024;
const MAX_MODELS = 500; // Same bound as the published model view.
const FALLBACK_CONTEXT = 128_000;

/** Only an explicitly configured loopback inference root may use the router catalogue. */
export function llamaCppRouterOrigin(inferenceUrl: string): string | undefined {
  const url = URL.parse(inferenceUrl);
  if (!url || !['http:', 'https:'].includes(url.protocol) || !['127.0.0.1', '[::1]'].includes(url.hostname)
    || url.pathname !== '/v1' || url.username || url.password || url.search || url.hash) return undefined;
  return url.origin;
}

const record = (value: unknown): Record<string, unknown> | undefined => value && typeof value === 'object' && !Array.isArray(value)
  ? value as Record<string, unknown> : undefined;
const positive = (value: unknown): number | undefined => typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined;
const states = ['loaded', 'sleeping', 'unloaded', 'loading', 'downloading'];

function configuredWindow(args: unknown): number | undefined {
  if (!Array.isArray(args)) return undefined;
  for (let i = 0; i + 1 < args.length; i++) {
    if (!['--ctx-size', '-c', '-ctx'].includes(args[i])) continue;
    const value = args[i + 1];
    const size = typeof value === 'string' && /^\d+$/.test(value) ? positive(Number(value)) : undefined;
    if (size !== undefined) return size;
  }
  return undefined;
}

/** A well-formed status-less catalogue is single-server mode, not a router grant. */
export function readLlamaCppRows(payload: unknown, key?: string) {
  const values = record(payload)?.data;
  const invalid = () => new Error('Invalid llama.cpp inference catalogue.');
  if (!Array.isArray(values) || values.length > MAX_MODELS) throw invalid();
  const ids = new Set<string>();
  const rows = values.map(value => {
    const row = record(value), id = row?.id;
    if (typeof id !== 'string' || !id || id.trim() !== id || Buffer.byteLength(id) > 256 || /[\p{Cc}\p{Cf}]/u.test(id)
      || (key && id.includes(key)) || ids.has(id)) throw invalid();
    ids.add(id);
    const status = record(row?.status), state = status?.value;
    if (row?.status !== undefined && (typeof state !== 'string' || !states.includes(state))) throw invalid();
    const meta = record(row?.meta), architecture = record(row?.architecture);
    const output = architecture?.output_modalities, input = architecture?.input_modalities;
    return { id, state, failed: status?.failed === true, imageInput: Array.isArray(input) && input.includes('image'),
      decisionOnly: Array.isArray(output) && output.includes('decisions') && !output.includes('text'),
      runtimeWindow: positive(meta?.n_ctx), configuredWindow: configuredWindow(status?.args),
      trainedWindow: positive(meta?.n_ctx_train) ?? positive(row?.context_length) };
  });
  if (rows.length && rows.every(row => row.state === undefined)) return undefined;
  if (rows.some(row => row.state === undefined)) throw invalid();
  return rows;
}

export function llamaCppAutoloadEnabled(value: unknown): boolean { return record(value)?.models_autoload === true; }

export function llamaCppChatProfiles(rows: NonNullable<ReturnType<typeof readLlamaCppRows>>, autoload: boolean,
  previous: readonly PublishedModelMetadata[]): PublishedModelMetadata[] {
  const windows = new Map(previous.map(row => [row.id, row.contextWindow]));
  return rows.filter(row => !row.decisionOnly && (row.state === 'loaded' || row.state === 'sleeping'
    || autoload && row.state === 'unloaded' && !row.failed)).map(row => {
    const contextWindow = row.runtimeWindow ?? row.configuredWindow ?? windows.get(row.id) ?? row.trainedWindow ?? FALLBACK_CONTEXT;
    return { id: row.id, name: row.id, api: 'openai-completions', contextWindow, maxOutputTokens: contextWindow,
      capabilities: { reasoning: false, imageInput: row.imageInput, toolCalls: true } };
  });
}
