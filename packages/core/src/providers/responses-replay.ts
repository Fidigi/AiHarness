import type { Message, MessageContentBlock, ToolCall } from '../types/index.js';
import { projectAssistantReplay } from './message-replay.js';
import { isResponsesEffort, responseItemHash, type ResponsesEffort } from './openai-responses.js';

export type ResponsesReplayOwner = { provider: string; api: string; model: string };
type Item = Record<string, unknown>;
const inputAnchors = new WeakMap<object, ReadonlyMap<string, Item | undefined>>();
const effortAnchors = new WeakMap<object, Map<Item, ResponsesEffort>>();
const requestEfforts = new WeakMap<object, ResponsesEffort>();
export function responsesRequestEffort(body: object): ResponsesEffort | undefined { return requestEfforts.get(body); }
export function responsesInputAnchor(body: object, messageId: string): Item | undefined { return inputAnchors.get(body)?.get(messageId); }
const record = (value: unknown): value is Item => value !== null && typeof value === 'object' && !Array.isArray(value);
const invalid = (): never => { throw new Error('Invalid native Responses continuation.'); };
const reasoningText = (item: Item): string => {
  const text = (value: unknown) => Array.isArray(value) ? value.flatMap(part => record(part) && typeof part.text === 'string' ? [part.text] : []).join('\n\n') : '';
  return text(item.summary) || text(item.content);
};

/** Completed native items only; terminal Azure encryption backfills by item ID, never overwrites a signature. */
export function createResponsesReplayCapture() {
  const items = new Map<number, Item>();
  let bytes = 0;
  const save = (index: unknown, value: unknown) => {
    if (!Number.isInteger(index) || Number(index) < 0 || Number(index) >= 1024 || !record(value)) return invalid();
    const encoded = JSON.stringify(value), previous = items.get(Number(index));
    bytes += Buffer.byteLength(encoded) - (previous ? Buffer.byteLength(JSON.stringify(previous)) : 0);
    if (bytes > 4 * 1024 * 1024) return invalid();
    items.set(Number(index), JSON.parse(encoded) as Item);
  };
  return {
    accept(event: Item): void {
      if (event.type === 'response.output_item.added') {
        if (!Number.isInteger(event.output_index) || Number(event.output_index) < 0 || Number(event.output_index) >= 1024) invalid();
      }
      if (event.type === 'response.output_item.done') {
        if (items.has(Number(event.output_index))) invalid();
        save(event.output_index, event.item);
      }
      if (['response.completed', 'response.done', 'response.incomplete'].includes(String(event.type))) {
        const output = record(event.response) ? event.response.output : undefined;
        if (output === undefined) return;
        if (!Array.isArray(output) || output.length > 1024) return invalid();
        for (const [index, value] of output.entries()) {
          if (!record(value)) return invalid();
          const matched = typeof value.id === 'string' ? [...items].find(([, item]) => item.id === value.id && item.type === value.type) : undefined;
          if (matched) {
            const [slot, previous] = matched;
            if (value.type === 'reasoning' && !previous.encrypted_content && typeof value.encrypted_content === 'string') {
              save(slot, { ...previous, encrypted_content: value.encrypted_content });
            }
          } else {
            if (items.has(index)) return invalid();
            save(index, value);
          }
        }
      }
    },
    finish(calls: ToolCall[]): MessageContentBlock[] {
      const blocks: MessageContentBlock[] = [];
      for (const item of [...items].sort(([left], [right]) => left - right).map(([, item]) => item)) {
        if (item.type === 'reasoning') {
          blocks.push({ type: 'reasoning', text: reasoningText(item), thinkingSignature: JSON.stringify(item) });
        } else if (item.type === 'message') {
          const text = Array.isArray(item.content) ? item.content.flatMap(part => !record(part) ? []
            : part.type === 'output_text' && typeof part.text === 'string' ? [part.text]
              : part.type === 'refusal' && typeof part.refusal === 'string' ? [part.refusal] : []).join('') : '';
          blocks.push({ type: 'text', text, ...(typeof item.id === 'string' ? { textSignature: JSON.stringify({ v: 1, id: item.id,
            ...(['commentary', 'final_answer'].includes(String(item.phase)) ? { phase: item.phase } : {}) }) } : {}) });
        } else if (item.type === 'function_call' || item.type === 'custom_tool_call') {
          const id = typeof item.call_id === 'string' && typeof item.id === 'string' ? `${item.call_id}|${item.id}` : item.call_id ?? item.id;
          const call = calls.find(call => call.id === id);
          if (!call) return invalid();
          blocks.push({ type: 'tool_call', ...call });
        }
      }
      // Existing argument-done/terminal authority also supports unsigned tools without item-done frames.
      blocks.push(...calls.filter(call => !blocks.some(block => block.type === 'tool_call' && block.id === call.id))
        .map(call => ({ type: 'tool_call' as const, ...call })));
      return blocks;
    },
  };
}

