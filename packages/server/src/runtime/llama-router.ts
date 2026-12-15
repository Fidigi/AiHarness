export type LlamaModelStatus = 'unloaded' | 'loading' | 'loaded' | 'downloading' | 'sleeping';
export interface LlamaModel { id: string; status: LlamaModelStatus; failed?: true }

const statuses: readonly LlamaModelStatus[] = ['unloaded', 'loading', 'loaded', 'downloading', 'sleeping'];
const maxBytes = 512 * 1024;
const maxModels = 512;

export function validLlamaModelId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value === value.trim()
    && Buffer.byteLength(value) <= 256 && !/[\p{Cc}\p{Cf}]/u.test(value);
}

/** Separate, startup-only operator authority. An inference endpoint is not a control grant. */
export function configuredLlamaRouter(value: string | undefined, key: string | undefined) {
  if (!value) return undefined;
  const url = URL.parse(value);
  if (!url || !['http:', 'https:'].includes(url.protocol) || !['127.0.0.1', '[::1]'].includes(url.hostname)
    || !['/', '/v1', '/v1/'].includes(url.pathname) || url.username || url.password || url.search || url.hash
    || key && (!/^[\x21-\x7e]{1,1024}$/u.test(key))) return undefined;
  const origin = url.origin;
  const safeText = (value: string) => !key || !value.includes(key);
  return {
    safeText,
    async list(signal: AbortSignal): Promise<LlamaModel[]> {
      const response = await request('/models', signal);
      if (!response.body || Number(response.headers.get('content-length')) > maxBytes) {
        void response.body?.cancel().catch(() => {});
        throw new Error('Invalid llama.cpp router catalog.');
      }
      const reader = response.body.getReader(), decoder = new TextDecoder('utf-8', { fatal: true });
      let size = 0, text = '';
      try {
        while (true) {
          const chunk = await reader.read();
          if (chunk.done) break;
          size += chunk.value.byteLength;
          if (size > maxBytes) throw new Error('Invalid llama.cpp router catalog.');
          text += decoder.decode(chunk.value, { stream: true });
        }
        text += decoder.decode();
      } finally { void reader.cancel().catch(() => {}); }
      const payload = JSON.parse(text) as { data?: unknown[] } | null;
      if (!Array.isArray(payload?.data) || payload.data.length > maxModels) throw new Error('Invalid llama.cpp router catalog.');
      const ids = new Set<string>();
      return payload.data.map(row => {
        const model = row as { id?: unknown; status?: { value?: unknown; failed?: unknown } } | null;
        const status = statuses.find(value => value === model?.status?.value);
        if (!validLlamaModelId(model?.id) || !status || ids.has(model.id)) throw new Error('Invalid llama.cpp router catalog.');
        if (!safeText(model.id)) throw new Error('Invalid llama.cpp router catalog.');
        ids.add(model.id);
        return { id: model.id, status, ...(model.status?.failed === true ? { failed: true } : {}) };
      });
    },
    async change(action: 'load' | 'unload' | 'download', model: string, signal: AbortSignal): Promise<void> {
      const response = await request(action === 'download' ? '/models' : action === 'load' ? '/models/load' : '/models/unload', signal, { model });
      void response.body?.cancel().catch(() => {});
    },
  };

  async function request(path: '/models' | '/models/load' | '/models/unload', caller: AbortSignal, body?: { model: string }) {
    const signal = AbortSignal.any([caller, AbortSignal.timeout(15_000)]);
    signal.throwIfAborted();
    const response = await fetch(origin + path, {
      redirect: 'error', signal, method: body ? 'POST' : 'GET',
      headers: { accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}),
        ...(key ? { authorization: `Bearer ${key}` } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (response.ok) return response;
    void response.body?.cancel().catch(() => {});
    throw new Error('llama.cpp router refused the request.');
  }
}
