import { modelImagePng as png } from '../../../../tests/fixtures/model-image.mjs';
import { expect, it, vi } from 'vitest';
import { MockProvider, MiniMaxProvider, prepareModelImage, prepareRasterPreview, getProviderPublishedModel, type PublishedModelMetadata, type ImageResizeLimits, type MessageContentBlock } from '../../dist/index.js';
type Image = Extract<MessageContentBlock, { type: 'image' }>;
const block = (bytes: Buffer, mediaType = 'image/png'): Image => ({ type: 'image', name: 'synthetic.png', mediaType, url: `data:${mediaType};base64,${bytes.toString('base64')}` });
class ImageProvider extends MockProvider {
  constructor(private readonly limits?: ImageResizeLimits) { super({ type: 'mock' }); }
  override getPublishedModels(): PublishedModelMetadata[] { return [{ id: 'image-model', name: 'Synthetic image model', capabilities: { imageInput: true, reasoning: false, toolCalls: true }, ...(this.limits ? { inputLimits: { images: { resize: this.limits } } } : {}) }]; }
}
const policy = (maxWidth = 64, maxHeight = 64, maxBytes = 4718592): ImageResizeLimits => ({ maxWidth, maxHeight, maxBytes, jpegQuality: 80 });
it('produces a bounded PNG preview without preserving image metadata or touching the source', async () => {
  const sharp = (await import('sharp')).default;
  const image = block(await sharp(png(960, 480)).withMetadata({ orientation: 1 }).png().toBuffer());
  const before = structuredClone(image), signal = new AbortController().signal;
  const projected = await prepareRasterPreview(image, signal);
  expect(projected).toMatchObject({ width: 480, height: 240 });
  const decoded = await sharp(Buffer.from(projected!.data, 'base64')).metadata();
  expect(decoded).toMatchObject({ format: 'png', width: 480, height: 240 }); expect(decoded.exif).toBeUndefined();
  expect(image).toEqual(before);
  expect(await prepareRasterPreview({ ...image, url: 'https://never-fetch.invalid/preview' }, signal)).toBeUndefined();
  expect(await prepareRasterPreview(block(Buffer.from('<svg/>'), 'image/svg+xml'), signal)).toBeUndefined();
  expect(await prepareRasterPreview(image, AbortSignal.abort())).toBeUndefined();
});

