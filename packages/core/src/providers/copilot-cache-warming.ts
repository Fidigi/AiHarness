import { createHash } from 'node:crypto';
import type { ModelPricing } from '../types/index.js';
import type { AiProvider, ChatOptions } from './index.js';
import { isCurrentSubscriptionToolCredential, subscriptionToolWitness, type ProviderOAuthCredential } from './credentials.js';
import { githubCopilotPromptCache, type GitHubCopilotModel } from './github-copilot.js';

type ReplayBinding = { witness: string; url: string; digest: string };
interface WarmStage {
  owner: AiProvider;
  sessionId: string;
  model: string;
  retention: 'short' | 'long';
  current(): boolean;
  accept(binding: ReplayBinding): void;
  invalidate(): void;
  replay?: ReplayBinding;
}
const stages = new WeakMap<ChatOptions, WarmStage>();

export interface CopilotCacheWarmPlan {
  /** Pi's nominal rates drive the decision only; they are not subscription billing. */
  rates(promptTokens: number): ModelPricing;
  bindReplay(options: ChatOptions, canDispatch: () => boolean): void;
}

export function stageCopilotCacheWarm(owner: AiProvider, sessionId: string, model: GitHubCopilotModel, options: ChatOptions,
  current: () => boolean, start: (plan: CopilotCacheWarmPlan) => void): void {
  if (!githubCopilotPromptCache(model) || options.cacheRetention === 'none'
    || options.thinking && options.thinking !== 'off' && !model.compat?.forceAdaptiveThinking) return;
  let original: ReplayBinding | undefined;
  let invalidated = false;
  const retention = options.cacheRetention ?? 'short';
  stages.set(options, { owner, sessionId, model: model.id, retention, current, invalidate() { invalidated = true; }, accept(binding) {
    if (invalidated) return;
    if (original) {
      invalidated ||= original.witness !== binding.witness || original.url !== binding.url || original.digest !== binding.digest;
      return;
    }
    original = binding;
    start({ rates(promptTokens) {
      let cost = model.cost, threshold = -1;
      for (const tier of model.cost.tiers ?? []) if (promptTokens > tier.inputTokensAbove && tier.inputTokensAbove > threshold) {
        cost = tier; threshold = tier.inputTokensAbove;
      }
      return { inputPerMillion: cost.input, outputPerMillion: cost.output, cacheReadPerMillion: cost.cacheRead, cacheWritePerMillion: cost.cacheWrite };
    }, bindReplay(replayOptions, canDispatch) {
      if (invalidated) throw new Error('Copilot cache prefix changed.');
      stages.set(replayOptions, { owner, sessionId, model: model.id, retention, current: () => canDispatch() && current(),
        accept() {}, invalidate() {}, replay: binding });
    } });
  } });
}

export function copilotCacheWarmAttempt(owner: AiProvider, options: ChatOptions | undefined, credential: ProviderOAuthCredential, url: string, model: string) {
  const stage = options && stages.get(options);
  if (!stage || stage.owner !== owner || stage.model !== model) return undefined;
  const witness = subscriptionToolWitness(credential, stage.sessionId);
  const owned = () => !!witness && stage.current() && isCurrentSubscriptionToolCredential(credential, stage.sessionId, witness);
  const refused = (): never => { throw new Error('Copilot cache refresh no longer matches the admitted request.'); };
  if (stage.replay && (!owned() || stage.replay.witness !== witness || stage.replay.url !== url)) refused();
  return { replay: stage.replay !== undefined, check(init: RequestInit | undefined, actual: RequestInit['headers']) {
    const headers = new Headers(actual);
    const noReplay = () => { if (stage.replay) refused(); else stage.invalidate(); };
    if (!witness || !owned() || headers.get('authorization') !== `Bearer ${credential.accessToken}` || headers.has('x-api-key') || headers.has('cookie')
      || typeof init?.body !== 'string') return noReplay();
    // Compare the actual serialized prefix after host request hooks, and the final routing headers after header hooks.
    const { max_tokens: cap, ...body } = JSON.parse(init.body);
    const controls = (blocks: unknown): Array<{ type?: unknown; ttl?: unknown } | null> => Array.isArray(blocks)
      ? blocks.flatMap(block => block?.cache_control === undefined ? [] : [block.cache_control]) : [];
    const rows: Array<{ content?: unknown } | null> = Array.isArray(body.messages) ? body.messages : [];
    const cache = [...controls(body.system), ...controls(body.tools), ...rows.flatMap(row => controls(row?.content))];
    if (body.model !== model || body.stream !== true || body.thinking !== undefined && !['disabled', 'adaptive'].includes(body.thinking?.type)
      || !cache.length || cache.some(control => control?.type !== 'ephemeral'
        || (stage.retention === 'long' ? control.ttl !== '1h' : control.ttl !== undefined && control.ttl !== '5m'))) return noReplay();
    headers.delete('authorization');
    const digest = createHash('sha256').update(JSON.stringify([body, [...headers]])).digest('hex');
    if (stage.replay) {
      if (cap !== 1 || digest !== stage.replay.digest) refused();
    } else stage.accept({ witness, url, digest });
  } };
}
