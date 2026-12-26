import type { Message } from '@ai-harness/core';
import type { ProcessBlockProps } from './ProcessBlockBoundary';

// A pane can expose complete saved output only for the matching canonical preview.
export function paneToolResult(message: Pick<Message, 'id' | 'role' | 'content' | 'blocks'>,
  t: ProcessBlockProps['t']): ProcessBlockProps | undefined {
  if (message.role !== 'tool') return;
  const result = message.blocks?.find(block => block.type === 'tool_result' && block.truncated === true
    && typeof block.fullContent === 'string' && block.content === message.content);
  if (result?.type !== 'tool_result') return;
  return { className: 'tool-block', summary: t(result.isError ? 'chat.toolError' : 'chat.toolResult'),
    content: result.content, fullContent: result.fullContent, truncated: true, error: result.isError,
    defaultOpen: true, filename: `tool-result-${message.id}.txt`, t };
}
