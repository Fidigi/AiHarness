import { calculatePublishedModelCost, getPublishedModelMetadata } from '@ai-harness/core';
import type {
  ChatResponse,
  Message,
  MessageContentBlock,
  ToolCall,
  ToolExecutionResult,
  TokenUsage,
  CredentialRedactionStream,
  CodemodeProgress,
  ToolProgressSnapshot,
} from '@ai-harness/core';

function finishDiagnostic(value: unknown): { rawStopReason?: string } {
  return typeof value === 'string' && /^(?:stop|end|length|tool_calls|function_call)(?:\.[A-Za-z0-9][A-Za-z0-9._-]{0,63})?(?![\s\S])/u.test(value)
    ? { rawStopReason: value } : {};
}

function providerEffort(value: unknown): string | undefined {
  return typeof value === 'string' && ['none', 'low', 'medium', 'high', 'xhigh', 'max'].includes(value) ? value : undefined;
}

interface JsonRecord {
  type: string;
  [key: string]: unknown;
}

export interface JsonUsage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  reasoning?: number;
  totalTokens: number;
  cost?: {
    input?: number;
    output?: number;
    cacheRead?: number;
    cacheWrite?: number;
    total?: number;
  };
}

type JsonMessage = Record<string, unknown> & { role: string; timestamp: number };

interface AssistantState {
  timestamp: number;
  provider: string;
  model?: string;
  text: string;
  reasoning: string;
  textIndex?: number;
  reasoningIndex?: number;
  nextContentIndex: number;
}

const EMPTY_USAGE: JsonUsage = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
};

function pricedUsage(
  tokens: Omit<JsonUsage, 'cost'>,
  costUsd: number | undefined,
  provider: string | undefined,
  model: string | undefined,
): JsonUsage {
  const pricing = provider && model ? getPublishedModelMetadata(provider, model)?.pricing : undefined;
  const calculatedTotal = provider && model
    ? calculatePublishedModelCost(provider, model, {
      inputTokens: tokens.input,
      outputTokens: tokens.output,
      cacheReadTokens: tokens.cacheRead,
      cacheWriteTokens: tokens.cacheWrite,
    })
    : undefined;
  const cost = {
    ...(pricing?.inputPerMillion === undefined ? {} : { input: tokens.input * pricing.inputPerMillion / 1_000_000 }),
    ...(pricing?.outputPerMillion === undefined ? {} : { output: tokens.output * pricing.outputPerMillion / 1_000_000 }),
    ...(pricing?.cacheReadPerMillion === undefined ? {} : { cacheRead: tokens.cacheRead * pricing.cacheReadPerMillion / 1_000_000 }),
    ...(pricing?.cacheWritePerMillion === undefined ? {} : { cacheWrite: tokens.cacheWrite * pricing.cacheWritePerMillion / 1_000_000 }),
    ...(costUsd === undefined && calculatedTotal === undefined ? {} : { total: costUsd ?? calculatedTotal }),
  };
  return {
    ...tokens,
    ...(Object.keys(cost).length ? { cost } : {}),
  };
}

function usageOf(
  usage: ChatResponse['usage'],
  provider?: string,
  model?: string,
): JsonUsage {
  if (!usage) return structuredClone(EMPTY_USAGE);
  return pricedUsage({
    input: usage.promptTokens,
    output: usage.completionTokens,
    ...(usage.reasoningTokens === undefined ? {} : { reasoning: usage.reasoningTokens }),
    cacheRead: usage.cacheReadTokens ?? 0,
    cacheWrite: usage.cacheWriteTokens ?? 0,
    totalTokens: usage.totalTokens,
  }, usage.costUsd, provider, model);
}

function providerApi(provider: string): string {
  switch (provider.toLowerCase()) {
    case 'anthropic': return 'anthropic-messages';
    case 'google': case 'vertex': return 'google-generative-ai';
    case 'bedrock': return 'bedrock-converse-stream';
    default: return 'openai-completions';
  }
}

function toolArguments(input: unknown): Record<string, unknown> {
  return input !== null && typeof input === 'object' && !Array.isArray(input)
    ? input as Record<string, unknown>
    : { value: input };
}

function toolCallBlock(call: ToolCall): Record<string, unknown> {
  return {
    type: 'toolCall',
    id: call.id,
    name: call.name,
    arguments: toolArguments(call.input),
  };
}

