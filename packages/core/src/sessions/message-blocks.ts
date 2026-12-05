import type { MessageContentBlock } from '../types/index.js';
import { copySessionCustomValue } from './session-custom-data.js';

export type InputMessageBlock = Extract<MessageContentBlock, { type: 'text' | 'image' }>;

/** Detached inert input blocks, shared by custom messages and tool results. Never fetches URLs. */
export function ownMessageBlocks(value: unknown, redact: (text: string) => string = text => text): InputMessageBlock[] {
  const invalid = (): never => { throw new Error('Message blocks are invalid or exceed their limit.'); };
  const blocks = copySessionCustomValue(value, 4 * 1024 * 1024) as InputMessageBlock[];
  if (!Array.isArray(blocks) || blocks.length > 64) return invalid();
  for (const block of blocks) {
    if (!block || typeof block !== 'object') return invalid();
    if (block.type === 'text' && typeof block.text === 'string') {
      if (Object.keys(block).some(key => !['type', 'text'].includes(key))) return invalid();
      block.text = redact(block.text);
    } else if (block.type === 'image' && typeof block.url === 'string' && typeof block.mediaType === 'string') {
      if (Object.keys(block).some(key => !['type', 'mediaType', 'name', 'size', 'url', 'width', 'height'].includes(key))) return invalid();
      for (const key of ['size', 'width', 'height'] as const) if (block[key] !== undefined
        && (typeof block[key] !== 'number' || !Number.isSafeInteger(block[key]) || block[key]! < 0)) return invalid();
      block.url = redact(block.url);
      if (block.name !== undefined) { if (typeof block.name !== 'string' || block.name.length > 1000) return invalid(); block.name = redact(block.name); }
      if (!['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(block.mediaType)
        || !block.url.startsWith(`data:${block.mediaType};base64,`)
        || !/^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/]+={0,2}$/u.test(block.url)) return invalid();
    } else return invalid();
  }
  if (Buffer.byteLength(JSON.stringify(blocks)) > 4 * 1024 * 1024) return invalid();
  return blocks;
}
