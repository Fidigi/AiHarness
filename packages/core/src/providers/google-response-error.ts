const promptBlockReasons = new Set([
  'SAFETY', 'OTHER', 'BLOCKLIST', 'PROHIBITED_CONTENT', 'IMAGE_SAFETY', 'MODEL_ARMOR', 'JAILBREAK',
]);
const responseBlockReasons = new Set([
  'BLOCKLIST', 'PROHIBITED_CONTENT', 'SPII', 'SAFETY', 'IMAGE_SAFETY', 'IMAGE_PROHIBITED_CONTENT',
  'IMAGE_RECITATION', 'RECITATION', 'MODEL_ARMOR',
]);
const terminalReasons = new Set(['MISSING_THOUGHT_SIGNATURE', 'ESCALATION', 'PUP_LIMITED_DISABLED']);
const categories = new Set([
  'HARM_CATEGORY_HARASSMENT', 'HARM_CATEGORY_HATE_SPEECH', 'HARM_CATEGORY_SEXUALLY_EXPLICIT',
  'HARM_CATEGORY_DANGEROUS_CONTENT', 'HARM_CATEGORY_CIVIC_INTEGRITY', 'HARM_CATEGORY_JAILBREAK',
  'HARM_CATEGORY_IMAGE_HATE', 'HARM_CATEGORY_IMAGE_DANGEROUS_CONTENT', 'HARM_CATEGORY_IMAGE_HARASSMENT',
  'HARM_CATEGORY_IMAGE_SEXUALLY_EXPLICIT',
]);
const probabilities = new Set(['NEGLIGIBLE', 'LOW', 'MEDIUM', 'HIGH']);

function promptRatings(value: unknown): string {
  if (!Array.isArray(value)) return '';
  const labels = new Map<string, string>();
  for (const rating of value.slice(0, 10)) {
    const category = rating?.category, probability = rating?.probability;
    if (!categories.has(category) || labels.has(category)) continue;
    labels.set(category, probabilities.has(probability) ? `${category} (${probability})` : category);
  }
  return labels.size ? ` Safety rating${labels.size === 1 ? '' : 's'}: ${[...labels.values()].join(', ')}` : '';
}

/** Only locally constructed labels, never provider prose or the original feedback object. */
const failures = new WeakSet<Error>();
export function isGoogleResponseError(error: unknown): error is Error {
  return error instanceof Error && failures.has(error);
}

export function redactGoogleResponseError(error: Error, redact: (text: string) => string): Error {
  if (redact(error.message) === error.message) return error;
  const masked = Object.freeze(new Error('Google request refused.'));
  failures.add(masked);
  return masked;
}

function fail(phase: 'prompt' | 'response', reason: string | undefined, message: string): never {
  const name = reason && terminalReasons.has(reason) ? 'GoogleStopError' : 'GoogleBlockedResponseError';
  const error = Object.freeze(Object.assign(new Error(message), { name, phase, reason }));
  failures.add(error);
  throw error;
}

export function assertGoogleResponseNotBlocked(promptReason: unknown, finishReason: string | undefined, ratings?: unknown): void {
  if (typeof promptReason === 'string' && promptReason) {
    const reason = promptBlockReasons.has(promptReason) ? promptReason : undefined;
    fail('prompt', reason, `Google prompt blocked${reason ? `: ${reason}` : ''}.${promptRatings(ratings)}`);
  }
  if (finishReason && responseBlockReasons.has(finishReason)) fail('response', finishReason, `Google response blocked: ${finishReason}.`);
  if (finishReason && terminalReasons.has(finishReason)) fail('response', finishReason, `Provider stopped with: ${finishReason}`);
}
