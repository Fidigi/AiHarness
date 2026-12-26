import { redactCredentialText } from './credentials.js';

const code = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}(?![\s\S])/u;
export const openRouterFinishReplies = new WeakMap<object, string>();
// Only the selected adapter and its own per-call delegate may attest an image refusal.
export const openRouterImageDispatch = new WeakMap<object, { provider: object; model: string; refusal?: object; message?: string }>();
export function validChatFinish(value: unknown): value is string {
  return typeof value === 'string' && /^(?:stop|end|length|tool_calls|function_call)(?:\.[A-Za-z0-9][A-Za-z0-9._-]{0,63})?(?![\s\S])/u.test(value);
}
const OPENROUTER_MALFORMED_STOP = 'OpenRouter returned an empty response (native_finish_reason: MALFORMED_RESPONSE).';

const failures = new WeakSet<Error>();
export function isOpenRouterFinishError(error: unknown): error is Error & { readonly rawStopReason: string } {
  return error instanceof Error && failures.has(error);
}
function fail(message: string, rawStopReason: string): never {
  const error = Object.freeze(Object.assign(new Error(message), { rawStopReason }));
  failures.add(error);
  throw error;
}

/** Request-local only: screen against both configured and final transport headers. */
export class OpenRouterFinish {
  readonly #secrets = new Set<string>();
  #native?: string;
  rawStopReason?: string;

  readonly headers = (headers: RequestInit['headers']): void => {
    new Headers(headers).forEach((value, name) => {
      if (name === 'authorization') this.#secrets.add(value.replace(/^Bearer /iu, ''));
      else if (name !== 'accept' && name !== 'content-type') this.#secrets.add(value);
    });
  };

  observe(choice: Record<string, unknown>): void {
    const reason = choice.native_finish_reason;
    if (typeof reason === 'string' && reason) this.#native = code.test(reason) ? reason : undefined;
  }

  complete(finish: string, visible: boolean, failed: boolean): void {
    const malformed = !visible && finish === 'stop' && this.#native?.toLowerCase() === 'malformed_response';
    let native: string | undefined;
    if (this.#native && this.#native !== finish) {
      const combined = `${finish}.${this.#native}`;
      try { if (redactCredentialText(combined, this.#secrets) === combined) native = this.#native; }
      catch { /* Withhold optional metadata when screening fails. */ }
    }
    this.rawStopReason = native ? `${finish}.${native}` : finish;
    if (malformed) fail(OPENROUTER_MALFORMED_STOP, this.rawStopReason);
    if (failed && native) fail(`Provider finish_reason: ${finish} (native_finish_reason: ${native})`, this.rawStopReason);
  }
}