function imageContent(block: Extract<MessageContentBlock, { type: 'image' }>): Record<string, unknown> | undefined {
  const match = block.url.match(/^data:([^;,]+);base64,(.+)$/s);
  if (!match) return undefined;
  return { type: 'image', data: match[2], mimeType: match[1] };
}

function userMessage(
  content: string,
  blocks: MessageContentBlock[] | undefined,
  timestamp = Date.now(),
): JsonMessage {
  const richContent = (blocks ?? []).flatMap(block => {
    if (block.type === 'text') return [{ type: 'text', text: block.text }];
    if (block.type === 'image') {
      const image = imageContent(block);
      return image ? [image] : [];
    }
    return [];
  });
  return {
    role: 'user',
    content: richContent.some(block => block.type === 'image')
      ? richContent
      : content,
    timestamp,
  };
}

export function toJsonProtocolUsage(
  usage: TokenUsage | undefined,
  provider?: string,
  model?: string,
): JsonUsage {
  if (!usage) return structuredClone(EMPTY_USAGE);
  return pricedUsage({
    input: usage.inputTokens ?? 0,
    output: usage.outputTokens ?? 0,
    ...(usage.reasoningTokens === undefined ? {} : { reasoning: usage.reasoningTokens }),
    cacheRead: usage.cacheReadTokens ?? 0,
    cacheWrite: usage.cacheWriteTokens ?? 0,
    totalTokens: usage.totalTokens ?? (usage.inputTokens ?? 0) + (usage.outputTokens ?? 0)
      + (usage.cacheReadTokens ?? 0) + (usage.cacheWriteTokens ?? 0),
  }, usage.costUsd, provider, model);
}

function persistedUsage(message: Message): JsonUsage {
  return toJsonProtocolUsage(message.usage, message.provider, message.model);
}

/** Translate a persisted Core message to the JSONL AgentMessage wire union. */
export function toJsonProtocolMessage(message: Message): JsonMessage {
  const timestamp = message.timestamp.getTime();
  if (message.role === 'user') return userMessage(message.content, message.blocks, timestamp);
  if (message.role === 'assistant') {
    const content = (message.blocks ?? []).flatMap(block => {
      if (block.type === 'text') return [{ type: 'text', text: block.text }];
      if (block.type === 'reasoning') return [{ type: 'thinking', thinking: block.text }];
      if (block.type === 'tool_call') return [toolCallBlock({ id: block.id, name: block.name, input: block.input })];
      return [];
    });
    if (content.length === 0 && message.content) content.push({ type: 'text', text: message.content });
    const outputError = typeof message.metadata?.outputError === 'string' ? message.metadata.outputError : undefined;
    const failed = message.isError || outputError !== undefined;
    const effort = providerEffort(message.metadata?.providerThinkingLevel);
    return {
      role: 'assistant',
      content,
      api: message.api ?? providerApi(message.provider ?? 'unknown'),
      provider: message.provider ?? 'unknown',
      model: message.model ?? 'unknown',
      ...(effort ? { providerThinkingLevel: effort } : {}),
      ...finishDiagnostic(message.api === 'openai-completions' ? message.metadata?.rawStopReason : undefined),
      usage: persistedUsage(message),
      stopReason: failed ? 'error' : message.metadata?.stopReason === 'length'
        ? 'length' : message.toolCalls?.length ? 'toolUse' : 'stop',
      ...(failed ? { errorMessage: outputError ?? message.content } : {}),
      timestamp,
    };
  }
  if (message.role === 'tool') {
    const resultBlock = message.blocks?.find(block => block.type === 'tool_result');
    const content = [{ type: 'text', text: resultBlock?.content ?? message.content },
      ...(message.blocks ?? []).flatMap(block => block.type === 'image' ? [imageContent(block)!].filter(Boolean) : [])];
    return {
      role: 'toolResult',
      toolCallId: message.toolCallId ?? resultBlock?.toolCallId ?? message.id,
      toolName: message.name ?? resultBlock?.name ?? 'tool',
      content,
      details: {
        ...(message.metadata ?? {}),
        ...(resultBlock?.structuredContent !== undefined ? { structuredContent: resultBlock.structuredContent } : {}),
        ...(message.durationMs !== undefined ? { durationMs: message.durationMs } : {}),
        ...(resultBlock?.truncated !== undefined ? { truncated: resultBlock.truncated } : {}),
      },
      isError: message.isError ?? resultBlock?.isError ?? false,
      timestamp,
    };
  }
  return {
    role: 'custom',
    customType: 'system',
    content: message.content,
    display: false,
    timestamp,
  };
}

