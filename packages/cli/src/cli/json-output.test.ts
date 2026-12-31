import { describe, expect, it } from 'vitest';
import { CredentialRedactor } from '@ai-harness/core';
import {
  JsonEventStream,
  reserveProcessStdoutForJsonLines,
  toJsonProtocolMessage,
} from './json-output.js';

describe('JSON process output', () => {
  it('keeps stdout JSON-only and redacts fragmented accidental stdout/stderr writes', async () => {
    const originalStdout = process.stdout.write;
    const originalStderr = process.stderr.write;
    const stdout: string[] = [];
    const stderr: string[] = [];
    const capture = (target: string[]) => ((
      chunk: string | Uint8Array,
      encodingOrCallback?: BufferEncoding | ((error?: Error | null) => void),
      callback?: (error?: Error | null) => void,
    ) => {
      target.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString());
      const completed = typeof encodingOrCallback === 'function' ? encodingOrCallback : callback;
      completed?.(null);
      return true;
    }) as typeof process.stdout.write;
    process.stdout.write = capture(stdout);
    process.stderr.write = capture(stderr);
    const redactor = new CredentialRedactor(['fragmented-secret']);
    const output = reserveProcessStdoutForJsonLines(
      () => redactor.createStream(),
      value => redactor.redact(value),
    );
    try {
      process.stdout.write('extension fragmented-');
      process.stdout.write('secret\n');
      process.stderr.write('diagnostic fragmented-');
      process.stderr.write('secret\n');
      await output.write({ type: 'safe' });
      await output.flush();
    } finally {
      output.restore();
      process.stdout.write = originalStdout;
      process.stderr.write = originalStderr;
    }

    expect(stdout.join('')).toBe('{"type":"safe"}\n');
    expect(stderr.join('')).not.toContain('fragmented-secret');
    expect(stderr.join('')).toBe('extension [REDACTED]\ndiagnostic [REDACTED]\n');
  });
});

