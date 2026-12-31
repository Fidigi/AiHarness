import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import type { ChatOptions, ChatResponse } from './index.js';
import type { Message } from '../types/index.js';
import type { MessageEntry } from '../sessions/session-manager.js';
import { AgentAbortError } from '../agent/agent-errors.js';
import { ProviderRequestContextError } from '../agent/provider-request-estimate.js';
import { copilotOpaqueReplayKey, type ProviderOAuthCredential } from './credentials.js';

const MAX_OPAQUE_BYTES = 64 * 1024;
const MAX_HISTORY_BYTES = 1024 * 1024;
const FIELD = 'copilotOpaqueReplay';
type Row = Pick<Message, 'id' | 'role' | 'provider' | 'api' | 'model' | 'parentMessageId' | 'content' | 'blocks' | 'toolCalls' | 'metadata'>;
type Publication = (sessionId: string, row: Row) => string | undefined;
export const copilotOpaqueCapsules = new WeakMap<Row, string>();
export const copilotOpaqueJournal = Symbol('copilotOpaqueJournal');
export const copilotOpaqueReply = new WeakMap<ChatResponse, Publication>();
export const copilotOpaquePublication = new WeakMap<Omit<Message, 'id' | 'timestamp'>, Publication>();

function isOwned(row: Row, model = row.model): boolean {
  return row.role === 'assistant' && row.provider === 'github-copilot' && row.api === 'openai-completions'
    && !!model && row.model === model && !row.metadata?.outputError;
}
function validEnvelope(value: unknown): value is string {
  // 12-byte nonce, 16-byte GCM tag, and a nonempty payload, Base64URL encoded.
  return typeof value === 'string' && value.length >= 39 && value.length <= Math.ceil((28 + MAX_OPAQUE_BYTES) * 4 / 3)
    && /^[A-Za-z0-9_-]+$/u.test(value);
}

/** A journal-only property. It never becomes an enumerable SessionEntry or Message field. */
export function readCopilotOpaqueRow(row: MessageEntry): void {
  const encoded = (row as MessageEntry & { [FIELD]?: unknown })[FIELD];
  delete (row as MessageEntry & { [FIELD]?: unknown })[FIELD];
  if (isOwned(row) && validEnvelope(encoded)) copilotOpaqueCapsules.set(row, encoded);
}
export function writeCopilotOpaqueRow(row: MessageEntry, maxBytes: number, existing?: Record<string, unknown>): string {
  const encoded = isOwned(row) ? copilotOpaqueCapsules.get(row) ?? existing?.[FIELD] : undefined;
  if (validEnvelope(encoded)) {
    const line = JSON.stringify({ ...row, [FIELD]: encoded });
    if (Buffer.byteLength(line) <= maxBytes) return line;
  }
  return JSON.stringify(row);
}

const binding = (row: Row) => JSON.stringify([row.id, row.parentMessageId, row.model, row.content, row.blocks, row.toolCalls]);
function seal(key: Buffer, aad: Buffer, value: string): string {
  const nonce = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key, nonce).setAAD(aad);
  return Buffer.concat([nonce, cipher.update(value, 'utf8'), cipher.final(), cipher.getAuthTag()]).toString('base64url');
}
function unseal(key: Buffer, aad: Buffer, encoded: string): string | undefined {
  try {
    const bytes = Buffer.from(encoded, 'base64url');
    if (bytes.length <= 28 || bytes.length > 28 + MAX_OPAQUE_BYTES) return undefined;
    const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12)).setAAD(aad).setAuthTag(bytes.subarray(-16));
    return Buffer.concat([decipher.update(bytes.subarray(12, -16)), decipher.final()]).toString('utf8');
  } catch { return undefined; } // A stale local grant, modified row or unreadable capsule grants no replay.
}