function toolResultContent(result: ToolExecutionResult): {
  executionResult: Record<string, unknown>;
  message: JsonMessage;
} {
  const content = [{ type: 'text', text: result.content },
    ...(result.blocks ?? []).flatMap(block => [imageContent(block)!].filter(Boolean))];
  const details = {
    durationMs: result.durationMs,
    truncated: result.truncated,
    ...(result.metadata ?? {}),
    ...(result.structuredContent !== undefined ? { structuredContent: result.structuredContent } : {}),
    ...(result.usage ? { usage: result.usage } : {}),
  };
  return {
    executionResult: { content, details },
    message: {
      role: 'toolResult',
      toolCallId: result.call.id,
      toolName: result.call.name,
      content,
      details,
      isError: result.isError,
      timestamp: Date.now(),
    },
  };
}

/**
 * JSONL lifecycle encoder. It owns only wire translation; model,
 * tool, and persistence behavior remains in the shared Core loop.
 */
export class JsonEventStream {
  private pendingInputs: JsonMessage[] = [];
  private assistant?: AssistantState;
  private turnAssistant?: JsonMessage;
  private turnToolResults: JsonMessage[] = [];
  private runMessages: JsonMessage[] = [];
  private turnOpen = false;
  private runOpen = false;
  private settlementPending = false;

  constructor(
    private readonly emit: (record: JsonRecord) => void | Promise<void>,
    private readonly redactText: (value: string) => string = value => value,
  ) {}

  sessionHeader(session: { id: string; createdAt: Date; cwd?: string }, cwd: string): Promise<void> {
    return Promise.resolve(this.emit({
      type: 'session',
      version: 3,
      id: session.id,
      timestamp: session.createdAt.toISOString(),
      cwd,
    }));
  }

  private inputMessages(input: string, blocks: MessageContentBlock[] | undefined,
    inputs?: ReadonlyArray<{ content: string; blocks?: MessageContentBlock[]; customType?: string }>): JsonMessage[] {
    return (inputs ?? [{ content: input, blocks, customType: undefined }]).map(item => item.customType
      ? { role: 'custom', customType: item.customType, content: item.content, ...(item.blocks?.length?{blocks:item.blocks}:{}), display: true, timestamp: Date.now() }
      : userMessage(item.content, item.blocks));
  }

  async customMessage(content: string, customType: string, blocks?:MessageContentBlock[]): Promise<void> {
    const [message] = this.inputMessages(content, blocks, [{ content, customType,blocks }]);
    await this.emit({ type: 'message_start', message });
    await this.emit({ type: 'message_end', message });
    if (this.runOpen) this.runMessages.push(message!);
  }

  startAgent(input: string, blocks: MessageContentBlock[] | undefined,
    inputs?: ReadonlyArray<{ content: string; blocks?: MessageContentBlock[]; customType?: string }>): Promise<void> {
    this.pendingInputs = this.inputMessages(input, blocks, inputs);
    this.assistant = undefined;
    this.turnAssistant = undefined;
    this.turnToolResults = [];
    this.runMessages = [];
    this.turnOpen = false;
    this.runOpen = true;
    this.settlementPending = true;
    return Promise.resolve(this.emit({ type: 'agent_start' }));
  }

  /** Queue already-prepared native inputs inside the currently open agent lifecycle. */
  continueAgent(input: string, blocks: MessageContentBlock[] | undefined,
    inputs?: ReadonlyArray<{ content: string; blocks?: MessageContentBlock[]; customType?: string }>): void {
    if (!this.runOpen) return;
    this.pendingInputs = this.inputMessages(input, blocks, inputs);
  }

