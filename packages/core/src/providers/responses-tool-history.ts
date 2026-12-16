import { isDeepStrictEqual } from 'node:util';
import type { ChatOptions } from './index.js';
import type { Message } from '../types/index.js';
import type { SessionEntry } from '../sessions/session-manager.js';
import { buildProviderToolHistory, type ProviderToolHistory } from './provider-tool-history.js';
import { OPENAI_RESPONSE_MODELS } from './openai-responses-metadata.js';
import { responsesInputAnchor } from './responses-replay.js';

interface History extends ProviderToolHistory { owner: object; model: string; additive: boolean }
const models = new Set(OPENAI_RESPONSE_MODELS.filter(row => row.compat.supportsAdditionalTools).map(row => row.id));
const inlineInitialModels = new Set(['gpt-6.1-terra', 'gpt-6.2-astra', 'gpt-6.2-sol']);
const frame = { type: 'additional_tools', role: 'developer' };
const owners = new WeakSet<object>(), requests = new WeakMap<ChatOptions, History>();
export function registerResponsesToolHistory(owner: object): void { owners.add(owner); }
export function supportsResponsesToolHistory(owner: object, model: string): boolean { return owners.has(owner) && models.has(model); }
export function responsesInitialToolFraming(owner: object, model: string): string | undefined {
  return owners.has(owner) && inlineInitialModels.has(model) ? JSON.stringify([{ ...frame, tools: [] }]) : undefined;
}
export function copyResponsesToolHistory(owner: object, options: ChatOptions | undefined, delegate: object): void {
  if (!owners.has(owner)) return;
  owners.add(delegate);
  const value = options && requests.get(options);
  if (value?.owner === owner) requests.set(options!, { ...value, owner: delegate });
}
export function attachResponsesToolHistory(owner: object, options: ChatOptions, provider: string, model: string, messages: readonly Message[], path: readonly SessionEntry[]): string | undefined {
  if (!supportsResponsesToolHistory(owner, model)) return undefined;
  const history = buildProviderToolHistory(provider, model, messages, path, options.tools ?? []), declared = new Set(history.initial.map(tool => tool.name));
  let additive = true;
  for (const update of history.updates) {
    if (update.removed.length) additive = false;
    for (const tool of update.added) { if (declared.has(tool.name)) additive = false; declared.add(tool.name); }
  }
  requests.set(options, { ...history, owner, model, additive });
  // All additive definitions are already counted once in current options.tools.
  // Only the extra inline framing is additional canonical model input.
  if (!additive) return undefined;
  const framing = history.updates.map(update => ({ before: update.before, ...frame, tools: [] }));
  if (inlineInitialModels.has(model) && history.initial.length) framing.unshift({ before: undefined, ...frame, tools: [] });
  return framing.length ? JSON.stringify(framing) : undefined;
}
/** Current-tool conversion keeps grammar/strict mappings for all declared names. */
export function projectResponsesToolHistory(owner: object, body: Record<string, unknown>, options?: ChatOptions): void {
  if (!owners.has(owner) || !Array.isArray(body.input)) return;
  const inlineInitial = inlineInitialModels.has(String(body.model));
  const history = options && requests.get(options);
  const current = Array.isArray(body.tools) ? body.tools : [];
  if (!history) {
    if (inlineInitial && current.length) {
      body.input.unshift({ ...frame, tools: current });
      delete body.tools;
    }
    return;
  }
  if (history.owner !== owner || history.model !== body.model || !history.additive) return;
  if (!isDeepStrictEqual(history.current, structuredClone(options?.tools ?? []))) throw new Error('Invalid Responses tool history.');
  const definitions = new Map<string, unknown>(current.map(tool => [tool.name, tool]));
  const initial = history.initial.map(tool => definitions.get(tool.name));
  if (initial.length && !inlineInitial) body.tools = initial; else delete body.tools;
  const insertions = new Map<number, unknown[]>();
  if (initial.length && inlineInitial) insertions.set(0, [{ ...frame, tools: initial }]);
  for (const update of history.updates) {
    const anchor = update.before === undefined ? undefined : responsesInputAnchor(body, update.before);
    const index = update.before === undefined ? body.input.length : anchor === undefined ? -1 : body.input.indexOf(anchor);
    if (index < 0) throw new Error('Invalid Responses tool history.');
    const rows = insertions.get(index) ?? []; rows.push({ ...frame, tools: update.added.map(tool => definitions.get(tool.name)) }); insertions.set(index, rows);
  }
  body.input = body.input.flatMap((item: unknown, index: number) => [...(insertions.get(index) ?? []), item]).concat(insertions.get(body.input.length) ?? []);
}