describe('JsonEventStream', () => {
  it('replays recorded APIs without retroactively binding legacy history to the current provider dialect', () => {
    const message = { id: 'api', role: 'assistant' as const, content: 'reply', timestamp: new Date(0), provider: 'mistral' };
    expect(toJsonProtocolMessage({ ...message, api: 'mistral-conversations' })).toMatchObject({ api: 'mistral-conversations' });
    // Preserve the old compatibility projection, not a new claim about the historical wire.
    expect(toJsonProtocolMessage(message)).toMatchObject({ api: 'openai-completions' });
    expect(toJsonProtocolMessage({ ...message, metadata: { providerThinkingLevel: 'low' } })).toMatchObject({ providerThinkingLevel: 'low' });
    const finished = { ...message, api: 'openai-completions', metadata: { rawStopReason: 'stop.VENDOR_CODE_9' } };
    expect(toJsonProtocolMessage(finished)).toMatchObject({ rawStopReason: 'stop.VENDOR_CODE_9', stopReason: 'stop' });
    expect(toJsonProtocolMessage({ ...finished, api: 'anthropic-messages' })).not.toHaveProperty('rawStopReason');
    expect(toJsonProtocolMessage({ ...finished, metadata: { rawStopReason: 'stop.private note' } })).not.toHaveProperty('rawStopReason');
    expect(toJsonProtocolMessage({ ...message, provider: 'openai-codex', api: 'openai-codex-responses',
      metadata: { providerThinkingLevel: 'none' } })).toMatchObject({ providerThinkingLevel: 'none' });
    for (const metadata of [{ thinkingLevel: 'high' }, { providerThinkingLevel: 'PRIVATE-invalid' }, { providerThinkingLevel: { value: 'high' } }]) {
      expect(toJsonProtocolMessage({ ...message, metadata })).not.toHaveProperty('providerThinkingLevel');
    }
  });

  it('projects normalized persisted usage with shared model pricing', () => {
    expect(toJsonProtocolMessage({
      id: 'assistant-1',
      role: 'assistant',
      content: 'Done',
      timestamp: new Date(0),
      provider: 'openai',
      model: 'o3',
      usage: {
        inputTokens: 1_000_000,
        outputTokens: 500_000,
        cacheReadTokens: 200_000,
        totalTokens: 1_700_000,
      },
    })).toMatchObject({
      usage: {
        input: 1_000_000,
        output: 500_000,
        cacheRead: 200_000,
        totalTokens: 1_700_000,
        cost: { input: 2, output: 4, cacheRead: 0.1, total: 6.1 },
      },
    });
  });

  for (const content of ['', 'Partial']) it(`retains length completion evidence for live and persisted ${content ? 'partial' : 'empty'} messages`, async () => {
    const records: Array<Record<string, unknown>> = [];
    const stream = new JsonEventStream(record => { records.push(record); });
    await stream.startAgent('inspect', undefined);
    await stream.startTurn();
    await stream.startAssistant('local', 'fixture');
    await stream.textDelta(content);
    await stream.finishAssistant({ content, stopReason: 'length',
      usage: { promptTokens: 7, completionTokens: 3, totalTokens: 10 } });
    await stream.endAgent();
    const message = records.find(record => record.type === 'message_end'
      && (record.message as { role: string }).role === 'assistant')!.message;
    expect(message).toMatchObject({ stopReason: 'length', usage: { totalTokens: 10 } });
    expect(records.find(record => record.type === 'turn_end')).toMatchObject({ message });
    expect(records.find(record => record.type === 'agent_end')).toMatchObject({ messages: expect.arrayContaining([message]) });
    expect(toJsonProtocolMessage({ id: 'partial', role: 'assistant', content,
      timestamp: new Date(0), metadata: { stopReason: 'length' } })).toMatchObject({ stopReason: 'length' });
    expect(toJsonProtocolMessage({ id: 'failed', role: 'assistant', content, isError: true,
      timestamp: new Date(0), metadata: { stopReason: 'length' } })).toMatchObject({ stopReason: 'error' });
  });

  it('keeps persisted failed prefixes distinct from error text and successful replies', () => {
    const message = { id: 'prefix', role: 'assistant' as const, content: 'Préfixe 漢字 👩🏽‍💻',
      timestamp: new Date(0), blocks: [{ type: 'text' as const, text: 'Préfixe 漢字 👩🏽‍💻' }] };
    expect(toJsonProtocolMessage({ ...message, metadata: { outputError: 'Streaming failed.' } })).toMatchObject({
      content: message.blocks, stopReason: 'error', errorMessage: 'Streaming failed.',
    });
    expect(toJsonProtocolMessage({ ...message, isError: true })).toMatchObject({
      stopReason: 'error', errorMessage: message.content,
    });
    expect(toJsonProtocolMessage({ ...message, metadata: { outputError: { untrusted: true } } })).toMatchObject({
      stopReason: 'stop',
    });
  });

  it('does not mistake ordinary text or tool-result truncation for a model output limit', async () => {
    const records: Array<Record<string, unknown>> = [];
    const stream = new JsonEventStream(record => { records.push(record); });
    await stream.startAgent('inspect', undefined);
    await stream.startTurn();
    await stream.startAssistant('local', 'fixture');
    await stream.finishAssistant({ content: 'length', toolCalls: [{ id: 'c', name: 'read', input: {} }] });
    expect(records.at(-1)).toMatchObject({ message: { stopReason: 'toolUse' } });
    expect(toJsonProtocolMessage({ id: 'normal', role: 'assistant', content: 'length',
      timestamp: new Date(0), metadata: { truncated: true } })).toMatchObject({ stopReason: 'stop' });
  });

  it('does not invent zero prices for unknown models', () => {
    const message = toJsonProtocolMessage({
      id: 'assistant-unknown',
      role: 'assistant',
      content: 'Done',
      timestamp: new Date(0),
      provider: 'custom',
      model: 'unknown-model',
      usage: { inputTokens: 10, outputTokens: 2, totalTokens: 12 },
    });

    expect(message.usage).toMatchObject({ input: 10, output: 2, totalTokens: 12 });
    expect((message.usage as Record<string, unknown>).cost).toBeUndefined();
  });

  it('encodes streaming assistant and tool lifecycle events without cumulative partials', () => {
    const records: Array<Record<string, unknown>> = [];
    const stream = new JsonEventStream(record => { records.push(record); });
    stream.sessionHeader({ id: 'session-1', createdAt: new Date('2026-01-02T03:04:05.000Z') }, '/workspace');
    stream.startAgent('inspect', [{ type: 'text', text: 'inspect' }]);
    stream.startTurn();
    stream.startAssistant('openai', 'gpt-test');
    stream.reasoningDelta('check');
    stream.textDelta('done');
    stream.finishAssistant({
      content: 'done',
      reasoning: 'check',
      model: 'gpt-test',
      toolCalls: [{ id: 'call-1', name: 'read', input: { path: 'README.md' } }],
      usage: { promptTokens: 10, completionTokens: 4, totalTokens: 14, costUsd: 0.01 },
    });
    const result = {
      call: { id: 'call-1', name: 'read', input: { path: 'README.md' } },
      content: 'contents',
      isError: false,
      durationMs: 5,
      truncated: false,
    };
    stream.toolExecutionStart(result.call);
    stream.toolExecutionUpdate(result.call, 'partial');
    stream.toolExecutionEnd(result);
    stream.endTurn();
    stream.endAgent();

    expect(records[0]).toEqual({
      type: 'session',
      version: 3,
      id: 'session-1',
      timestamp: '2026-01-02T03:04:05.000Z',
      cwd: '/workspace',
    });
    expect(records.slice(1, 5).map(record => record.type)).toEqual([
      'agent_start', 'turn_start', 'message_start', 'message_end',
    ]);
    expect(records).toContainEqual(expect.objectContaining({
      type: 'message_update',
      assistantMessageEvent: {
        type: 'toolcall_start',
        contentIndex: 2,
        id: 'call-1',
        toolName: 'read',
      },
    }));
    expect(records).toContainEqual(expect.objectContaining({
      type: 'tool_execution_update',
      toolCallId: 'call-1',
      partialResult: { content: [{ type: 'text', text: 'partial' }], details: {} },
    }));
    expect(records).toContainEqual(expect.objectContaining({
      type: 'tool_execution_end',
      toolCallId: 'call-1',
      isError: false,
    }));
    const updates = records.filter(record => record.type === 'message_update');
    expect(updates.every(record => !('message' in record))).toBe(true);
    expect(updates.every(record => !('partial' in (record.assistantMessageEvent as object)))).toBe(true);
    expect(records.at(-2)).toMatchObject({ type: 'agent_end', willRetry: false });
    expect(records.at(-1)).toEqual({ type: 'agent_settled' });
    expect(() => records.map(record => JSON.stringify(record))).not.toThrow();
  });

  it('encodes retry and compaction lifecycle records', () => {
    const records: Array<Record<string, unknown>> = [];
    const stream = new JsonEventStream(record => { records.push(record); });
    stream.retryStart(1, 3, 500, new Error('overloaded'));
    stream.retryEnd(true, 2);
    stream.summarizationRetryScheduled(1, 3, 2_000, new Error('terminated'));
    stream.summarizationRetryAttemptStart('compaction', 'threshold');
    stream.summarizationRetryFinished();
    stream.compactionStart('threshold');
    stream.compactionEnd('threshold', {
      result: { summary: 'Context', firstKeptEntryId: 'entry-2' },
    });

    expect(records).toEqual([
      {
        type: 'auto_retry_start', attempt: 1, maxAttempts: 3, delayMs: 500,
        errorMessage: 'overloaded',
      },
      { type: 'auto_retry_end', success: true, attempt: 2 },
      {
        type: 'summarization_retry_scheduled', attempt: 1, maxAttempts: 3, delayMs: 2_000,
        errorMessage: 'terminated',
      },
      { type: 'summarization_retry_attempt_start', source: 'compaction', reason: 'threshold' },
      { type: 'summarization_retry_finished' },
      { type: 'compaction_start', reason: 'threshold' },
      {
        type: 'compaction_end', reason: 'threshold',
        result: { summary: 'Context', firstKeptEntryId: 'entry-2' },
        aborted: false, willRetry: false,
      },
    ]);
  });

  it('redacts untrusted provider failures in every error lifecycle record', () => {
    const records: Array<Record<string, unknown>> = [];
    const redact = (value: string): string => value.replaceAll('runtime-secret', '[REDACTED]');
    const stream = new JsonEventStream(record => { records.push(record); }, redact);
    stream.startAgent('fail', undefined);
    stream.startTurn();
    stream.startAssistant('extension', 'model');
    stream.finishAssistantError(new Error('remote runtime-secret'));
    stream.retryStart(1, 2, 5, new Error('retry runtime-secret'));
    stream.retryEnd(false, 1, new Error('final runtime-secret'));
    stream.summarizationRetryScheduled(1, 2, 5, new Error('summary runtime-secret'));
    stream.compactionEnd('manual', { error: new Error('compact runtime-secret') });

    const serialized = JSON.stringify(records);
    expect(serialized).not.toContain('runtime-secret');
    expect(serialized).toContain('[REDACTED]');
  });

  it('closes a failed assistant response and settles the run', () => {
    const records: Array<Record<string, unknown>> = [];
    const stream = new JsonEventStream(record => { records.push(record); });
    stream.startAgent('fail', undefined);
    stream.startTurn();
    stream.startAssistant('mock', 'mock-model');
    stream.textDelta('partial');
    stream.finishAssistantError(new Error('provider failed'));
    stream.failAgent(new Error('provider failed'));

    const assistantEnd = records.find(record => record.type === 'message_end'
      && (record.message as { role?: string } | undefined)?.role === 'assistant');
    expect(assistantEnd).toMatchObject({
      message: {
        role: 'assistant',
        stopReason: 'error',
        errorMessage: 'provider failed',
      },
    });
    expect(records.at(-1)).toEqual({ type: 'agent_settled' });
  });
});