  startTurn(): Promise<void> {
    if (!this.runOpen) return Promise.resolve();
    this.turnOpen = true;
    this.turnAssistant = undefined;
    this.turnToolResults = [];
    const writes: Array<void | Promise<void>> = [this.emit({ type: 'turn_start' })];
    for (const message of this.pendingInputs) {
      writes.push(this.emit({ type: 'message_start', message }));
      writes.push(this.emit({ type: 'message_end', message }));
      this.runMessages.push(message);
    }
    this.pendingInputs = [];
    return Promise.all(writes.map(write => Promise.resolve(write))).then(() => undefined);
  }

  startAssistant(provider: string, model?: string): Promise<void> {
    const state: AssistantState = {
      timestamp: Date.now(),
      provider,
      model,
      text: '',
      reasoning: '',
      nextContentIndex: 0,
    };
    this.assistant = state;
    return Promise.resolve(this.emit({
      type: 'message_start',
      message: this.assistantMessage(state, undefined, 'pending'),
    }));
  }

  textDelta(delta: string): Promise<void> {
    const state = this.assistant;
    if (!state || !delta) return Promise.resolve();
    const writes: Array<void | Promise<void>> = [];
    if (state.textIndex === undefined) {
      state.textIndex = state.nextContentIndex++;
      writes.push(this.update({ type: 'text_start', contentIndex: state.textIndex }));
    }
    state.text += delta;
    writes.push(this.update({ type: 'text_delta', contentIndex: state.textIndex, delta }));
    return Promise.all(writes.map(write => Promise.resolve(write))).then(() => undefined);
  }

  reasoningDelta(delta: string): Promise<void> {
    const state = this.assistant;
    if (!state || !delta) return Promise.resolve();
    const writes: Array<void | Promise<void>> = [];
    if (state.reasoningIndex === undefined) {
      state.reasoningIndex = state.nextContentIndex++;
      writes.push(this.update({ type: 'thinking_start', contentIndex: state.reasoningIndex }));
    }
    state.reasoning += delta;
    writes.push(this.update({ type: 'thinking_delta', contentIndex: state.reasoningIndex, delta }));
    return Promise.all(writes.map(write => Promise.resolve(write))).then(() => undefined);
  }

  finishAssistant(response: ChatResponse): Promise<void> {
    const state = this.assistant;
    if (!state) return Promise.resolve();
    const writes = this.completeTextBlocks(state, response);

    for (const call of response.toolCalls ?? []) {
      const contentIndex = state.nextContentIndex++;
      writes.push(this.update({
        type: 'toolcall_start',
        contentIndex,
        id: call.id,
        toolName: call.name,
      }, response.usage));
      writes.push(this.update({
        type: 'toolcall_end',
        contentIndex,
        toolCall: toolCallBlock(call),
      }, response.usage));
    }

    const stopReason = response.stopReason === 'length' ? 'length' : response.toolCalls?.length ? 'toolUse' : 'stop';
    const message = this.assistantMessage(state, response, stopReason);
    writes.push(this.emit({ type: 'message_end', message }));
    this.runMessages.push(message);
    this.turnAssistant = message;
    this.assistant = undefined;
    return Promise.all(writes.map(write => Promise.resolve(write))).then(() => undefined);
  }

  finishAssistantError(error: unknown, aborted = false): Promise<void> {
    const state = this.assistant;
    if (!state) return Promise.resolve();
    const message = this.assistantMessage(
      state,
      { content: state.text, reasoning: state.reasoning },
      aborted ? 'aborted' : 'error',
      this.redactText(error instanceof Error ? error.message : String(error)),
    );
    const write = this.emit({ type: 'message_end', message });
    this.runMessages.push(message);
    this.turnAssistant = message;
    this.assistant = undefined;
    return Promise.resolve(write);
  }

  toolExecutionStart(call: ToolCall): Promise<void> {
    return Promise.resolve(this.emit({
      type: 'tool_execution_start',
      toolCallId: call.id,
      toolName: call.name,
      args: toolArguments(call.input),
    }));
  }

  toolExecutionUpdate(call: ToolCall, content: string): Promise<void> {
    return Promise.resolve(this.emit({
      type: 'tool_execution_update',
      toolCallId: call.id,
      toolName: call.name,
      args: toolArguments(call.input),
      partialResult: {
        content: [{ type: 'text', text: content }],
        details: {},
      },
    }));
  }

