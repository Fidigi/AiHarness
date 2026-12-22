import {
  CONTROL_OR_HIDDEN, MCP_CONFIG_MAX_COLLECTION_ENTRIES, MCP_CONFIG_MAX_SERVERS, MCP_CONFIG_MAX_STRING_BYTES,
  type McpConfigScope, type McpHttpRuntimeConfig, type McpStdioRuntimeConfig,
} from './config-inventory.js';
import type { McpOAuthConfig } from './oauth-config.js';
import { VERSIONS } from './protocol-version.js';

type Schema = Record<string, unknown>;

/** Editor guidance only. Native admission checks bytes, URLs, inheritance and trust. */
export function getMcpConfigEditorSchema(scope: McpConfigScope = 'global'): Schema {
  if (scope !== 'global' && scope !== 'project') throw new Error('Invalid MCP configuration scope.');
  const text = { type: 'string', maxLength: MCP_CONFIG_MAX_STRING_BYTES, 'x-maxUtf8Bytes': MCP_CONFIG_MAX_STRING_BYTES };
  const visible = { not: { type: 'string', pattern: CONTROL_OR_HIDDEN.source } };
  const name = { type: 'string', minLength: 1, maxLength: 256, 'x-maxUtf8Bytes': 256, ...visible };
  const strings = (items: Schema) => ({ type: 'array', maxItems: MCP_CONFIG_MAX_COLLECTION_ENTRIES, items });
  const map = (values: Schema) => ({ type: 'object', maxProperties: MCP_CONFIG_MAX_COLLECTION_ENTRIES,
    propertyNames: name, additionalProperties: values });
  const exposure = { enum: ['direct', 'codemode', 'deferred', 'hidden'] };
  const controls = { enabled: { type: 'boolean' }, exposure, toolExposure: map(exposure) };
  const base = { ...controls, description: text, protocolVersion: { enum: [...VERSIONS] },
    timeout: { type: 'number', exclusiveMinimum: 0, maximum: 300, description: 'Request timeout in seconds, subject to host deadlines.' } };
  const oauthText = { ...text, pattern: '\\S', not: { type: 'string', pattern: '[\\u0000-\\u001f\\u007f]' } };
  const oauthBase = { scope: oauthText, scopes: strings(oauthText), callbackPort: { type: 'integer', minimum: 1, maximum: 65535 },
    callbackUrl: { ...oauthText, description: 'HTTP loopback callback; a supplied port must match callbackPort.' },
    authServerMetadataUrl: oauthText };
  const client = { ...oauthBase, clientRegistration: { const: 'dynamic' }, clientId: oauthText, clientSecret: oauthText,
    clientName: oauthText } satisfies Record<Exclude<keyof McpOAuthConfig, 'clientMetadataUrl'>, Schema>;
  const cimd = { ...oauthBase, clientRegistration: { const: 'cimd' }, clientMetadataUrl: { ...oauthText, pattern: '^https://[^/]+/.+' } };
  const oauth = { type: 'object',
    dependentSchemas: { scope: { properties: { scopes: false } } },
    oneOf: [
      { properties: client, additionalProperties: false },
      { properties: cimd, required: ['clientRegistration', 'clientMetadataUrl'], additionalProperties: false },
    ] };
  const stdio = { ...base, command: { ...text, pattern: '\\S' }, type: { const: 'stdio' },
    args: strings(text), cwd: text, env: map(text) } satisfies Record<keyof McpStdioRuntimeConfig, Schema>;
  const http = { ...base, url: { ...text, pattern: '^[Hh][Tt][Tt][Pp][Ss]?://[^/\\s]+' },
    type: { enum: ['http', 'streamable-http'] }, headers: map(text), oauth } satisfies Record<keyof McpHttpRuntimeConfig, Schema>;
  const entries: Schema[] = [
    { type: 'object', properties: stdio, required: ['command'], additionalProperties: false },
    { type: 'object', properties: http, required: ['url'], additionalProperties: false },
  ];
  if (scope === 'project') entries.push({ type: 'object', properties: controls, additionalProperties: false,
    description: 'Override controls only. Requires a valid readable global server of the same name.' });
  return { $schema: 'https://json-schema.org/draft/2020-12/schema', $id: `urn:ai-harness:schemas:mcp:${scope}:1`,
    title: `AiHarness ${scope} mcp.json`, type: 'object', additionalProperties: false,
    properties: {
      $schema: { ...text, ...visible, pattern: '\\S', description: 'Editor metadata only. AiHarness never loads this reference.' },
      version: { const: 1 },
      mcpServers: { type: 'object', maxProperties: MCP_CONFIG_MAX_SERVERS, propertyNames: name, additionalProperties: { oneOf: entries } },
    } };
}
