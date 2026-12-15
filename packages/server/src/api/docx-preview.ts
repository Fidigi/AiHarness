import type { Readable } from 'node:stream';
import { fromBuffer, type Entry, type ZipFile } from 'yauzl';
import { SaxesParser } from 'saxes';
import type { DocxPreview, DocxPreviewBlock } from '@ai-harness/core';
import { docxStructure, docxImageTargets, docxNumbering, MAX_IMAGES, WORD } from './docx-structure.js';

export class DocumentPreviewError extends Error {
  constructor(readonly code: 'FILE_PREVIEW_INVALID' | 'FILE_PREVIEW_LIMIT') { super(code); }
}
const invalid = () => new DocumentPreviewError('FILE_PREVIEW_INVALID');
const limit = () => new DocumentPreviewError('FILE_PREVIEW_LIMIT');
const MAX_XML_BYTES = 2 * 1024 * 1024;
const MAX_TEXT = 200_000;
const MAIN = 'word/document.xml';
const RELS = 'word/_rels/document.xml.rels';
const NUMBERING = 'word/numbering.xml';
const MAX_MEDIA_BYTES = 512 * 1024;
const PNG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

type Policy = {
  redactText?: (text: string) => string;
  containsCredential?: (bytes: Buffer) => boolean;
  signal?: AbortSignal;
};

async function member(zip: ZipFile, entry: Entry, maximum: number): Promise<Buffer> {
  if (entry.isEncrypted() || ![0, 8].includes(entry.compressionMethod)) throw invalid();
  if (entry.uncompressedSize > maximum || entry.uncompressedSize > Math.max(1, entry.compressedSize) * 100) throw limit();
  const stream = await new Promise<Readable>((resolve, reject) => {
    zip.openReadStream(entry, (error, value) => error || !value ? reject(invalid()) : resolve(value));
  });
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    for await (const chunk of stream) {
      size += chunk.length;
      if (size > maximum) throw limit();
      chunks.push(chunk);
    }
  } finally { stream.destroy(); }
  return Buffer.concat(chunks, size);
}

const decode = (bytes: Buffer) => new TextDecoder('utf-8', { fatal: true }).decode(bytes);

// Only selected in-memory members are inflated; no path extraction or external I/O.
export async function docxPreview(bytes: Buffer, policy: Policy = {}): Promise<DocxPreview> {
  if (bytes.length > MAX_XML_BYTES) throw limit();
  const zip = await new Promise<ZipFile>((resolve, reject) => {
    fromBuffer(bytes, { lazyEntries: true, autoClose: false, validateEntrySizes: true, strictFileNames: true },
      (error, value) => error || !value ? reject(invalid()) : resolve(value));
  });
  try {
    const entries = await new Promise<Map<string, Entry | undefined>>((resolve, reject) => {
      if (zip.entryCount > 512) { reject(limit()); return; }
      const selected = new Map<string, Entry | undefined>();
      zip.on('error', () => reject(invalid()));
      zip.on('entry', (value: Entry) => {
        selected.set(value.fileName, selected.has(value.fileName) ? undefined : value);
        zip.readEntry();
      });
      zip.on('end', () => resolve(selected));
      zip.readEntry();
    });
    const main = entries.get(MAIN);
    if (!main) throw invalid();
    const xml = decode(await member(zip, main, MAX_XML_BYTES));
    const plain = wordText(xml);
    const text = policy.redactText?.(plain) ?? plain;
    const result: DocxPreview = { kind: 'docx', text };
    if (text !== plain || policy.signal?.aborted) return result;
    let remaining = MAX_XML_BYTES - main.uncompressedSize;
    const optional = async (name: string, maximum: number) => {
      const entry = entries.get(name);
      if (!entry || policy.signal?.aborted || entry.uncompressedSize > Math.min(remaining, maximum)) return undefined;
      remaining -= entry.uncompressedSize;
      try { return await member(zip, entry, maximum); } catch { return undefined; }
    };
    try {
      const blocks = await richBlocks(xml, optional, policy);
      if (blocks && Buffer.byteLength(JSON.stringify({ ...result, blocks })) <= MAX_XML_BYTES) result.blocks = blocks;
    } catch { /* Optional representation failed; retain the validated inert text. */ }
    return result;
  } catch (error) {
    throw error instanceof DocumentPreviewError ? error : invalid();
  } finally { zip.close(); }
}

