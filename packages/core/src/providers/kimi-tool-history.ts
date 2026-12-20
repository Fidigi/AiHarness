import type { SessionEntry } from '../sessions/session-manager.js';
import type { Message } from '../types/index.js';
import { applyCompletionHistory } from './completions-replay.js';
import type { ChatOptions } from './index.js';
import { buildProviderToolHistory } from './provider-tool-history.js';
import { MAX_PROVIDER_STREAM_TOOL_CALLS } from './tool-arguments.js';

type Addition = { before?: string; names: string[] };
const requests = new WeakMap<ChatOptions, { owner: object; provider: string; model: string; additions: Addition[] }>();

/** Retain only placement, never a previous tool definition. A re-addition also breaks the prefix. */
export function attachKimiToolHistory(owner: object, options: ChatOptions, provider: string, model: string,
  messages: readonly Message[], path: readonly SessionEntry[]): string | undefined {
  const current = options.tools ?? [];
  if (!current.length) return undefined;
  const visible = messages.filter(message => !message.isError && (message.content.trim() || message.toolCalls?.length
    || message.blocks?.some(block => block.type === 'tool_call' || block.type === 'text' && block.text.trim())));
  const history = buildProviderToolHistory(provider, model, visible, path, current, 'openai-completions');
  const seen = new Set(history.initial.map(tool => tool.name)), additions: Addition[] = [];
  for (const update of history.updates) {
    const names = update.added.map(tool => tool.name);
    if (update.removed.length || names.some(name => seen.has(name))) additions.length = 0;
    else if (names.length) additions.push({ before: update.before, names });
    for (const name of names) seen.add(name);
  }
  if (!additions.length) return undefined;
  if (current.length > MAX_PROVIDER_STREAM_TOOL_CALLS) throw new Error('Invalid Kimi tool history.');
  requests.set(options, { owner, provider, model, additions });
  // Current definitions are already counted once in options.tools.
  return JSON.stringify(additions.map(({ before }) => ({ before, role: 'system', tools: [] })));
}

export function copyKimiToolHistory(owner: object, options: ChatOptions | undefined, target: ChatOptions): void {
  const history = options && requests.get(options);
  if (history?.owner === owner && history.model === target.model) requests.set(target, history);
}

/** Anchor against the surviving wire objects, not message offsets (tools and images can expand). */
export function applyKimiCompletionHistory(body: Record<string, unknown>, messages: Message[], provider: string,
  requiresReasoning: boolean, options?: ChatOptions): void {
  const history = options && requests.get(options);
  if (!history || history.provider !== provider || history.model !== body.model) {
    applyCompletionHistory(body, messages, provider, requiresReasoning, false);
    return;
  }
  const anchors = new Map<string, object>();
  applyCompletionHistory(body, messages, provider, requiresReasoning, false, false, (source, wire) => anchors.set(source.id, wire));
  if (!Array.isArray(body.messages) || !Array.isArray(body.tools)) throw new Error('Invalid Kimi tool history.');
  const definitions = new Map(body.tools.map(tool => [tool.function.name, tool]));
  if (definitions.size !== body.tools.length) throw new Error('Invalid Kimi tool history.');
  const insertions = new Map<object | undefined, object>();
  for (const { before, names } of history.additions) {
    const anchor = before === undefined ? undefined : anchors.get(before);
    if (before !== undefined && !anchor || insertions.has(anchor)) throw new Error('Invalid Kimi tool history.');
    const tools = names.map(name => {
      const tool = definitions.get(name);
      if (!definitions.delete(name)) throw new Error('Invalid Kimi tool history.');
      return tool;
    });
    insertions.set(anchor, { role: 'system', tools });
  }
  if (definitions.size) body.tools = [...definitions.values()]; else delete body.tools;
  const rows = body.messages.flatMap(row => insertions.has(row) ? [insertions.get(row), row] : [row]);
  if (insertions.has(undefined)) rows.push(insertions.get(undefined));
  body.messages = rows;
}
