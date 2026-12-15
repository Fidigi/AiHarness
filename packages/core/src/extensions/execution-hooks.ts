import type { ExtensionToolResult } from './extension-registry.js';
import { copySessionCustomValue } from '../sessions/session-custom-data.js';
import { ownToolResult } from '../agent/tool-result.js';

/** A custom trigger is model-visible context, not a synthetic user message. */
export interface ExtensionCustomTrigger {
  type: string;
  content: string;
}
export type AgentRunTrigger = { kind: 'user' } | { kind: 'custom'; type: string };

export function copyAgentRunTrigger(value: unknown): AgentRunTrigger {
  if (value === undefined) return { kind: 'user' };
  const copy = copySessionCustomValue(value, 1024) as AgentRunTrigger;
  if (copy?.kind === 'user' && Object.keys(copy).length === 1) return { kind: 'user' };
  if (copy?.kind === 'custom' && Object.keys(copy).length === 2 && validType(copy.type)) return { kind: 'custom', type: copy.type };
  throw new Error('Agent trigger is invalid.');
}

function validType(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z][a-zA-Z0-9:_.-]{0,127}$/u.test(value);
}

export function copyExtensionContinuation(value: unknown): ExtensionCustomTrigger | null {
  if (value === null) return null;
  const copy = copySessionCustomValue(value, 64 * 1024) as ExtensionCustomTrigger;
  if (!copy || Object.keys(copy).length !== 2 || !validType(copy.type)
    || typeof copy.content !== 'string' || !copy.content.trim() || copy.content.includes('\0')) {
    throw new Error('Extension continuation is invalid.');
  }
  return { type: copy.type, content: copy.content };
}

/** Copy bounded public result data, including plugin-editable details and usage. */
export function copyExtensionResult(value: ExtensionToolResult): ExtensionToolResult {
  const fields: Record<string, unknown> = {};
  for (const key of ['content', 'blocks', 'structuredContent', 'isError', 'details', 'usage']) {
    const property = Object.getOwnPropertyDescriptor(value, key);
    if (property && !('value' in property)) throw new Error('Extension result is invalid.');
    if (property?.value !== undefined) fields[key] = property.value;
  }
  const copy = copySessionCustomValue(fields, 5 * 1024 * 1024) as unknown as ExtensionToolResult;
  ownToolResult(copy);
  if (copy.details !== undefined) copySessionCustomValue(copy.details, 256 * 1024);
  if (copy.usage !== undefined) {
    if (!copy.usage || typeof copy.usage !== 'object' || Array.isArray(copy.usage)) throw new Error('Extension usage is invalid.');
    for (const [key, value] of Object.entries(copy.usage)) {
      if (!['inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens', 'totalTokens', 'costUsd'].includes(key)
        || typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > Number.MAX_SAFE_INTEGER
        || (key !== 'costUsd' && !Number.isSafeInteger(value))) throw new Error('Extension usage is invalid.');
    }
  }
  return copy;
}

export const EXECUTION_HOOK_NAMES = ['before:message', 'before:tool:result', 'before:turn:end', 'before:agent:settle'] as const;
export type ExecutionHookName = typeof EXECUTION_HOOK_NAMES[number];
export function isExecutionHook(event: string): event is ExecutionHookName {
  return (EXECUTION_HOOK_NAMES as readonly string[]).includes(event);
}

/** Own data only, one output field per hook; unknown authority fields fail closed. */
export function copyExecutionHookPatch(event: ExecutionHookName, value: unknown, currentResult?: ExtensionToolResult): Record<string, unknown> {
  const fail = (): never => { throw new Error('Extension execution hook result is invalid.'); };
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fail();
  const keys = Reflect.ownKeys(value);
  const allowed = event === 'before:message' ? 'content' : event === 'before:tool:result' ? 'result' : 'continuation';
  const output: Record<string, unknown> = {};
  for (const key of keys) {
    const property = Object.getOwnPropertyDescriptor(value, key);
    if (key !== allowed || !property || !('value' in property)) return fail();
    if (key === 'content') {
      if (typeof property.value !== 'string' || Buffer.byteLength(property.value) > 4 * 1024 * 1024) return fail();
      output.content = property.value;
    } else if (key === 'result') {
      if (!currentResult || !property.value || typeof property.value !== 'object' || Array.isArray(property.value)) return fail();
      const fields: Record<string, unknown> = {};
      for (const field of Reflect.ownKeys(property.value)) {
        if (typeof field !== 'string' || !['content', 'blocks', 'structuredContent', 'isError', 'details', 'usage'].includes(field)) return fail();
        const descriptor = Object.getOwnPropertyDescriptor(property.value, field);
        if (!descriptor || !('value' in descriptor)) return fail();
        if (descriptor.value !== undefined) fields[field] = descriptor.value;
      }
      const patch = copySessionCustomValue(fields, 5 * 1024 * 1024) as Partial<ExtensionToolResult>;
      const result = { ...currentResult, ...patch };
      if (patch.content !== undefined && patch.structuredContent === undefined) delete result.structuredContent;
      output.result = copyExtensionResult(result);
    } else output.continuation = copyExtensionContinuation(property.value);
  }
  return output;
}
