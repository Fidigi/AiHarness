export const MCP_STATELESS_VERSION = '2026-07-28';
export const VERSIONS = Object.freeze([MCP_STATELESS_VERSION, '2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05', '2024-10-07'] as const);
export type McpProtocolVersion = typeof VERSIONS[number];

export function isMcpProtocolVersion(value: unknown): value is McpProtocolVersion {
  return typeof value === 'string' && (VERSIONS as readonly string[]).includes(value);
}
