import { isDeepStrictEqual } from 'node:util';
import type { ChatOptions, ChatToolDefinition } from './index.js';
import { MAX_PROVIDER_STREAM_TOOL_CALLS } from './tool-arguments.js';
import type { Message } from '../types/index.js';
import type { SessionEntry } from '../sessions/session-manager.js';
import { buildProviderToolHistory, type ProviderToolHistory } from './provider-tool-history.js';
import { OPENAI_RESPONSE_MODELS } from './openai-responses-metadata.js';
import { applyNativeResponsesToolPolicy } from './openai-responses.js';
import { responsesInputAnchor } from './responses-replay.js';
import { isCurrentSubscriptionToolCredential, subscriptionToolWitness, type ProviderOAuthCredential } from './credentials.js';
import { AgentAbortError } from '../agent/agent-errors.js';

type Item = Record<string, unknown>;
interface Insertion { before?: string; leading?: true; items: Item[] }
interface History extends ProviderToolHistory {
  owner: object; model: string; additive?: boolean; inline?: Insertion[];
  admission?: { check(): void; headers(headers: RequestInit['headers']): void };
}
export function responsesToolHistoryAdmission(options?: ChatOptions) { return options && requests.get(options)?.admission; }
const models = new Set(OPENAI_RESPONSE_MODELS.filter(row => row.compat.supportsAdditionalTools).map(row => row.id));
// Released OpenAI 1.8 intersection of mid-conversation systems and additional tools.
const inlineModels = new Set(['gpt-5.6-luna', 'gpt-5.6-sol', 'gpt-5.6-terra', 'gpt-6-astra', 'gpt-6-luna', 'gpt-6-sol',
  'gpt-6.1-sol', 'gpt-6.1-terra', 'gpt-6.2-astra', 'gpt-6.2-sol']);
