import { expect, it, vi } from 'vitest';
import { createLlamaHub, validLlamaQuantization, validLlamaRepository } from './llama-hub.js';

const signal = new AbortController().signal;

it('queries only fixed GGUF metadata with a bounded search and separate credential', async () => {
  const transport = vi.fn<typeof fetch>().mockResolvedValue(Response.json([
    { id: 'author/model-GGUF' }, { id: 'author/model-GGUF' }, { id: 'other/private-hf-key' }, { id: 'http://bad.invalid' },
  ]));
  const client = createLlamaHub('private-hf-key', transport);
  expect(await client.search('query & filter=anything', signal)).toEqual(['author/model-GGUF']);
  const [url, init] = transport.mock.calls[0]!;
  const target = new URL(String(url));
  expect(target.origin + target.pathname).toBe('https://huggingface.co/api/models');
  expect(Object.fromEntries(target.searchParams)).toEqual({ search: 'query & filter=anything', filter: 'gguf', sort: 'downloads', direction: '-1', limit: '20' });
  expect(init).toMatchObject({ redirect: 'error', headers: { authorization: 'Bearer private-hf-key' } });
  await expect(client.search('private-hf-key', signal)).rejects.toThrow('Invalid Hugging Face query');
  expect(transport).toHaveBeenCalledTimes(1);
});

it('binds the requested repository and projects allowed quantizations and shard sizes only', async () => {
  const transport = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ id: 'author/model', gated: 'manual', siblings: [
    { rfilename: 'file-Q4_K_M-00001-of-00002.gguf', size: 7 }, { rfilename: 'dir/file-Q4_K_M-00002-of-00002.gguf', size: 8 },
    { rfilename: 'base-IQ2_XXS.gguf' }, { rfilename: 'mmproj-F16.gguf', size: 2 }, { rfilename: 'file-F32.bin', size: 2 },
  ] }));
  const client = createLlamaHub(undefined, transport);
  expect(await client.details('author/model', signal)).toEqual({ gated: 'manual', quantizations: [
    { name: 'Q4_K_M', bytes: 15 }, { name: 'IQ2_XXS', bytes: undefined },
  ] });
  expect(transport).toHaveBeenCalledWith('https://huggingface.co/api/models/author/model?blobs=true', expect.anything());
});

it('rejects unowned paths, replaced repositories, oversized bodies and retired requests', async () => {
  const transport = vi.fn<typeof fetch>();
  const client = createLlamaHub(undefined, transport);
  for (const value of ['../repo', 'org/../repo', 'org/a%2fb', 'https://org/repo', 'a/b:c']) expect(validLlamaRepository(value)).toBe(false);
  for (const value of ['x-Q4_K_M', 'q4_k_m', 'Q4_K_M\n', 'url:Q4_K_M']) expect(validLlamaQuantization(value)).toBe(false);
  await expect(client.details('http://elsewhere.invalid/repo', signal)).rejects.toThrow('Invalid Hugging Face repository');
  await expect(client.search('closed', AbortSignal.abort())).rejects.toMatchObject({ name: 'AbortError' });
  expect(transport).not.toHaveBeenCalled();
  transport.mockResolvedValueOnce(Response.json({ id: 'other/repo', siblings: [] }));
  await expect(client.details('author/model', signal)).rejects.toThrow('Invalid Hugging Face repository details');
  transport.mockResolvedValueOnce(new Response('x'.repeat(512 * 1024 + 1)));
  await expect(client.search('large', signal)).rejects.toThrow('exceeds its limit');
});
