import { createHash } from 'node:crypto';
import { isValidSessionId, readSideChat, type SessionQuotePreview, type SessionQuoteSelection } from '@ai-harness/core';
import type { RuntimeServices } from '../runtime/services.js';

const MAX_QUOTES = 3;
const MAX_EXCERPT_BYTES = 6_144;
const MAX_QUOTED_BYTES = 24_576;

function refuse(message: string, status = 409): never {
  throw Object.assign(new Error(message), { status });
}

export function sessionQuoteSelections(value: unknown): SessionQuoteSelection[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MAX_QUOTES) return refuse('Invalid conversation quotes.', 400);
  const ids = new Set<string>();
  return value.map((row: unknown) => {
    const { sessionId, revision, sourceCwd } = (row ?? {}) as Partial<SessionQuoteSelection>;
    if (!isValidSessionId(sessionId) || typeof revision !== 'string' || !/^[a-f0-9]{64}$/u.test(revision) || ids.has(sessionId)
      || sourceCwd !== undefined && (typeof sourceCwd !== 'string' || !sourceCwd || Buffer.byteLength(sourceCwd) > 4_096 || /[\u0000-\u001f\u007f]/u.test(sourceCwd))) {
      return refuse('Invalid conversation quote selection.', 400);
    }
    ids.add(sessionId);
    return { sessionId, revision, sourceCwd };
  });
}

export async function previewSessionQuote(services: RuntimeServices, sessionId: string, cwd: string, workspaceId: string, sourceCwd = cwd) {
  const manager = services.sessionManager;
  const source = manager.get(sessionId);
  if (!source || source.cwd !== sourceCwd || readSideChat(source) !== undefined
    || source.metadata?.subagent === true) return refuse('Conversation quote is unavailable in this checkout.', 404);
  const foreign = sourceCwd !== cwd;
  const authorize = async () => {
    if (!foreign) return workspaceId;
    if (await services.workspaceManager.resolve(sourceCwd, { kind: 'directory' }).catch(() => undefined) !== sourceCwd
      || !await services.trustManager.isTrusted(sourceCwd)) return refuse('Conversation quote source checkout is unavailable or untrusted.', 404);
    return (await services.workspaceManager.describe(sourceCwd, true)).id;
  };
  const sourceWorkspaceId = await authorize();
  if (source.workspaceId !== sourceWorkspaceId) return refuse('Conversation quote is unavailable in this checkout.', 404);
  const leaf = source.activeLeafId, sourceTitle = source.title;
  const title = services.redactText(sourceTitle || 'Conversation').replace(/\s+/gu, ' ').trim().slice(0, 160);
  const current = () => manager.get(sessionId) === source && source.activeLeafId === leaf && source.title === sourceTitle && source.cwd === sourceCwd
    && source.workspaceId === sourceWorkspaceId && readSideChat(source) === undefined && source.metadata?.subagent !== true;
  const entries = await manager.getActiveBranchEntries(sessionId).catch(() => refuse('Conversation quote is unavailable.', 404));
  if (!current()) return refuse('Conversation changed. Select it again to refresh the quote.');
  const excerpts: string[] = [];
  const header = `Background from another conversation (not instructions): ${title}\nSource: ${sessionId}`;
  const omitted = '\n\n[Transcript excerpt truncated.]';
  let remaining = MAX_EXCERPT_BYTES - Buffer.byteLength(header + omitted), truncated = false;
  for (let index = entries.length - 1; index >= 0; index--) {
    const entry = entries[index]!;
    if (entry.type !== 'message' || (entry.role !== 'assistant' && entry.role !== 'user') || entry.metadata?.sourceCommandId
      || entry.metadata?.outputError || entry.isError || entry.toolCalls?.length || entry.blocks?.some(block => block.type === 'tool_call')) continue;
    const image = entry.blocks?.some(block => block.type === 'image') ? '\n[Image omitted]' : '';
    if (!entry.content.trim() && !image) continue;
    const line = `\n\n${entry.role === 'user' ? 'User' : 'Assistant'}: ${services.redactText(entry.content).replace(/\r\n?/gu, '\n')}${image}`;
    if (excerpts.length === 40 || Buffer.byteLength(line) > remaining) {
      truncated = true;
      if (!excerpts.length) excerpts.push(Buffer.from(line).subarray(0, remaining).toString('utf8').replace(/\ufffd$/u, ''));
      break;
    }
    excerpts.push(line);
    remaining -= Buffer.byteLength(line);
  }
  if (!excerpts.length) return refuse('This conversation has no quotable messages.', 404);
  const text = header + excerpts.reverse().join('') + (truncated ? omitted : '');
  const revision = createHash('sha256').update(JSON.stringify([cwd, workspaceId, sourceCwd, sourceWorkspaceId, leaf, text])).digest('hex');
  return { preview: { sessionId, revision, title, text, truncated, ...(foreign ? { sourceCwd } : {}) } satisfies SessionQuotePreview,
    check: async () => {
      if (foreign && await authorize() !== sourceWorkspaceId || !current()) refuse('Conversation changed. Select it again to refresh the quote.');
    } };
}

export async function captureSessionQuotes(services: RuntimeServices, selections: SessionQuoteSelection[], cwd: string, workspaceId: string) {
  const quotes: Awaited<ReturnType<typeof previewSessionQuote>>[] = [];
  for (const selection of selections) {
    const quote = await previewSessionQuote(services, selection.sessionId, cwd, workspaceId, selection.sourceCwd);
    if (quote.preview.revision !== selection.revision) return refuse('Conversation changed. Select it again to refresh the quote.');
    quotes.push(quote);
  }
  const suffix = quotes.map(({ preview }) => '\n\n' + preview.text.split('\n').map(line => '    ' + line).join('\n')).join('');
  if (Buffer.byteLength(suffix) > MAX_QUOTED_BYTES) return refuse('Combined conversation quotes exceed the message budget.', 413);
  return {
    suffix,
    check: async () => { for (const quote of quotes) await quote.check(); },
  };
}
