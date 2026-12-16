// Withdrawn from both first-party Responses catalogues in Pi 1.8.0. Keep wire
// profiles for operator-selected deployments; this is not an availability check.
const retiredResponsesIds = new Set([
  'gpt-4', 'gpt-4-turbo', 'gpt-4.1-nano', 'gpt-4o-2024-05-13', 'gpt-5-chat-latest',
  'gpt-5.3-codex-spark', 'o1', 'o1-pro', 'o3-mini', 'o4-mini',
]);

export function isRetiredResponsesModel(id: string): boolean { return retiredResponsesIds.has(id); }
