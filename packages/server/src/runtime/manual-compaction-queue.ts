import { randomUUID } from 'node:crypto';
import { processExtensionInput, readSideChat, type InputMessageBlock, type ManualCompactionQueue,
  type MessageContentBlock, type QueuedAgentMessage, type Session } from '@ai-harness/core';
import { resolveAgentRunPolicy } from './agent-run-policy.js';
import type { RuntimeServices } from './services.js';

const unavailable = () => Object.assign(new Error('Compaction queue is no longer available.'), { status: 409 });

/** A bounded process-local inbox owned by one exact foreground journal and checkout. */
export class ManualCompactionInbox {
  readonly id = randomUUID();
  readonly controller = new AbortController();
  private phase: ManualCompactionQueue['phase'] = 'compacting';
  private readonly rows: QueuedAgentMessage[] = [];
  private readonly registry;
  private readonly cwd;
  private readonly workspaceId;

  constructor(private readonly services: RuntimeServices, private readonly session: Session, cwd: string) {
    this.cwd = cwd;
    this.workspaceId = session.workspaceId;
    this.registry = services.agentRuntime.getSessionExtensionRegistry(session.id);
    if (!this.owns()) throw unavailable();
  }

  private owns(): boolean {
    const { services, session, cwd, workspaceId, registry } = this;
    return services.sessionManager.get(session.id) === session && session.cwd === cwd && session.workspaceId === workspaceId
      && readSideChat(session) === undefined && !session.parentAgentId && session.metadata?.subagent !== true
      && services.agentRuntime.getSessionExtensionRegistry(session.id) === registry;
  }

  async authorize(cwd: unknown): Promise<void> {
    if (cwd !== this.cwd || !this.owns() || await this.services.workspaceManager.resolve(this.cwd, { kind: 'directory' }) !== this.cwd
      || !await this.services.trustManager.isTrusted(this.cwd) || !this.owns()) throw unavailable();
  }

  snapshot(): ManualCompactionQueue | undefined {
    if (!this.owns() || this.phase === 'recall' && !this.rows.length) return undefined;
    return { id: this.id, phase: this.phase, rows: this.rows.map(({ id, content }) => ({ id, content: content.slice(0, 300) })) };
  }

  publish(): void {
    if (this.services.sessionManager.get(this.session.id) === this.session) {
      this.services.agentRuntime.publishSessionEvent(this.session.id, 'compaction.queue', this.snapshot() ?? null);
    }
  }

  park(content: string, blocks?: MessageContentBlock[]): void {
    if (!this.owns() || this.phase !== 'compacting' || /^[!/]/u.test(content)) throw unavailable();
    const row: QueuedAgentMessage = { id: randomUUID(), kind: 'steer', createdAt: new Date().toISOString(),
      content: this.services.redactText(content), ...(blocks?.length ? { blocks: this.services.redactJson(blocks) } : {}) };
    if (this.rows.length >= 100 || Buffer.byteLength(JSON.stringify([...this.rows, row])) > 9_200_000) {
      throw Object.assign(new Error('Compaction queue is full.'), { status: 409 });
    }
    this.rows.push(row);
    this.publish();
  }

  recall(id: string): QueuedAgentMessage {
    if (!this.owns() || this.phase === 'delivering') throw unavailable();
    const index = this.rows.findIndex(row => row.id === id);
    if (index < 0) throw unavailable();
    const [row] = this.rows.splice(index, 1);
    this.publish();
    return row!;
  }

  stop(): void {
    if (!this.owns() || this.phase !== 'compacting') throw unavailable();
    this.phase = 'stopping';
    this.controller.abort();
    this.publish();
  }

  /** Called after physical compaction settlement, regardless of its result. */
  async deliver(provider: string | undefined, validate: (content: unknown, blocks: unknown) => Pick<QueuedAgentMessage, 'content' | 'blocks'>): Promise<void> {
    const { services, session, cwd, workspaceId, registry } = this;
    const runtime = services.agentRuntime;
    let release: (() => void) | undefined;
    try {
      if (!this.rows.length || !this.owns()) return;
      this.phase = 'delivering';
      this.publish();
      release = runtime.reserveManualCompaction(session);
      if (!release) throw unavailable();
      const sameTree = runtime.captureTreeEpoch(session);
      const expectedActiveLeafId = session.activeLeafId ?? null, expectedTreeRevision = runtime.sessionTreeRevision(session);
      if (expectedTreeRevision === null) throw unavailable();
      const current = async () => {
        await this.authorize(cwd);
        if (!sameTree() || (session.activeLeafId ?? null) !== expectedActiveLeafId || runtime.sessionTreeRevision(session) !== expectedTreeRevision) throw unavailable();
      };
      await current();
      const policy = await resolveAgentRunPolicy(services, session, { cwd, workspaceId, projectTrusted: true, registry, provider });
      const accepted: QueuedAgentMessage[] = [];
      const signal = runtime.captureSessionExtensionLease(session, registry) ?? new AbortController().signal;
      for (const row of [...this.rows]) {
        await current();
        const processed = await processExtensionInput(registry, { sessionId: session.id, cwd, source: 'server', signal,
          ...(accepted.length ? { delivery: 'steer' as const } : {}),
          input: { content: row.content, ...(row.blocks ? { blocks: row.blocks as InputMessageBlock[] } : {}) },
          context: { sessionManager: services.sessionManager, currentSessionId: session.id, cwd,
            notify: (message, level = 'info') => runtime.publishSessionEvent(session.id, 'notice', { message, level }) },
        }, async () => { await current(); return true; });
        if (processed.status === 'handled') this.rows.splice(this.rows.indexOf(row), 1);
        else accepted.push({ ...row, ...validate(processed.input.content, processed.input.blocks) });
      }
      await current();
      release(); release = undefined;
      const [first, ...rest] = accepted;
      if (first) await runtime.start({ ...policy, sessionId: session.id, cwd, input: first.content, blocks: first.blocks,
        expectedActiveLeafId, expectedTreeRevision }, rest);
      this.rows.length = 0;
    } catch {
      if (this.owns()) runtime.publishSessionEvent(session.id, 'notice', { level: 'warning', message: 'Queued prompts could not be delivered. Recall them to try again.' });
    } finally {
      release?.();
      this.phase = 'recall';
      this.publish();
    }
  }
}