it('publishes owned MiniMax image limits defensively and rejects its text model before decoding or provider I/O', async () => {
  const provider = new MiniMaxProvider({ type: 'minimax', apiKey: 'synthetic-key' }), image = block(png(1, 1)); const metadata = getProviderPublishedModel('minimax', 'MiniMax-M3', provider)!; expect(metadata.inputLimits?.images?.resize).toEqual(policy(2000, 2000)); metadata.inputLimits!.images!.resize!.maxWidth = 1; expect(getProviderPublishedModel('minimax', 'MiniMax-M3', provider)?.inputLimits?.images?.resize?.maxWidth).toBe(2000); const fetcher = vi.spyOn(globalThis, 'fetch'); try { expect(await prepareModelImage(provider, 'MiniMax-M2.7', image)).toMatchObject({ ok: false, message: expect.stringContaining('does not support') }); expect(fetcher).not.toHaveBeenCalled(); } finally { fetcher.mockRestore(); }
});
it('decodes real PNG while preserving fitting original bytes/alpha, caller input and repeat-call idempotence', async () => {
  const input = block(png(32, 16)), provider = new ImageProvider(), result = await prepareModelImage(provider, 'image-model', input); expect(result).toMatchObject({ ok: true, resized: false, image: { url: input.url, width: 32, height: 16 }, originalWidth: 32, originalHeight: 16, hints: [] }); expect(input.width).toBeUndefined(); if (!result.ok) throw Error('Image not prepared'); expect(await prepareModelImage(provider, 'image-model', result.image)).toEqual(result); const sharp = (await import('sharp')).default; const raw = await sharp(Buffer.from(result.image.url.split(',')[1], 'base64')).raw().toBuffer(); expect([...raw.subarray(0, 4)]).toEqual([230, 20, 40, 128]);
});
it('uses actual selected model dimensions, PNG-first/base64 size and coordinate note rather than label or caller dimensions', async () => {
  const input = { ...block(png(320, 160)), width: 1, height: 1 }, result = await prepareModelImage(new ImageProvider(policy()), 'image-model', input); expect(result).toMatchObject({ ok: true, resized: true, image: { width: 64, height: 32, mediaType: 'image/png' }, originalWidth: 320, originalHeight: 160, hints: [expect.stringContaining('Multiply coordinates by 5.00')] }); if (!result.ok) throw Error('Image not prepared'); const bytes = Buffer.from(result.image.url.split(',')[1], 'base64'); expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([64, 32]); expect(result.image.size).toBe(bytes.length); expect(input.width).toBe(1);
});
it('encodes JPEG when PNG exceeds encoded budget, progressively shrinks further and refuses impossible one-pixel bounds', async () => {
  const input = block(png(256, 128, true)), provider = new ImageProvider(policy(256, 128, 14000)); const jpeg = await prepareModelImage(provider, 'image-model', input); expect(jpeg).toMatchObject({ ok: true, resized: true, image: { mediaType: 'image/jpeg', width: 192, height: 96 } }); if (!jpeg.ok) throw Error('Image not prepared'); expect(jpeg.image.url.split(',')[1].length).toBeLessThan(14000); const small = await prepareModelImage(new ImageProvider(policy(256, 128, 500)), 'image-model', input); expect(small.ok).toBe(true); if (small.ok) { expect(small.image.width).toBeLessThan(256); expect(small.image.url.split(',')[1].length).toBeLessThan(500); } expect(await prepareModelImage(new ImageProvider(policy(1, 1, 1)), 'image-model', block(png(1, 1)))).toMatchObject({ ok: false });
});
it('normalizes raster MIME/conversion and applies EXIF orientation when resizing, keeping autoResize=false distinct', async () => {
  expect(typeof prepareModelImage).toBe('function'); const sharp = (await import('sharp')).default, bytes = png(60, 20), tiff = await sharp(bytes).tiff().toBuffer(), provider = new ImageProvider(policy(16, 16)); const normalized = await prepareModelImage(provider, 'image-model', block(tiff, 'image/tiff')); expect(normalized).toMatchObject({ ok: true, image: { mediaType: 'image/png', width: 16, height: 5 }, hints: expect.arrayContaining([expect.stringContaining('converted from image/tiff')]) }); const jpeg = await sharp(bytes).jpeg().withMetadata({ orientation: 6 }).toBuffer(); const oriented = await prepareModelImage(provider, 'image-model', block(jpeg, 'image/jpg')); expect(oriented).toMatchObject({ ok: true, image: { width: 5, height: 16 }, originalWidth: 20, originalHeight: 60 }); const disabled = await prepareModelImage(provider, 'image-model', block(bytes), { autoResize: false }); expect(disabled).toMatchObject({ ok: true, resized: false, image: { url: block(bytes).url }, hints: [] });
});
it('refuses remote/file URLs, malformed base64, SVG and decoder failures without network or input mutation', async () => {
  const provider = new ImageProvider(), fetcher = vi.spyOn(globalThis, 'fetch'); try { for (const input of [{ ...block(png(1, 1)), url: 'https://must-not-fetch.test/image' }, { ...block(png(1, 1)), url: 'file:///must-not-read' }, { ...block(png(1, 1)), url: 'data:image/png;base64,AAAA=' }, block(Buffer.from('not an image')), block(Buffer.from('<svg width="2" height="2"></svg>'), 'image/svg+xml')]) expect(await prepareModelImage(provider, 'image-model', input)).toMatchObject({ ok: false }); expect(fetcher).not.toHaveBeenCalled(); } finally { fetcher.mockRestore(); }
});
it('interrupts owned worker/queued preparation and never returns late prepared pixels after cancellation', async () => {
  const provider = new ImageProvider(policy(256, 256, 1)), input = block(png(512, 512, true)), controllers = Array.from({ length: 4 }, () => new AbortController()); const pending = controllers.map(controller => expect(prepareModelImage(provider, 'image-model', input, {}, controller.signal)).rejects.toThrow()); setTimeout(() => controllers.forEach(controller => controller.abort(new Error('synthetic-image-cancel'))), 5); await Promise.all(pending); const aborted = new AbortController(); aborted.abort(new Error('pre-entry-cancel')); await expect(prepareModelImage(provider, 'image-model', block(png(1, 1)), {}, aborted.signal)).rejects.toThrow('pre-entry-cancel'); expect((await prepareModelImage(new ImageProvider(), 'image-model', block(png(1, 1)))).ok).toBe(true);
});
