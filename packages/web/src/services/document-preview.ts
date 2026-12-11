import type { DocxPreview, DocxPreviewBlock, HtmlPreview, HtmlPreviewNode, HtmlPreviewTag } from '@ai-harness/core';
import { apiFetch } from './api';

export type DocumentPreviewData = { kind: 'pdf'; bytes: Uint8Array } | DocxPreview | HtmlPreview;

const htmlTags = new Set<string>([
  'p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'table', 'caption',
  'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'pre', 'code', 'blockquote', 'br', 'hr', 'strong', 'em',
] satisfies HtmlPreviewTag[]);

function htmlNodes(input: unknown): input is HtmlPreviewNode[] {
  let count = 0, chars = 0;
  const validate = (value: unknown, depth: number): boolean => Array.isArray(value)
    && (!value.length || depth <= 14) && value.every(node => {
      if (++count > 2_048) return false;
      if (typeof node === 'string') return (chars += node.length) <= 128 * 1024;
      return !!node && typeof node === 'object' && Object.keys(node).length === 2
        && typeof node.tag === 'string' && htmlTags.has(node.tag) && Array.isArray(node.children)
        && ((node.tag !== 'br' && node.tag !== 'hr') || node.children.length === 0)
        && validate(node.children, depth + 1);
    });
  return validate(input, 0);
}

function richBlocks(value: unknown): DocxPreviewBlock[] | undefined {
  if (!Array.isArray(value) || value.length === 0 || value.length > 1_032) return undefined;
  let units = 0, chars = 0, media = 0, images = 0;
  const text = (part: unknown) => typeof part === 'string' && ++units <= 1_024 && (chars += part.length) <= 200_000;
  for (const block of value) {
    if (!block || typeof block !== 'object') return undefined;
    if (block.kind === 'paragraph' || block.kind === 'heading') {
      if (!text(block.text) || (block.kind === 'heading' && (!Number.isInteger(block.level) || block.level < 1 || block.level > 6))) return undefined;
    } else if (block.kind === 'list') {
      if (typeof block.ordered !== 'boolean' || !Array.isArray(block.items) || !block.items.length || !block.items.every(text)) return undefined;
    } else if (block.kind === 'table') {
      if (!Array.isArray(block.rows) || !block.rows.length
        || !block.rows.every((row: unknown) => Array.isArray(row) && row.length && row.every(text))) return undefined;
    } else if (block.kind === 'image') {
      if (++images > 8 || typeof block.png !== 'string' || block.png.length > 349_528 || (media += block.png.length) > 512 * 1024
        || !block.png.startsWith('iVBORw0KGgo') || block.png.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/u.test(block.png)) return undefined;
    } else return undefined;
  }
  return value as DocxPreviewBlock[];
}

export async function readDocumentPreview(cwd: string, path: string, signal: AbortSignal): Promise<DocumentPreviewData> {
  const response = await apiFetch(`/api/files/preview?${new URLSearchParams({ cwd, path })}`, { signal });
  if (!response.ok || !response.body) throw new Error('Preview unavailable');
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 2 * 1024 * 1024) throw new Error('Preview limit');
      chunks.push(value);
    }
  } finally { await reader.cancel().catch(() => undefined); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  if (response.headers.get('Content-Type')?.split(';')[0] === 'application/pdf') return { kind: 'pdf', bytes };
  const data: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  if (data && typeof data === 'object' && 'kind' in data && data.kind === 'docx'
    && 'text' in data && typeof data.text === 'string' && data.text.length <= 200_000) {
    const blocks = richBlocks('blocks' in data ? data.blocks : undefined);
    return { kind: 'docx', text: data.text, ...(blocks ? { blocks } : {}) };
  }
  if (data && typeof data === 'object' && 'kind' in data && data.kind === 'html') {
    return { kind: 'html', ...('nodes' in data && htmlNodes(data.nodes) ? { nodes: data.nodes } : {}) };
  }
  throw new Error('Preview unavailable');
}
