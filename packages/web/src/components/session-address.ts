export function sessionLinkTo(sessionId: string, cwd?: string, messageId?: string, sideChatId?: string): string {
  const query = cwd ? `?cwd=${encodeURIComponent(cwd)}` : '';
  const anchor = messageId ? encodeURIComponent(messageId) : '';
  const side = sideChatId ? `${query ? '&' : '?'}side=${encodeURIComponent(sideChatId)}${anchor ? `&sideMessage=${anchor}` : ''}` : '';
  return `/chat/${encodeURIComponent(sessionId)}${query}${side}${anchor && !sideChatId ? `#${anchor}` : ''}`;
}