const incremental = 'This is an incremental tools update. Previously declared tools remain available unless explicitly marked unavailable. A tool declared again here is available again, and its latest definition replaces the earlier one.';
const frame = { type: 'additional_tools', role: 'developer' };
const owners = new WeakSet<object>(), requests = new WeakMap<ChatOptions, History>();
export function registerResponsesToolHistory(owner: object): void { owners.add(owner); }
export function supportsResponsesToolHistory(owner: object, model: string): boolean { return owners.has(owner) && models.has(model); }
export function responsesInitialToolFraming(owner: object, model: string): string | undefined {
  return owners.has(owner) && inlineModels.has(model) ? JSON.stringify([{ ...frame, tools: [] }]) : undefined;
}
export function copyResponsesToolHistory(owner: object, options: ChatOptions | undefined, delegate: object): void {
  if (!owners.has(owner)) return;
  owners.add(delegate);
  const value = options && requests.get(options);
  if (value?.owner === owner) requests.set(options!, { ...value, owner: delegate });
}
// Released per-owner intersection of inline systems and additional_tools, independent of the API-key grant.
const subscriptionModels = {
  'openai-codex': new Set(['gpt-5.6-luna', 'gpt-5.6-sol', 'gpt-5.6-terra', 'gpt-6-astra', 'gpt-6-luna', 'gpt-6-sol',
    'gpt-6.1-sol', 'gpt-6.1-terra', 'gpt-6.2-astra', 'gpt-6.2-sol']),
  'github-copilot': new Set(['gpt-5.6-luna', 'gpt-5.6-sol', 'gpt-6-astra', 'gpt-6-luna', 'gpt-6-sol', 'gpt-6.1-sol',
    'gpt-6.1-terra', 'gpt-6.2-astra', 'gpt-6.2-sol']),
};
type SubscriptionOwner = keyof typeof subscriptionModels;
const subscriptionOwners = new WeakMap<object, SubscriptionOwner>();
interface SubscriptionToolStage {
  owner: object; sessionId: string; model: string; messages: readonly Message[]; path: readonly SessionEntry[];
  prepare(witness: string | undefined, budget: string | undefined): Promise<void>;
  check(): void;
}
const subscriptionStages = new WeakMap<ChatOptions, SubscriptionToolStage>();
export function registerSubscriptionToolHistory(owner: object, provider: SubscriptionOwner): void { subscriptionOwners.set(owner, provider); }
export function supportsSubscriptionToolHistory(owner: object, provider: string, model: string): boolean {
  const registered = subscriptionOwners.get(owner);
  return registered !== undefined && registered === provider && subscriptionModels[registered].has(model);
}
export function stageSubscriptionToolHistory(options: ChatOptions, stage: SubscriptionToolStage): void {
  subscriptionStages.set(options, stage);
}
export function readSubscriptionToolStage(owner: object, options: ChatOptions | undefined, model: string) {
  const stage = options && subscriptionStages.get(options);
  return stage?.owner === owner && stage.model === model ? stage : undefined;
}
export function hasSubscriptionToolStage(owner: object, options?: ChatOptions): boolean {
  return options !== undefined && subscriptionStages.get(options)?.owner === owner;
}
/** Only the exact native Responses facade can bind a stage to the validated OAuth grant used to dispatch. */
export async function prepareSubscriptionToolHistory(owner: object, options: ChatOptions | undefined, delegate: object,
  target: ChatOptions, credential: ProviderOAuthCredential): Promise<((latest: ProviderOAuthCredential) => void) | undefined> {
  const stage = options && subscriptionStages.get(options), account = credential.subscription;
  if (!stage || stage.owner !== owner || stage.model !== target.model || !account
    || !supportsSubscriptionToolHistory(owner, account.provider, stage.model)) return undefined;
  stage.check();
  const codex = account.provider === 'openai-codex';
  const accessToken = credential.accessToken, accountId = codex ? account.accountId : undefined;
  const witness = subscriptionToolWitness(credential, stage.sessionId);
  const history = buildProviderToolHistory(account.provider, stage.model, stage.messages, stage.path, target.tools ?? [],
    codex ? 'openai-codex-responses' : 'openai-responses', { witness });
  const { inline, budget } = inlineToolHistory(history, codex ? null : false);
  await stage.prepare(witness, budget);
  return latest => {
    stage.check();
    if (latest.accessToken !== accessToken || subscriptionToolWitness(latest, stage.sessionId) !== witness) {
      throw new Error('Subscription credential changed during tool replay preparation.');
    }
    const check = () => {
      stage.check();
      if (witness && !isCurrentSubscriptionToolCredential(latest, stage.sessionId, witness)) throw new AgentAbortError();
    };
    check();
    requests.set(target, { ...history, owner: delegate, model: stage.model, inline, admission: {
      check,
      headers(value) {
        check();
        if (!witness) return;
        const headers = new Headers(value);
        if (headers.get('authorization') !== `Bearer ${accessToken}` || codex && headers.get('chatgpt-account-id') !== accountId) throw new AgentAbortError();
      },
    } });
  };
}
function inlineToolHistory(history: ProviderToolHistory, strict: false | null = false): { inline: Insertion[]; budget: string | undefined } {
  if (history.updates.reduce((count, update) => count + update.added.length, history.initial.length) > MAX_PROVIDER_STREAM_TOOL_CALLS) {
    throw new Error('The provider request exceeded the tool-call limit.');
  }
  const inline: Insertion[] = [], budget: Insertion[] = [], unavailable = new Set<string>();
  const current = new Map(history.current.map(tool => [tool.name, tool]));
  let declared = false;
  const stage = (tools: ChatToolDefinition[], removed: string[], at: Omit<Insertion, 'items'>) => {
    const items: Item[] = [], counted: Item[] = [];
    const notice = (content: string) => { const item = { role: 'developer', content }; items.push(item); counted.push(item); };
    for (const tool of tools) unavailable.delete(tool.name);
    if (tools.length) {
      if (declared) notice(unavailable.size ? `${incremental}\nStill unavailable: ${[...unavailable].join(', ')}.` : incremental);
      declared = true;
      const wire = { tools: tools.map(({ name, description, parameters }) => ({ type: 'function', name, description, parameters })) };
      // All admitted inline profiles support grammar. Convert in a separate body so only
      // current caller tools can supply response grammar mappings and tool choice.
      applyNativeResponsesToolPolicy(wire, { tools }, true, strict);
      items.push({ ...frame, tools: wire.tools });
      counted.push({ ...frame, tools: wire.tools.filter((_, index) => {
        const tool = tools[index];
        if (!isDeepStrictEqual(current.get(tool.name), tool)) return true;
        current.delete(tool.name); return false; // already counted once in options.tools
      }) });
    }
    if (removed.length) {
      notice(`The following tools are no longer available. Do not call them:\n${removed.map(name => `- ${name}`).join('\n')}`);
      for (const name of removed) unavailable.add(name);
    }
    if (items.length) { inline.push({ ...at, items }); budget.push({ ...at, items: counted }); }
  };
  stage(history.initial, [], { leading: true });
  for (const update of history.updates) stage(update.added, update.removed, { before: update.before });
  // Match the no-history initial framing; later frames additionally carry an anchor.
  return { inline, budget: budget.length ? JSON.stringify(budget.flatMap(({ before, items }) => items.map(item => ({ before, ...item })))) : undefined };
}
export function attachResponsesToolHistory(owner: object, options: ChatOptions, provider: string, model: string, messages: readonly Message[], path: readonly SessionEntry[]): string | undefined {
  if (!supportsResponsesToolHistory(owner, model)) return undefined;
  const inlineChanges = inlineModels.has(model);
  const history = buildProviderToolHistory(provider, model, messages, path, options.tools ?? [], inlineChanges ? 'openai-responses' : undefined);
  if (inlineChanges) {
    const { inline, budget } = inlineToolHistory(history);
    requests.set(options, { ...history, owner, model, inline });
    return budget;
  }
  const declared = new Set(history.initial.map(tool => tool.name));
  let additive = true;
  for (const update of history.updates) {
    if (update.removed.length) additive = false;
    for (const tool of update.added) { if (declared.has(tool.name)) additive = false; declared.add(tool.name); }
  }
  requests.set(options, { ...history, owner, model, additive });
  // All additive definitions are already counted once in current options.tools.
  // Only the extra inline framing is additional canonical model input.
  if (!additive) return undefined;
  return history.updates.length ? JSON.stringify(history.updates.map(update => ({ before: update.before, ...frame, tools: [] }))) : undefined;
}
/** Current-tool conversion keeps grammar/strict mappings for all declared names. */
export function projectResponsesToolHistory(owner: object, body: Record<string, unknown>, options?: ChatOptions): void {
  const history = options && requests.get(options);
  if ((!owners.has(owner) && history?.owner !== owner) || !Array.isArray(body.input)) return;
  const inlineInitial = inlineModels.has(String(body.model));
  const current = Array.isArray(body.tools) ? body.tools : [];
  if (!history) {
    if (inlineInitial && current.length) {
      body.input.unshift({ ...frame, tools: current });
      delete body.tools;
    }
    return;
  }
  if (history.owner !== owner || history.model !== body.model || (!history.inline && !history.additive)) return;
  if (!isDeepStrictEqual(history.current, structuredClone(options?.tools ?? []))) throw new Error('Invalid Responses tool history.');
  let staged = history.inline;
  if (staged) delete body.tools;
  else {
    const definitions = new Map<string, unknown>(current.map(tool => [tool.name, tool]));
    const initial = history.initial.map(tool => definitions.get(tool.name));
    if (initial.length) body.tools = initial; else delete body.tools;
    staged = history.updates.map(update => ({ before: update.before, items: [{ ...frame, tools: update.added.map(tool => definitions.get(tool.name)) }] }));
  }
  const insertions = new Map<number, unknown[]>();
  for (const { before, leading, items } of staged) {
    const anchor = before === undefined ? undefined : responsesInputAnchor(body, before);
    const index = leading ? 0 : before === undefined ? body.input.length : anchor === undefined ? -1 : body.input.indexOf(anchor);
    if (index < 0) throw new Error('Invalid Responses tool history.');
    const rows = insertions.get(index) ?? []; rows.push(...items); insertions.set(index, rows);
  }
  body.input = body.input.flatMap((item: unknown, index: number) => [...(insertions.get(index) ?? []), item]).concat(insertions.get(body.input.length) ?? []);
}