export interface CopilotOpaqueStage {
  owner: object; sessionId: string; model: string; rows: readonly MessageEntry[];
  check(): void;
  charge(framing: string): void;
  allows(value: string): boolean;
}
export const copilotOpaqueStages = new WeakMap<ChatOptions, CopilotOpaqueStage>();
export const copilotOpaqueOwners = new WeakSet<object>();

/** Only called by the exact Copilot C facade with its account-admitted route and credential. */
export function prepareCopilotOpaque(owner: object, options: ChatOptions | undefined, credential: ProviderOAuthCredential, route: string, model: string) {
  const stage = options && copilotOpaqueStages.get(options);
  if (!stage || stage.owner !== owner || stage.model !== model) return undefined;
  const key = copilotOpaqueReplayKey(credential, stage.sessionId);
  if (!key) return undefined;
  stage.check();
  const bearer = `Bearer ${credential.accessToken}`, rows = new Map(stage.rows.map((row, index) => [row.id, { row, index }]));
  const aad = (identity: string) => Buffer.from(JSON.stringify([route, identity]));
  const pending = new Map<Record<string, unknown>, { value: string; part: string }>();
  let forwarded: string[] = [], bytes = 0, lastIndex = -1, reordered = false, dispatched = false, admittedModel = false, latest: string | undefined;
  return {
    forward(message: Message, wire: Record<string, unknown>) {
      if (wire.reasoning_details !== undefined || !isOwned(message, model)) return;
      const origin = rows.get(message.id), encoded = origin && copilotOpaqueCapsules.get(origin.row);
      if (!encoded || !origin || !isOwned(origin.row, model)) return;
      const identity = binding(message);
      if (identity !== binding(origin.row)) return;
      const value = unseal(key, aad(identity), encoded);
      if (!value || !stage.allows(value)) return;
      if (origin.index <= lastIndex) { reordered = true; return; }
      lastIndex = origin.index;
      const part = JSON.stringify({ reasoning_opaque: value });
      bytes += Buffer.byteLength(part);
      if (bytes > MAX_HISTORY_BYTES) throw new ProviderRequestContextError('overflow');
      pending.set(wire, { value, part });
    },
    body(original: Record<string, unknown>, projected: Record<string, unknown>) {
      admittedModel = projected.model === model;
      if (!admittedModel || reordered || !pending.size || !Array.isArray(original.messages) || !Array.isArray(projected.messages)
        || JSON.stringify(original.messages) !== JSON.stringify(projected.messages)) return projected;
      const framing: string[] = [];
      const messages = projected.messages.map((row, i) => {
        const match = pending.get((original.messages as Record<string, unknown>[])[i]);
        if (!match) return row;
        forwarded.push(match.value); framing.push(match.part);
        return { ...row, reasoning_opaque: match.value };
      });
      if (framing.length) stage.charge(framing.join('\n'));
      return { ...projected, messages };
    },
    headers(headers: RequestInit['headers']) {
      stage.check();
      dispatched = copilotOpaqueReplayKey(credential, stage.sessionId)?.equals(key) === true && new Headers(headers).get('authorization') === bearer;
      if (forwarded.length && (!dispatched || forwarded.some(value => !stage.allows(value)))) throw new AgentAbortError();
    },
    accept(value: unknown) {
      if (typeof value !== 'string' || value.length === 0) return;
      latest = Buffer.byteLength(value) <= MAX_OPAQUE_BYTES && value === Buffer.from(value).toString('utf8') && stage.allows(value) ? value : undefined;
    },
    publish(reply: ChatResponse) {
      const value = latest;
      if (!admittedModel || !dispatched || !value || reply.stopReason === 'length'
        || reply.blocks?.some(block => block.type === 'reasoning' && block.thinkingSignature?.startsWith('['))) return;
      copilotOpaqueReply.set(reply, (sessionId, row) => {
        if (sessionId !== stage.sessionId || !isOwned(row, model) || !copilotOpaqueReplayKey(credential, sessionId)?.equals(key)) return undefined;
        try { stage.check(); } catch { return undefined; }
        return seal(key, aad(binding(row)), value);
      });
    },
  };
}