  toolProgress(progress: ToolProgressSnapshot): Promise<void> {
    return Promise.resolve(this.emit({ type: 'tool_execution_update', toolCallId: progress.toolCallId,
      toolName: progress.toolName, partialResult: {
        content: progress.content === undefined ? [] : [{ type: 'text', text: progress.content }],
        details: { toolProgress: progress },
      } }));
  }

  codemodeProgress(progress: CodemodeProgress): Promise<void> {
    return Promise.resolve(this.emit({ type: 'tool_execution_update', toolCallId: progress.parentId,
      toolName: 'codemode', partialResult: { content: [], details: { kind: 'codemode', ...progress } } }));
  }

  toolExecutionEnd(result: ToolExecutionResult): Promise<void> {
    const mapped = toolResultContent(result);
    const writes = [
      this.emit({
        type: 'tool_execution_end',
        toolCallId: result.call.id,
        toolName: result.call.name,
        result: mapped.executionResult,
        isError: result.isError,
      }),
      this.emit({ type: 'message_start', message: mapped.message }),
      this.emit({ type: 'message_end', message: mapped.message }),
    ];
    this.turnToolResults.push(mapped.message);
    this.runMessages.push(mapped.message);
    return Promise.all(writes.map(write => Promise.resolve(write))).then(() => undefined);
  }

  endTurn(): Promise<void> {
    if (!this.turnOpen || !this.turnAssistant) return Promise.resolve();
    const write = this.emit({
      type: 'turn_end',
      message: this.turnAssistant,
      toolResults: this.turnToolResults,
    });
    this.turnOpen = false;
    return Promise.resolve(write);
  }

  endAgent(settle = true): Promise<void> {
    if (!this.runOpen) return Promise.resolve();
    const writes = [
      this.endTurn(),
      this.emit({ type: 'agent_end', messages: this.runMessages, willRetry: false }),
      ...(settle ? [this.settleAgent()] : []),
    ];
    this.runOpen = false;
    return Promise.all(writes.map(write => Promise.resolve(write))).then(() => undefined);
  }

  /** Emit once for the complete host-owned lifetime, including continuations and cleanup. */
  settleAgent(): Promise<void> {
    if (!this.settlementPending) return Promise.resolve();
    this.settlementPending = false;
    return Promise.resolve(this.emit({ type: 'agent_settled' }));
  }

  failAgent(error: unknown, aborted = false, settle = true): Promise<void> {
    if (!this.runOpen) return Promise.resolve();
    const writes: Array<void | Promise<void>> = [];
    if (!this.turnOpen) writes.push(this.startTurn());
    if (!this.turnAssistant) {
      if (!this.assistant) writes.push(this.startAssistant('unknown'));
      writes.push(this.finishAssistantError(error, aborted));
    }
    writes.push(this.endAgent(settle));
    return Promise.all(writes.map(write => Promise.resolve(write))).then(() => undefined);
  }

  retryStart(attempt: number, maxAttempts: number, delayMs: number, error: unknown): Promise<void> {
    return Promise.resolve(this.emit({
      type: 'auto_retry_start',
      attempt,
      maxAttempts,
      delayMs,
      errorMessage: this.redactText(error instanceof Error ? error.message : String(error)),
    }));
  }

  retryEnd(success: boolean, attempt: number, finalError?: unknown): Promise<void> {
    return Promise.resolve(this.emit({
      type: 'auto_retry_end',
      success,
      attempt,
      ...(!success && finalError !== undefined
        ? { finalError: this.redactText(finalError instanceof Error ? finalError.message : String(finalError)) }
        : {}),
    }));
  }

  summarizationRetryScheduled(
    attempt: number,
    maxAttempts: number,
    delayMs: number,
    error: unknown,
  ): Promise<void> {
    return Promise.resolve(this.emit({
      type: 'summarization_retry_scheduled',
      attempt,
      maxAttempts,
      delayMs,
      errorMessage: this.redactText(error instanceof Error ? error.message : String(error)),
    }));
  }

  summarizationRetryAttemptStart(
    source: 'compaction' | 'branchSummary',
    reason?: 'manual' | 'threshold' | 'overflow',
  ): Promise<void> {
    return Promise.resolve(this.emit({
      type: 'summarization_retry_attempt_start',
      source,
      ...(reason ? { reason } : {}),
    }));
  }

  summarizationRetryFinished(): Promise<void> {
    return Promise.resolve(this.emit({ type: 'summarization_retry_finished' }));
  }

