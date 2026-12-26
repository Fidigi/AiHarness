import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { Protocol, type RequestOptions } from '@modelcontextprotocol/sdk/shared/protocol.js';
import type { FetchLike, Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { safeParse, type AnySchema, type SchemaOutput } from '@modelcontextprotocol/sdk/server/zod-compat.js';
import {
  ImplementationSchema, InitializeResultSchema, LATEST_PROTOCOL_VERSION, McpError, ResultSchema,
  ServerCapabilitiesSchema, SUPPORTED_PROTOCOL_VERSIONS, type Implementation, type Request,
  type RequestId, type ServerCapabilities,
} from '@modelcontextprotocol/sdk/types.js';

import { MCP_STATELESS_VERSION, type McpProtocolVersion } from './protocol-version.js';

const META = 'io.modelcontextprotocol/';
// A structured refusal of initialize, not a timeout, network/TLS error, or auth challenge.
const discoveryRefusals = new Set([-32600, -32601, -32020, -32021, -32022]);

const record = (value: unknown): Record<string, unknown> | undefined => value && typeof value === 'object'
  && !Array.isArray(value) ? value as Record<string, unknown> : undefined;

// The SDK issues nonnegative integer IDs but coerces inbound IDs with Number().
// Accept only the same integer or its exact decimal spelling, never a numeric alias.
function ownRequestId(value: unknown): number | undefined {
  if (typeof value === 'string' && value.length > 16) return undefined;
  const id = typeof value === 'string' ? Number(value) : value;
  return typeof id === 'number' && Number.isSafeInteger(id) && id >= 0
    && (value === id || value === String(id)) ? id : undefined;
}

function headerValue(value: string): string {
  return /^[\x20-\x7e]*$/u.test(value) && value === value.trim() && !/^=\?base64\?/u.test(value)
    ? value : `=?base64?${Buffer.from(value, 'utf8').toString('base64')}?=`;
}

/** This HTTP subset never mirrors tool inputs into additional headers. */
export function mcpToolNeedsRequestHeaders(tool: { inputSchema: unknown }): boolean {
  return JSON.stringify(tool.inputSchema).includes('"x-mcp-header"');
}

/** Use SDK JSON-RPC, codecs, cancellation and authorization with an explicit dialect negotiation. */
export class McpProtocolClient extends Client {
  #stateless = false;
  #capabilities?: ServerCapabilities;
  #server?: Implementation;
  #instructions?: string;
  #subscription?: { id?: RequestId; acknowledged: boolean; ready(): void; changed(): void; ended(): void };
  constructor(private readonly identity: Implementation, private readonly selected?: McpProtocolVersion) {
    super(identity, { capabilities: {} });
  }
  get stateless(): boolean { return this.#stateless; }
  override getServerCapabilities(): ServerCapabilities | undefined { return this.#capabilities; }
  override getServerVersion(): Implementation | undefined { return this.#server; }
  override getInstructions(): string | undefined { return this.#instructions; }

  override async connect(transport: Transport, options?: RequestOptions): Promise<void> {
    const send = transport.send.bind(transport);
    transport.send = (message, sendOptions) => {
      if (!this.#stateless || !('method' in message)) return send(message, sendOptions);
      if (message.method === 'subscriptions/listen' && 'id' in message && this.#subscription) this.#subscription.id = message.id;
      return send({ ...message, params: { ...message.params, _meta: { ...message.params?._meta,
        [`${META}protocolVersion`]: MCP_STATELESS_VERSION, [`${META}clientInfo`]: this.identity,
        [`${META}clientCapabilities`]: {},
      } } }, sendOptions);
    };
    transport.onmessage = message => {
      const subscription = this.#subscription;
      if (!subscription || subscription.id === undefined || !('method' in message) || 'id' in message) return;
      const params = record(message.params);
      const id = ownRequestId(record(params?._meta)?.[`${META}subscriptionId`]);
      if (message.method === 'notifications/subscriptions/acknowledged' && id === subscription.id
        && record(params?.notifications)?.toolsListChanged === true) subscription.ready();
      else if (message.method === 'notifications/tools/list_changed' && id === subscription.id
        && subscription.acknowledged) subscription.changed();
      else if (message.method === 'notifications/cancelled' && ownRequestId(params?.requestId) === subscription.id) subscription.ended();
    };
    await Protocol.prototype.connect.call(this, transport);
    // Guard the SDK receiver before the first request. Server-initiated request IDs are opaque.
    const receive = transport.onmessage!;
    transport.onmessage = (message, extra) => {
      if (!('method' in message) && ownRequestId(message.id) === undefined) return;
      if ('method' in message && message.method === 'notifications/progress' && !('id' in message)
        && ownRequestId(message.params?.progressToken) === undefined) return;
      receive(message, extra);
    };
    if (this.selected !== MCP_STATELESS_VERSION) {
      try {
        const result = await this.request({ method: 'initialize', params: {
          protocolVersion: this.selected ?? LATEST_PROTOCOL_VERSION, capabilities: {}, clientInfo: this.identity,
        } }, InitializeResultSchema, options);
        if (result.protocolVersion !== MCP_STATELESS_VERSION || this.selected) {
          if (!SUPPORTED_PROTOCOL_VERSIONS.includes(result.protocolVersion)
            || (this.selected && this.selected !== result.protocolVersion)) throw new Error('Unsupported MCP protocol version.');
          this.#capabilities = result.capabilities;
          this.#server = result.serverInfo;
          this.#instructions = result.instructions;
          transport.setProtocolVersion?.(result.protocolVersion);
          await this.notification({ method: 'notifications/initialized' });
          return;
        }
      } catch (error) {
        if (this.selected || options?.signal?.aborted || !(error instanceof McpError) || !discoveryRefusals.has(error.code)) throw error;
      }
    }
    if (transport.sessionId !== undefined) throw new Error('Stateless MCP cannot adopt a session ID.');
    this.#stateless = true;
    transport.setProtocolVersion?.(MCP_STATELESS_VERSION);
    const result = await this.request({ method: 'server/discover' }, ResultSchema, options);
    if (!Array.isArray(result.supportedVersions) || result.supportedVersions.length > 32
      || !result.supportedVersions.every(version => typeof version === 'string' && version.length <= 64)
      || !result.supportedVersions.includes(MCP_STATELESS_VERSION)) throw new Error('MCP discovery did not offer the stateless revision.');
    this.#capabilities = ServerCapabilitiesSchema.parse(result.capabilities);
    this.#server = ImplementationSchema.safeParse(result._meta?.[`${META}serverInfo`]).data;
    this.#instructions = typeof result.instructions === 'string' ? result.instructions : undefined;
  }

  override async request<T extends AnySchema>(request: Request, schema: T, options?: RequestOptions): Promise<SchemaOutput<T>> {
    if (!this.#stateless) return super.request(request, schema, options);
    const result = await super.request(request, ResultSchema, options);
    if (result.resultType !== undefined && result.resultType !== 'complete') throw new Error('Unsupported stateless MCP result type.');
    const parsed = safeParse(schema, result);
    if (!parsed.success) throw parsed.error;
    return parsed.data;
  }

  async listenForToolChanges(changed: () => void, timeout: number, signal: AbortSignal): Promise<void> {
    let acknowledge!: () => void;
    const ready = new Promise<void>(resolve => { acknowledge = resolve; });
    const controller = new AbortController();
    const subscription: { acknowledged: boolean; ready(): void; changed(): void; ended(): void } = {
      acknowledged: false, ready: () => { subscription.acknowledged = true; acknowledge(); },
      changed, ended: () => controller.abort('mcp-subscription-ended'),
    };
    this.#subscription = subscription;
    const timer = setTimeout(subscription.ended, timeout);
    timer.unref();
    const ended = this.request({ method: 'subscriptions/listen', params: { notifications: { toolsListChanged: true } } },
      ResultSchema, { timeout: 2_147_483_647, signal: AbortSignal.any([signal, controller.signal]) })
      .then(() => { throw new Error('MCP tool subscription ended.'); });
    try { await Promise.race([ready, ended]); }
    finally { clearTimeout(timer); }
    // The host may reconnect on its next preparation; do not retain an unwatched catalogue.
    void ended.catch(() => { if (!signal.aborted) void this.close().catch(() => undefined); });
  }

  /** Add routing headers only to owned protocol POSTs, never OAuth discovery/exchange requests. */
  fetcher(endpoint: URL, fetch: FetchLike): FetchLike {
    return async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url !== endpoint.href || init?.method !== 'POST' || typeof init.body !== 'string'
        || new Headers(init.headers).get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') return fetch(input, init);
      const request = record(JSON.parse(init.body));
      if (!request || typeof request.method !== 'string' || request.jsonrpc !== '2.0') return fetch(input, init);
      const method = request.method;
      if (this.#stateless) {
        const headers = new Headers(init.headers);
        headers.delete('mcp-session-id');
        headers.delete('mcp-name');
        for (const key of [...headers.keys()]) if (key.startsWith('mcp-param-')) headers.delete(key);
        headers.set('mcp-protocol-version', MCP_STATELESS_VERSION);
        headers.set('mcp-method', method);
        const params = record(request.params);
        const name = method === 'resources/read' ? params?.uri : ['tools/call', 'prompts/get'].includes(method) ? params?.name : undefined;
        if (typeof name === 'string') headers.set('mcp-name', headerValue(name));
        init = { ...init, headers };
      }
      const response = await fetch(input, init);
      if (this.#stateless && response.headers.has('mcp-session-id')) {
        await response.body?.cancel().catch(() => undefined);
        throw new Error('Stateless MCP returned a session ID.');
      }
      if (!this.selected && method === 'initialize' && response.status === 400
        && response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() === 'application/json') {
        const text = await response.text();
        let refused = false;
        try {
          const parsed = record(JSON.parse(text));
          const error = record(parsed?.error);
          refused = parsed?.jsonrpc === '2.0' && typeof request.id === 'number' && ownRequestId(parsed.id) === request.id
            && typeof error?.code === 'number'
            && discoveryRefusals.has(error.code) && typeof error.message === 'string';
        } catch { /* A non-protocol HTTP failure has no discovery fallback. */ }
        return new Response(text, { status: refused ? 200 : 400, headers: response.headers });
      }
      if (method !== 'subscriptions/listen' || !response.ok || !response.body) return response;
      const reader = response.body.getReader();
      const ended = () => this.#subscription?.ended();
      const body = new ReadableStream<Uint8Array>({
        async pull(controller) {
          try {
            const item = await reader.read();
            if (item.done) { controller.close(); ended(); }
            else controller.enqueue(item.value);
          } catch (error) { controller.error(error); ended(); }
        },
        async cancel(reason) { try { await reader.cancel(reason); } finally { ended(); } },
      });
      return new Response(body, { status: response.status, headers: response.headers });
    };
  }
}
