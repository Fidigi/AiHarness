import { expect, it, vi } from 'vitest';
import { ProviderContextOverflowError, rejectProviderHttpResponse } from './context-overflow.js';

it.each(['context_length_exceeded', 'context_window_exceeded', 'prompt_too_long', 'max_context_length'])('recognizes structured %s without reflecting provider diagnostics', async code => {
  const result = rejectProviderHttpResponse(new Response(JSON.stringify({ error: { code, message: 'disposable-private-body' } }), { status: 400 }), 'Safe refusal');
  await expect(result).rejects.toBeInstanceOf(ProviderContextOverflowError);
  await expect(result).rejects.toThrow('The provider context window was exceeded.');
});
it('treats the actual HTTP 413 as a size refusal without waiting for or exposing its body', async () => {
  const pull = vi.fn((controller: ReadableStreamDefaultController<Uint8Array>) => {
    controller.enqueue(new TextEncoder().encode('<p>private gateway detail</p>')); controller.close();
  });
  const cancel = vi.fn();
  const body = new ReadableStream<Uint8Array>({ pull, cancel }, { highWaterMark: 0 });
  await expect(rejectProviderHttpResponse(new Response(body, { status: 413 }), 'Safe refusal')).rejects.toBeInstanceOf(ProviderContextOverflowError);
  expect(pull).not.toHaveBeenCalled(); expect(cancel).toHaveBeenCalledOnce();
});
it('accepts a structured request_too_large identifier but not a plugin suffix or quoted status', async () => {
  const refused = (error: object) => rejectProviderHttpResponse(Response.json({ error }, { status: 400 }), 'Safe refusal');
  await expect(refused({ type: 'request_too_large' })).rejects.toBeInstanceOf(ProviderContextOverflowError);
  for (const error of [{ type: 'plugin_request_too_large' }, { code: 'plugin_request_too_large', message: '413: request too large' }]) {
    await expect(refused(error)).rejects.toEqual(new Error('Safe refusal'));
  }
});
it('recognizes only the bounded Anthropic invalid-request prefix, not arbitrary overflow prose', async () => {
  await expect(rejectProviderHttpResponse(new Response(JSON.stringify({ error: { type: 'invalid_request_error', message: 'prompt is too long: private-body' } }), { status: 413 }), 'Safe refusal'))
    .rejects.toBeInstanceOf(ProviderContextOverflowError);
  await expect(rejectProviderHttpResponse(new Response('{"error":{"message":"context_length_exceeded private-body"}}', { status: 400 }), 'Safe refusal')).rejects.toThrow('Safe refusal');
});
it.each([401, 500, 'oversize'])('cancels %s bodies and never turns auth/transient/oversized content into context recovery', async status => {
  const cancel = vi.fn();
  const body = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new TextEncoder().encode('x'.repeat(65_537))); }, cancel });
  await expect(rejectProviderHttpResponse(new Response(body, { status: typeof status === 'number' ? status : 400 }), 'Safe refusal')).rejects.toThrow('Safe refusal');
  expect(cancel).toHaveBeenCalledOnce();
});
it.each([400, 401])('keeps safe refusal and releases the reader when body retirement rejects (%i)', async status => {
  const privateError = new Error('disposable-private-read-or-cancel-error');
  const cancel = vi.fn(() => { throw privateError; });
  const body = new ReadableStream<Uint8Array>({
    start(controller) { if (status === 400) controller.error(privateError); },
    cancel,
  });
  const cancellation = vi.spyOn(body, 'cancel');
  try {
    await expect(rejectProviderHttpResponse(new Response(body, { status }), 'Safe refusal')).rejects.toEqual(new Error('Safe refusal'));
    expect(body.locked).toBe(false);
    expect(cancellation).toHaveBeenCalledOnce();
    expect(cancel).toHaveBeenCalledTimes(status === 401 ? 1 : 0);
  } finally { cancellation.mockRestore(); }
});