async function richBlocks(xml: string, load: (name: string, limit: number) => Promise<Buffer | undefined>, policy: Policy): Promise<DocxPreviewBlock[] | undefined> {
  const structure = docxStructure(xml);
  const rels = structure.some(block => block.kind === 'p' && block.images.length) ? await load(RELS, 128 * 1024) : undefined;
  const targets = rels ? docxImageTargets(decode(rels)) : undefined;
  const numbering = structure.some(block => block.kind === 'p' && /^\d+$/.test(block.numbering ?? ''))
    ? await load(NUMBERING, 128 * 1024) : undefined;
  const ordered = numbering ? docxNumbering(decode(numbering)) : undefined;
  const images = new Map<string, string | undefined>();
  const blocks: DocxPreviewBlock[] = [];
  let mediaBudget = MAX_MEDIA_BYTES, listKey: string | undefined;
  const safe = (text: string) => !policy.redactText || policy.redactText(text) === text;
  for (const block of structure) {
    if (policy.signal?.aborted) return undefined;
    if (block.kind === 'table') {
      if (!block.rows.every(row => row.every(safe))) return undefined;
      blocks.push(block);
      listKey = undefined;
      continue;
    }
    const text = block.parts.join('');
    if (!safe(text)) return undefined;
    const numbering = block.numbering;
    if (numbering && numbering !== '0') {
      const depth = block.depth ?? '0';
      const key = JSON.stringify([numbering, depth]);
      const last = blocks.at(-1);
      if (last?.kind === 'list' && key === listKey) last.items.push(text);
      else blocks.push({ kind: 'list', ordered: numbering === 'ordered' || ordered?.(numbering, depth) === true, items: [text] });
      listKey = key;
    } else {
      listKey = undefined;
      if (block.heading) blocks.push({ kind: 'heading', level: block.heading, text });
      else if (text) blocks.push({ kind: 'paragraph', text });
    }
    for (const id of block.images.slice(0, MAX_IMAGES)) {
      const target = targets?.get(id);
      if (!target || policy.signal?.aborted || mediaBudget <= 0) continue;
      if (!images.has(target)) {
        const data = await load(target, MAX_MEDIA_BYTES);
        images.set(target, data && !policy.signal?.aborted ? await safePng(data, policy) : undefined);
      }
      const png = images.get(target);
      if (png && png.length <= mediaBudget) {
        mediaBudget -= png.length;
        blocks.push({ kind: 'image', png });
        listKey = undefined;
      }
    }
  }
  return blocks.some(block => block.kind !== 'paragraph') ? blocks : undefined;
}

async function safePng(bytes: Buffer, policy: Policy): Promise<string | undefined> {
  const format = bytes.subarray(0, PNG.length).equals(PNG) ? 'png' : bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff ? 'jpeg' : undefined;
  if (!format || policy.containsCredential?.(bytes)) return undefined;
  try {
    const { default: sharp } = await import('sharp');
    if (policy.signal?.aborted) return undefined;
    const image = sharp(bytes, { limitInputPixels: 4 * 1024 * 1024, failOn: 'warning' });
    const meta = await image.metadata();
    if (meta.format !== format || (meta.pages ?? 1) !== 1 || policy.signal?.aborted) return undefined;
    const png = await image.autoOrient().resize(1_200, 1_200, { fit: 'inside', withoutEnlargement: true }).png().toBuffer();
    if (png.length <= 256 * 1024 && !policy.containsCredential?.(png)) return png.toString('base64');
  } catch { /* Unsupported or corrupt image; never forward the original bytes. */ }
  return undefined;
}

function wordText(xml: string): string {
  const parser = new SaxesParser({ xmlns: true });
  const parts: string[] = [];
  let length = 0, depth = 0, elements = 0, textDepth = 0;
  const append = (value: string) => {
    length += value.length;
    if (length > MAX_TEXT) throw limit();
    parts.push(value);
  };
  parser.on('doctype', () => { throw invalid(); });
  parser.on('error', () => { throw invalid(); });
  parser.on('opentag', tag => {
    depth++; elements++;
    if (depth > 64 || elements > 50_000) throw limit();
    if (elements === 1 && (tag.local !== 'document' || !WORD.has(tag.uri))) throw invalid();
    if (!WORD.has(tag.uri)) return;
    if (tag.local === 't') textDepth = depth;
    else if (tag.local === 'tab') append('\t');
    else if (tag.local === 'br' || tag.local === 'cr') append('\n');
  });
  parser.on('text', text => { if (textDepth) append(text); });
  parser.on('cdata', text => { if (textDepth) append(text); });
  parser.on('closetag', tag => {
    if (depth === textDepth) textDepth = 0;
    if (WORD.has(tag.uri) && tag.local === 'p') append('\n');
    depth--;
  });
  parser.write(xml).close();
  if (!elements) throw invalid();
  return parts.join('').trimEnd();
}
