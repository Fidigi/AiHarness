import type { Request } from 'express';
import { Transform } from 'node:stream';
import busboy from 'busboy';

export const FILE_TRANSFER_BYTES = 100 * 1024 * 1024;
export const MAX_UPLOAD_FILES = 20;
const ENVELOPE_BYTES = 1024 * 1024;
const SLAB_BYTES = 64 * 1024;
const badUpload = () => Object.assign(new Error('Upload multipart invalide.'), { status: 400 });
const tooLarge = () => Object.assign(new Error('Fichier ou lot uploadé trop volumineux.'), { status: 413 });

type Part = { name: string; size: number; buffers: Buffer[] };

/** Read binary parts once, accumulating at most one bounded, unpublished batch. */
export function readMultipartUpload(request: Request, signal: AbortSignal): Promise<Part[]> {
  const wireLimit = FILE_TRANSFER_BYTES + ENVELOPE_BYTES;
  const advertised = request.headers['content-length'];
  if (advertised !== undefined && Number(advertised) > wireLimit) return Promise.reject(tooLarge());
  if (request.headers['content-encoding'] && request.headers['content-encoding'] !== 'identity') return Promise.reject(badUpload());
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(signal.reason); return; }
    let parser: ReturnType<typeof busboy>;
    try {
      parser = busboy({ headers: request.headers, preservePath: true, defParamCharset: 'utf8',
        limits: { files: MAX_UPLOAD_FILES, fields: 0, parts: MAX_UPLOAD_FILES + 1, fileSize: FILE_TRANSFER_BYTES + 1 } });
    } catch { reject(badUpload()); return; }
    let wire = 0, total = 0, settled = false;
    const parts: Part[] = [];
    const meter = new Transform({ transform(chunk: Buffer, _encoding, callback) {
      wire += chunk.length;
      if (wire > wireLimit) callback(tooLarge());
      else callback(null, chunk);
    } });
    const abort = () => fail(signal.reason);
    function fail(error: unknown): void {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', abort);
      request.unpipe(meter);
      meter.unpipe(parser);
      // Busboy can emit a limit from inside a synchronous parse callback.
      queueMicrotask(() => { meter.destroy(); parser.destroy(); });
      reject(error);
    }
    parser.on('file', (name, stream, info) => {
      stream.on('error', () => fail(badUpload()));
      if (name !== 'files' || !info.filename || !['7bit', '8bit', 'binary'].includes(info.encoding)) {
        stream.resume(); fail(badUpload()); return;
      }
      const part: Part = { name: info.filename, size: 0, buffers: [] };
      parts.push(part);
      stream.on('limit', () => fail(tooLarge()));
      stream.on('data', (chunk: Buffer) => {
        if (settled) return;
        total += chunk.length;
        if (total > FILE_TRANSFER_BYTES || part.size + chunk.length > FILE_TRANSFER_BYTES) { fail(tooLarge()); return; }
        for (let from = 0; from < chunk.length;) {
          const offset = part.size % SLAB_BYTES;
          if (!offset) part.buffers.push(Buffer.allocUnsafe(SLAB_BYTES));
          const count = Math.min(chunk.length - from, SLAB_BYTES - offset);
          chunk.copy(part.buffers.at(-1)!, offset, from, from + count);
          from += count;
          part.size += count;
        }
      });
    });
    for (const event of ['fieldsLimit', 'partsLimit', 'filesLimit', 'field', 'error']) parser.on(event, () => fail(badUpload()));
    meter.on('error', fail);
    parser.once('close', () => {
      if (settled) return;
      if (!parts.length) { fail(badUpload()); return; }
      if (wire - total > ENVELOPE_BYTES) { fail(tooLarge()); return; }
      settled = true;
      signal.removeEventListener('abort', abort);
      resolve(parts);
    });
    signal.addEventListener('abort', abort, { once: true });
    request.pipe(meter).pipe(parser);
  });
}