/** Independently bound Meta/xAI policy: exact IDs split,foreign IDs normalize as one string. This grants no replay authority. */
export function applyResponsesWholeIdHistory(body: Record<string, unknown>, messages: Message[], owner: ResponsesReplayOwner,
  grammarProperty?: (name: string) => string | undefined): void {
  if (!Array.isArray(body.input)) return;
  const ids = new Map<string, { callId: string; itemId?: string; customInput?: string }>();
  for (const message of messages) if (message.role === 'assistant') for (const call of [
    ...(message.toolCalls ?? []), ...(message.blocks?.flatMap(block => block.type === 'tool_call' ? [block] : []) ?? []),
  ]) {
    const same = message.provider === owner.provider && message.api === owner.api && message.model === owner.model;
    const [callId, itemId] = same ? call.id.split('|') : [call.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64).replace(/_+$/, '')];
    const property = same && itemId?.startsWith('ctc_') ? grammarProperty?.(call.name) : undefined;
    const customInput = property !== undefined && record(call.input) ? call.input[property] : undefined;
    if (property !== undefined && typeof customInput !== 'string') invalid();
    ids.set(call.id, { callId, ...(itemId?.startsWith('fc_') || customInput !== undefined ? { itemId } : {}),
      ...(typeof customInput === 'string' ? { customInput } : {}) });
  }
  for (const item of body.input) {
    if (!record(item) || typeof item.call_id !== 'string' || !['function_call', 'function_call_output'].includes(String(item.type))) continue;
    const id = ids.get(item.call_id); if (!id) continue;
    item.call_id = id.callId;
    if (item.type === 'function_call') {
      if (id.itemId) item.id = id.itemId; else delete item.id;
      if (id.customInput !== undefined) { item.type = 'custom_tool_call'; item.input = id.customInput; delete item.arguments; }
    } else {
      if (id.customInput !== undefined) item.type = 'custom_tool_call_output';
      if (item.output === '') item.output = '(no tool output)';
    }
  }
}

/** Independently bound Zen policy: split call IDs, hash foreign item IDs, drop cross-model item IDs. No replay grant. */
export function applyResponsesSplitIdHistory(body: Record<string, unknown>, messages: Message[], owner: ResponsesReplayOwner): void {
  if (!Array.isArray(body.input)) return;
  const ids = new Map<string, { callId: string; itemId?: string }>();
  const normalize = (id: string) => id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64).replace(/_+$/, '');
  for (const message of messages) if (message.role === 'assistant') for (const call of [
    ...(message.toolCalls ?? []), ...(message.blocks?.flatMap(block => block.type === 'tool_call' ? [block] : []) ?? []),
  ]) {
    const parts = call.id.split('|'); let callId = parts[0]!;
    let itemId: string | undefined = parts[1];
    const sameProviderApi = message.provider === owner.provider && message.api === owner.api;
    if (!sameProviderApi || message.model !== owner.model) {
      callId = normalize(callId);
      if (itemId !== undefined) { itemId = sameProviderApi ? normalize(itemId) : `fc_${responseItemHash(itemId)}`; if (!itemId.startsWith('fc_')) itemId = normalize(`fc_${itemId}`); }
    }
    if (sameProviderApi && message.model !== owner.model || !itemId?.startsWith('fc_')) itemId = undefined;
    ids.set(call.id, { callId, ...(itemId === undefined ? {} : { itemId }) });
  }
  for (const item of body.input) {
    if (!record(item) || typeof item.call_id !== 'string' || !['function_call', 'function_call_output'].includes(String(item.type))) continue;
    const id = ids.get(item.call_id); if (!id) continue; item.call_id = id.callId;
    if (item.type === 'function_call') { if (id.itemId) item.id = id.itemId; else delete item.id; }
    else if (item.output === '') item.output = '(no tool output)';
  }
}