  compactionStart(reason: 'manual' | 'threshold' | 'overflow'): Promise<void> {
    return Promise.resolve(this.emit({ type: 'compaction_start', reason }));
  }

  compactionEnd(
    reason: 'manual' | 'threshold' | 'overflow',
    options: { result?: Record<string, unknown>; aborted?: boolean; willRetry?: boolean; error?: unknown },
  ): Promise<void> {
    return Promise.resolve(this.emit({
      type: 'compaction_end',
      reason,
      ...(options.result ? { result: options.result } : {}),
      aborted: options.aborted ?? false,
      willRetry: options.willRetry ?? false,
      ...(options.error !== undefined
        ? { errorMessage: this.redactText(options.error instanceof Error ? options.error.message : String(options.error)) }
        : {}),
    }));
  }

  private completeTextBlocks(
    state: AssistantState,
    response: ChatResponse,
  ): Array<void | Promise<void>> {
    const writes: Array<void | Promise<void>> = [];
    if (response.reasoning && !state.reasoning) writes.push(this.reasoningDelta(response.reasoning));
    if (response.content && !state.text) writes.push(this.textDelta(response.content));

    if (state.reasoningIndex !== undefined) {
      writes.push(this.update({
        type: 'thinking_end',
        contentIndex: state.reasoningIndex,
        content: response.reasoning ?? state.reasoning,
      }, response.usage));
    }
    if (state.textIndex !== undefined) {
      writes.push(this.update({
        type: 'text_end',
        contentIndex: state.textIndex,
        content: response.content || state.text,
      }, response.usage));
    }
    return writes;
  }

  private update(
    assistantMessageEvent: Record<string, unknown>,
    usage?: ChatResponse['usage'],
  ): Promise<void> {
    return Promise.resolve(this.emit({
      type: 'message_update',
      usage: usageOf(usage, this.assistant?.provider, this.assistant?.model),
      assistantMessageEvent,
    }));
  }

  private assistantMessage(
    state: AssistantState,
    response: ChatResponse | undefined,
    stopReason: 'pending' | 'stop' | 'toolUse' | 'length' | 'error' | 'aborted',
    errorMessage?: string,
  ): JsonMessage {
    const indexedContent: Array<{ index: number; block: Record<string, unknown> }> = [];
    const reasoning = response?.reasoning ?? state.reasoning;
    const text = response?.content ?? state.text;
    if (reasoning) indexedContent.push({
      index: state.reasoningIndex ?? indexedContent.length,
      block: { type: 'thinking', thinking: reasoning },
    });
    if (text) indexedContent.push({
      index: state.textIndex ?? indexedContent.length,
      block: { type: 'text', text },
    });
    const content = indexedContent.sort((left, right) => left.index - right.index).map(entry => entry.block);
    for (const call of response?.toolCalls ?? []) content.push(toolCallBlock(call));
    const provider = state.provider;
    const effort = providerEffort(response?.providerThinkingLevel);
    return {
      role: 'assistant',
      content,
      api: response?.api ?? providerApi(provider),
      provider,
      model: response?.model ?? state.model ?? 'unknown',
      ...(effort ? { providerThinkingLevel: effort } : {}),
      ...finishDiagnostic(response?.rawStopReason),
      usage: usageOf(response?.usage, provider, response?.model ?? state.model),
      stopReason,
      ...(errorMessage ? { errorMessage } : {}),
      timestamp: state.timestamp,
    };
  }
}

export interface ProcessJsonLinesOutput {
  /** Queue one LF-terminated record and resolve once the underlying stream accepts it. */
  write(record: unknown): Promise<void>;
  /** Wait until every queued record has reached the underlying stream. */
  flush(): Promise<void>;
  restore(): void;
}

const TRANSIENT_STDOUT_ERROR = new Set(['EAGAIN', 'ENOBUFS', 'EWOULDBLOCK']);

function writeRawChunk(
  rawWrite: typeof process.stdout.write,
  text: string,
): Promise<void> {
  return new Promise((resolve, reject) => {
    try {
      rawWrite(text, error => error ? reject(error) : resolve());
    } catch (error) {
      reject(error);
    }
  });
}

