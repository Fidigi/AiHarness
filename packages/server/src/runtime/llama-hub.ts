const hub = 'https://huggingface.co';
const quantPattern = /(?:^|[-_.])((?:UD-)?(?:IQ\d(?:_[A-Z0-9]+)+|Q\d(?:_[A-Z0-9]+)+|BF16|F16|F32|MXFP\d(?:_[A-Z0-9]+)*))$/iu;

export function validLlamaRepository(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z0-9][a-z0-9_.-]{0,95}\/[a-z0-9][a-z0-9_.-]{0,95}$/iu.test(value) && !value.includes('..');
}

export function validLlamaQuantization(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 40 && value === value.toUpperCase() && value.match(quantPattern)?.[1] === value;
}

/** Bounded metadata only; the existing router, not AiHarness, transfers model bytes. */
export function createLlamaHub(token: string | undefined, transport: typeof fetch = fetch) {
  const key = token && /^[\x21-\x7e]{1,1024}$/u.test(token) ? token : undefined;
  const safeId = (value: unknown): value is string => validLlamaRepository(value) && !(key && value.includes(key));
  return {
    async search(query: string, signal: AbortSignal) {
      if (key && query.includes(key)) throw new Error('Invalid Hugging Face query.');
      const params = new URLSearchParams({ search: query, filter: 'gguf', sort: 'downloads', direction: '-1', limit: '20' });
      const payload = await request(`/api/models?${params}`, signal);
      if (!Array.isArray(payload) || payload.length > 20) throw new Error('Invalid Hugging Face search response.');
      return [...new Set(payload.flatMap(value => safeId(value?.id) ? [value.id as string] : []))];
    },
    async details(repository: string, signal: AbortSignal) {
      if (!safeId(repository)) throw new Error('Invalid Hugging Face repository.');
      const path = repository.split('/').map(encodeURIComponent).join('/');
      const payload = await request(`/api/models/${path}?blobs=true`, signal) as { id?: unknown; gated?: unknown; siblings?: unknown[] } | null;
      if (payload?.id !== repository || !Array.isArray(payload.siblings) || payload.siblings.length > 2048) {
        throw new Error('Invalid Hugging Face repository details.');
      }
      const quantizations = new Map<string, number | undefined>();
      for (const row of payload.siblings) {
        const entry = row as { rfilename?: unknown; size?: unknown } | null;
        if (typeof entry?.rfilename !== 'string' || entry.rfilename.length > 1024) continue;
        const filename = entry.rfilename.split('/').at(-1)!;
        if (!filename.toLowerCase().endsWith('.gguf') || filename.toLowerCase().startsWith('mmproj')) continue;
        const quant = filename.slice(0, -5).replace(/-\d{5}-of-\d{5}$/u, '').match(quantPattern)?.[1]?.toUpperCase();
        if (!validLlamaQuantization(quant)) continue;
        const previous = quantizations.has(quant) ? quantizations.get(quant) : 0;
        const bytes = typeof entry.size === 'number' && entry.size >= 0 ? entry.size : NaN;
        const sum = (previous ?? NaN) + bytes;
        quantizations.set(quant, Number.isSafeInteger(bytes) && Number.isSafeInteger(sum) ? sum : undefined);
      }
      return { gated: payload.gated === 'auto' || payload.gated === 'manual' ? payload.gated : false,
        quantizations: [...quantizations].map(([name, bytes]) => ({ name, bytes })).sort((a, b) =>
          Number(b.name === 'Q4_K_M') - Number(a.name === 'Q4_K_M')
          || (a.bytes ?? Number.MAX_SAFE_INTEGER) - (b.bytes ?? Number.MAX_SAFE_INTEGER) || a.name.localeCompare(b.name)) };
    },
  };

  async function request(path: string, caller: AbortSignal): Promise<unknown> {
    const signal = AbortSignal.any([caller, AbortSignal.timeout(15_000)]);
    signal.throwIfAborted();
    const response = await transport(hub + path, { redirect: 'error', signal,
      headers: { accept: 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) } });
    if (!response.ok || !response.body || Number(response.headers.get('content-length')) > 512 * 1024) {
      void response.body?.cancel().catch(() => {});
      throw new Error('Hugging Face metadata unavailable.');
    }
    const reader = response.body.getReader(), decoder = new TextDecoder('utf-8', { fatal: true });
    let size = 0, text = '';
    try {
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        size += chunk.value.byteLength;
        if (size > 512 * 1024) throw new Error('Hugging Face metadata exceeds its limit.');
        text += decoder.decode(chunk.value, { stream: true });
      }
      return JSON.parse(text + decoder.decode());
    } finally { void reader.cancel().catch(() => {}); }
  }
}