function historicalEffort(message: Message, owner: ResponsesReplayOwner): ResponsesEffort | undefined {
  if (message.role !== 'assistant' || message.provider !== owner.provider || message.model !== owner.model
    || message.api !== owner.api || message.metadata?.outputError) return undefined;
  const effort = message.metadata?.providerThinkingLevel;
  return isResponsesEffort(effort) || owner.api === 'openai-codex-responses' && effort === 'none' ? effort : undefined;
}
const effortItem = (effort: ResponsesEffort) => ({ type: 'configuration_update', reasoning: { effort } });
/** Conservative canonical estimate; only the wire projection decides which historical slots survive. */
export function responsesEffortFraming(messages: Message[], owner: ResponsesReplayOwner, effort: ResponsesEffort): string | undefined {
  const controls = [...messages.flatMap(message => {
    const previous = historicalEffort(message, owner);
    return previous ? [effortItem(previous)] : [];
  }), effortItem(effort)];
  // Codex uses at least one of these values as the top-level baseline, never as an item.
  if (owner.api === 'openai-codex-responses') controls.shift();
  return controls.length ? JSON.stringify(controls) : undefined;
}
export function applyResponsesEffort(body: { input: Item[]; reasoning?: unknown }, effort: ResponsesEffort,
  baseline: 'fixed' | 'initial' = 'fixed', supportsNone = false): void {
  const anchors = effortAnchors.get(body);
  let first: ResponsesEffort | undefined, previous: ResponsesEffort | undefined;
  const emit = (level: ResponsesEffort): Item[] => {
    if (level === 'none' && !supportsNone) return [];
    if (baseline === 'initial') {
      if (previous === level) return [];
      previous = level;
      if (first === undefined) { first = level; return []; }
    }
    return [effortItem(level)];
  };
  body.input = [...body.input.flatMap(item => {
    const saved = anchors?.get(item);
    return saved ? [...emit(saved), item] : [item];
  }), ...emit(effort)];
  body.reasoning = { ...(record(body.reasoning) ? body.reasoning : { summary: 'auto' }), effort: first ?? 'medium' };
  requestEfforts.set(body, effort);
}

/** Replace only native rich assistant slots; all existing user/tool/image preparation remains owning code. */
export function applyResponsesReplay(body: { input: Item[] }, messages: Message[], owner: ResponsesReplayOwner, captureEffort = false): void {
  const input: Item[] = [], starts = new Map<string, number>(), controls = new Map<Item, ResponsesEffort>();
  let cursor = 0;
  for (const [index, original] of messages.entries()) {
    starts.set(original.id, input.length);
    const messageIndex = index - (messages[0]?.role === 'system' ? 1 : 0);
    const count = original.role === 'assistant' && original.toolCalls?.length ? original.toolCalls.length + (original.content ? 1 : 0) : 1;
    const legacy = body.input.slice(cursor, cursor + count); cursor += count;
    if (original.role !== 'assistant') { input.push(...legacy); continue; }
    if (original.metadata?.outputError) continue;
    const message = projectAssistantReplay(original, owner.provider, owner.model, owner.api);
    const effort = captureEffort ? historicalEffort(original, owner) : undefined;
    if (!message.blocks || message.blocks.some(block => block.type === 'image')) {
      if (effort && legacy[0] && (message.content || message.toolCalls?.length)) controls.set(legacy[0], effort);
      input.push(...legacy); continue;
    }
    const start = input.length;
    let textIndex = 0;
    const text = (value: string, signature?: string) => {
      let id: string | undefined, phase: unknown;
      if (signature && !signature.startsWith('{')) id = signature;
      else if (signature) {
        try {
          const parsed: unknown = JSON.parse(signature);
          if (record(parsed) && parsed.v === 1 && typeof parsed.id === 'string') { id = parsed.id; phase = parsed.phase; }
        } catch { /* Expurgated/malformed opaque data is not repaired. */ }
      }
      // Wire correlation IDs are not fabricated opaque signatures.
      if (id && id.length > 64) id = `msg_${responseItemHash(id)}`;
      if (!id) id = `msg_aih_${messageIndex}${textIndex ? `_${textIndex}` : ''}`;
      textIndex++;
      input.push({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: value, annotations: [] }], status: 'completed', id,
        ...(['commentary', 'final_answer'].includes(String(phase)) ? { phase } : {}) });
    };
    const seen = new Set<string>();
    const call = (value: ToolCall) => {
      seen.add(value.id);
      input.push({ type: 'function_call', call_id: value.id, name: value.name, arguments: JSON.stringify(value.input) });
    };
    for (const block of message.blocks) {
      if (block.type === 'reasoning' && block.thinkingSignature) {
        try {
          const item: unknown = JSON.parse(block.thinkingSignature);
          if (record(item) && item.type === 'reasoning') input.push(item);
        } catch { /* Credential redaction/export omission never authorizes reconstructing opaque bytes. */ }
      } else if (block.type === 'text') text(block.text, block.textSignature);
      else if (block.type === 'tool_call') call(block);
    }
    if (!message.blocks.some(block => block.type === 'text') && message.content) text(message.content);
    for (const value of message.toolCalls ?? []) if (!seen.has(value.id)) call(value);
    if (effort && input[start]) controls.set(input[start], effort);
  }
  body.input = input;
  inputAnchors.set(body, new Map([...starts].map(([id, index]) => [id, input[index]])));
  if (controls.size) effortAnchors.set(body, controls);
}