/** Reserve stdout for a serialized, backpressure-aware JSONL protocol and redirect accidental writes to stderr. */
export function reserveProcessStdoutForJsonLines(
  createTextRedactor?: () => CredentialRedactionStream,
  redactText: (value: string) => string = value => value,
): ProcessJsonLinesOutput {
  const stdout = process.stdout;
  const stderr = process.stderr;
  const originalWrite = stdout.write;
  const originalStderrWrite = stderr.write;
  const rawWrite = originalWrite.bind(stdout);
  const rawStderrWrite = originalStderrWrite.bind(stderr);
  const stdoutRedactor = createTextRedactor?.();
  const stderrRedactor = createTextRedactor?.();
  let redirectedFlushed = false;
  const filteredWrite = (
    redactor: CredentialRedactionStream | undefined,
    chunk: string | Uint8Array,
    encodingOrCallback?: BufferEncoding | ((error?: Error | null) => void),
    callback?: (error?: Error | null) => void,
  ): boolean => {
    const encoding = typeof encodingOrCallback === 'string' ? encodingOrCallback : undefined;
    const completed = typeof encodingOrCallback === 'function' ? encodingOrCallback : callback;
    const text = typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString(encoding ?? 'utf8');
    const safe = redactor?.push(text) ?? redactText(text);
    if (!safe) {
      completed?.(null);
      return true;
    }
    return encoding ? rawStderrWrite(safe, encoding, completed) : rawStderrWrite(safe, completed);
  };
  const flushRedirected = (): void => {
    if (redirectedFlushed) return;
    redirectedFlushed = true;
    for (const redactor of [stdoutRedactor, stderrRedactor]) {
      const suffix = redactor?.flush() ?? '';
      if (suffix) rawStderrWrite(suffix);
    }
  };
  const redirectedWrite = ((
    chunk: string | Uint8Array,
    encodingOrCallback?: BufferEncoding | ((error?: Error | null) => void),
    callback?: (error?: Error | null) => void,
  ): boolean => filteredWrite(stdoutRedactor, chunk, encodingOrCallback, callback)) as typeof stdout.write;
  const redactedStderrWrite = ((
    chunk: string | Uint8Array,
    encodingOrCallback?: BufferEncoding | ((error?: Error | null) => void),
    callback?: (error?: Error | null) => void,
  ): boolean => filteredWrite(stderrRedactor, chunk, encodingOrCallback, callback)) as typeof stderr.write;
  stdout.write = redirectedWrite;
  stderr.write = redactedStderrWrite;

  let tail = Promise.resolve();
  let failure: Error | undefined;
  const write = (record: unknown): Promise<void> => {
    const line = `${JSON.stringify(record)}\n`;
    const operation = tail.then(async () => {
      if (failure) throw failure;
      while (true) {
        try {
          await writeRawChunk(rawWrite, line);
          return;
        } catch (error) {
          const writeError = error instanceof Error ? error : new Error(String(error));
          const code = (writeError as NodeJS.ErrnoException).code;
          if (!code || !TRANSIENT_STDOUT_ERROR.has(code)) throw writeError;
          await new Promise(resolve => setTimeout(resolve, 10));
        }
      }
    });
    tail = operation.catch(error => {
      failure ??= error instanceof Error ? error : new Error(String(error));
    });
    return operation;
  };
  const flush = async (): Promise<void> => {
    while (true) {
      const pending = tail;
      await pending;
      if (pending === tail) break;
    }
    flushRedirected();
    if (failure) throw failure;
  };

  return {
    write,
    flush,
    restore: () => {
      flushRedirected();
      if (stdout.write === redirectedWrite) stdout.write = originalWrite;
      if (stderr.write === redactedStderrWrite) stderr.write = originalStderrWrite;
    },
  };
}

export interface ProcessJsonOutput {
  events: JsonEventStream;
  flush(): Promise<void>;
  restore(): void;
}

export function reserveProcessStdoutForJson(
  redactRecord: (record: Record<string, unknown>) => Record<string, unknown> = record => record,
  redactText: (value: string) => string = value => value,
  createTextRedactor?: () => CredentialRedactionStream,
): ProcessJsonOutput {
  const output = reserveProcessStdoutForJsonLines(createTextRedactor, redactText);
  return {
    events: new JsonEventStream(record => output.write(redactRecord(record)), redactText),
    flush: output.flush,
    restore: output.restore,
  };
}
