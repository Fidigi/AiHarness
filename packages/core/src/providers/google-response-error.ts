const promptBlockReasons = new Set([
  'SAFETY', 'OTHER', 'BLOCKLIST', 'PROHIBITED_CONTENT', 'IMAGE_SAFETY', 'MODEL_ARMOR', 'JAILBREAK',
]);
const responseBlockReasons = new Set([
  'BLOCKLIST', 'PROHIBITED_CONTENT', 'SPII', 'SAFETY', 'IMAGE_SAFETY', 'IMAGE_PROHIBITED_CONTENT',
  'IMAGE_RECITATION', 'RECITATION', 'MODEL_ARMOR',
]);

/** A refusal, not incomplete transport. Keep provider prose and unknown values out of the outward error. */
export class GoogleBlockedResponseError extends Error {
  readonly reason?: string;

  constructor(readonly phase: 'prompt' | 'response', reason?: string) {
    const allowed = phase === 'prompt' ? promptBlockReasons : responseBlockReasons;
    const known = reason && allowed.has(reason) ? reason : undefined;
    super(`Google ${phase} blocked${known ? `: ${known}` : ''}.`);
    this.name = 'GoogleBlockedResponseError';
    this.reason = known;
  }
}

export function assertGoogleResponseNotBlocked(promptReason: unknown, finishReason: string | undefined): void {
  if (typeof promptReason === 'string' && promptReason) throw new GoogleBlockedResponseError('prompt', promptReason);
  if (finishReason && responseBlockReasons.has(finishReason)) throw new GoogleBlockedResponseError('response', finishReason);
}
