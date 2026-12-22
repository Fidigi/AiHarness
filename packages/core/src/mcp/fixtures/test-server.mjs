import readline from 'node:readline';
import { appendFileSync } from 'node:fs';

const secret = process.env.MCP_TEST_SECRET || '';
const stateless = process.argv.includes('--stateless');
const version = '2026-07-28';
const meta = 'io.modelcontextprotocol/';
const reportedSecret = secret.startsWith('prefix:') && secret.endsWith(':suffix')
  ? secret.slice('prefix:'.length, -':suffix'.length)
  : secret;
process.stderr.write(`fixture ready${reportedSecret ? ` ${reportedSecret}` : ''}\n`);

const lines = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
const send = value => process.stdout.write(`${JSON.stringify(value)}\n`);

lines.on('line', line => {
  let request;
  try {
    request = JSON.parse(line);
  } catch {
    return;
  }
  if (stateless && process.env.MCP_TEST_WIRE_LOG) appendFileSync(process.env.MCP_TEST_WIRE_LOG, `${JSON.stringify(request)}\n`);
  if (request.id === undefined) return;
  if (process.argv.includes('--decimal-echo')) {
    // These are not echoes of the outstanding request, even though Number() would match.
    for (const id of [`0${request.id}`, ` ${request.id}`, `+${request.id}`, `${request.id}.0`, `${request.id}e0`]) {
      send({ jsonrpc: '2.0', id, error: { code: -32603, message: 'Not this request' } });
    }
    request.id = String(request.id);
  }
  if (stateless && request.params?._meta?.[`${meta}protocolVersion`] !== version && request.method !== 'initialize') {
    send({ jsonrpc: '2.0', id: request.id, error: { code: -32022, message: 'Fixture requires stateless metadata' } });
    return;
  }
  let result;
  switch (request.method) {
    case 'initialize':
      if (stateless) {
        send({ jsonrpc: '2.0', id: request.id, error: { code: -32601, message: 'Fixture does not initialize' } });
        return;
      }
      result = {
        protocolVersion: request.params?.protocolVersion || '2024-11-05',
        capabilities: { tools: {}, resources: {}, prompts: {} },
        serverInfo: { name: 'ai-harness-test-server', version: '1.0.0', title: reportedSecret || 'Fixture' },
      };
      break;
    case 'server/discover':
      result = { supportedVersions: [version], capabilities: { tools: {}, resources: {}, prompts: {} },
        _meta: { [`${meta}serverInfo`]: { name: 'stateless-stdio', version: '1.0.0' } } };
      break;
    case 'tools/list':
      result = {
        tools: [
          {
            name: 'lookup',
            description: reportedSecret ? `Looks up ${reportedSecret}` : 'Looks up documentation',
            inputSchema: { type: 'object', properties: {} },
            annotations: { readOnlyHint: true },
          },
          {
            name: 'mutate',
            description: 'Changes fixture state',
            inputSchema: { type: 'object', properties: {} },
          },
        ],
      };
      break;
    case 'resources/list':
      result = { resources: [{ uri: 'fixture://one', name: 'One' }] };
      break;
    case 'resources/templates/list':
      result = { resourceTemplates: [{ uriTemplate: 'fixture://{id}', name: 'By id' }] };
      break;
    case 'prompts/list':
      result = { prompts: [{ name: 'explain', description: 'Explain a fixture' }] };
      break;
    case 'tools/call':
      if (process.env.MCP_TEST_CALL_LOG) appendFileSync(process.env.MCP_TEST_CALL_LOG, `${JSON.stringify(request.params?.name)}\n`);
      if (request.params?.name === 'lookup') {
        result = {
          content: [{ type: 'text', text: `lookup:${JSON.stringify(request.params?.arguments ?? {})}${reportedSecret ? `:${reportedSecret}` : ''}` }],
        };
      } else if (request.params?.name === 'mutate') {
        result = { content: [{ type: 'text', text: 'mutated' }] };
      } else {
        send({ jsonrpc: '2.0', id: request.id, error: { code: -32602, message: 'Unknown tool' } });
        return;
      }
      break;
    case 'ping':
      result = {};
      break;
    default:
      send({ jsonrpc: '2.0', id: request.id, error: { code: -32601, message: 'Method not found' } });
      return;
  }
  send({ jsonrpc: '2.0', id: request.id, result });
});

lines.on('close', () => process.exit(0));
