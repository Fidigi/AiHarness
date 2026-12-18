import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { ChatOptions } from './index.js';
import { buildProviderToolHistory } from './provider-tool-history.js';
import { readSubscriptionToolStage } from './responses-tool-history.js';
import { isCurrentSubscriptionToolCredential, subscriptionToolWitness, type ProviderOAuthCredential } from './credentials.js';
import { COPILOT_DEFERRED_TOOL, COPILOT_INLINE_TOOLS_BETA, githubCopilotMessagesTool, githubCopilotInlineSystems, type GitHubCopilotModel } from './github-copilot.js';
import { MAX_PROVIDER_STREAM_TOOL_CALLS } from './tool-arguments.js';
import { ProviderRequestContextError } from '../agent/provider-request-estimate.js';
import { AgentAbortError } from '../agent/agent-errors.js';

const releasedToolHistory = new Set(['claude-fable-5', 'claude-fable-5.1', 'claude-fable-5.2', 'claude-haiku-5.5',
  'claude-opus-4.8', 'claude-opus-5.5', 'claude-sonnet-5.5']);
export function isCopilotMessagesToolHistoryModel(model: GitHubCopilotModel): boolean {
  return releasedToolHistory.has(model.id) && githubCopilotInlineSystems(model);
}

export interface CopilotMessagesToolHistory {
  initial: Array<Record<string, unknown>>;
  updates: Array<{ before?: string; content: Array<Record<string, unknown>> }>;
}

/** Exact native Messages only. Bind to a distinct local grant/session/model/route witness, never a Responses witness. */
export async function prepareCopilotMessagesHistory(owner: object, options: ChatOptions | undefined, target: ChatOptions,
  credential: ProviderOAuthCredential, model: GitHubCopilotModel, route: string) {
  const stage = readSubscriptionToolStage(owner, options, model.id);
  if (!stage || !isCopilotMessagesToolHistoryModel(model) || credential.subscription?.provider !== 'github-copilot') return undefined;
  stage.check();
  const scope = `copilot-messages-tools/v1:${createHash('sha256').update(JSON.stringify([stage.sessionId, route, model.id])).digest('hex')}`;
  const witness = subscriptionToolWitness(credential, scope);
  const current = target.tools ?? [];
  if (current.some(tool => tool.name === COPILOT_DEFERRED_TOOL.name)) throw new Error('Reserved Copilot tool name.');
  let history: CopilotMessagesToolHistory | undefined;
  if (witness) {
    const saved = new Map(stage.path.flatMap((entry, index) => entry.type === 'message' ? [[entry.id, { entry, index }] as const] : []));
    let last = -1;
    const unchanged = stage.messages.every(message => {
      const source = saved.get(message.id);
      if (!source) return message.role !== 'assistant';
      const row = source.entry, ordered = source.index > last; last = source.index;
      return ordered && message.role === row.role && (row.role !== 'assistant' || !row.isError && !message.isError
        && message.provider === row.provider && message.api === row.api && message.model === row.model
        && message.content === row.content && isDeepStrictEqual(message.blocks, row.blocks) && isDeepStrictEqual(message.toolCalls, row.toolCalls));
    });
    if (unchanged) {
      const delta = buildProviderToolHistory('github-copilot', model.id, stage.messages, stage.path, current, 'anthropic-messages', { witness });
      // A current-only turn does not need the deferred scaffold. In particular, no old schema is used when the initial set was empty.
      if (delta.initial.length && delta.updates.length) {
        const count = delta.updates.reduce((total, update) => total + update.added.length + update.removed.length, delta.initial.length + 1);
        if (count > MAX_PROVIDER_STREAM_TOOL_CALLS) throw new ProviderRequestContextError('overflow');
        const lower = (tool: typeof current[number]) => {
          if (tool.name === COPILOT_DEFERRED_TOOL.name) throw new Error('Reserved Copilot tool name.');
          return githubCopilotMessagesTool(model, tool, true, true);
        };
        history = { initial: delta.initial.map(lower), updates: delta.updates.map(({ before, added, removed }) => ({ before,
          content: [...removed.map(name => ({ type: 'tool_removal', tool: { type: 'tool_reference', name } })),
            ...added.map(tool => ({ type: 'tool_addition', tool: { type: 'tool_definition', definition: lower(tool) } }))],
        })) };
      }
    }
  }
  const framing = history && JSON.stringify({ ...history, placeholder: COPILOT_DEFERRED_TOOL });
  if (framing && Buffer.byteLength(framing) > 1024 * 1024) throw new ProviderRequestContextError('overflow');
  await stage.prepare(witness, framing);
  if (!witness || !history && !current.length) return undefined;
  return { history, confirm(latest: ProviderOAuthCredential) {
    const check = () => {
      stage.check();
      if (latest.accessToken !== credential.accessToken || !isCurrentSubscriptionToolCredential(latest, scope, witness)) throw new AgentAbortError();
    };
    check();
    return (value: RequestInit['headers']) => {
      check();
      const headers = new Headers(value);
      if (headers.get('authorization') !== `Bearer ${latest.accessToken}` || headers.has('cookie') || headers.has('x-api-key')
        || history && !headers.get('anthropic-beta')?.split(',').some(beta => beta.trim() === COPILOT_INLINE_TOOLS_BETA)) throw new AgentAbortError();
    };
  } };
}
