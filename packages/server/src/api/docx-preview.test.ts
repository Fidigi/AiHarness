import { describe, expect, it } from 'vitest';
import { docxPreview } from './docx-preview.js';
import { documentZip, wordDocument, docxDocument, embeddedDocxPng, richDocxDocument } from '../../../../tests/fixtures/web04-documents.js';

describe('bounded DOCX text and structure', () => {
  it('reads literal Word text, tabs, breaks and paragraphs; does not interpret external relationships or markup', async () => {
    expect(await docxPreview(docxDocument())).toEqual({ kind: 'docx', text: 'Read-only DOCX <script>literal</script>' });
    expect(await docxPreview(documentZip([['word/document.xml', wordDocument('<w:p><w:r><w:t>A &amp; B</w:t><w:tab/><w:t>C</w:t><w:br/><w:t>D</w:t></w:r></w:p><w:p><w:r><w:t>E</w:t></w:r></w:p>')]], true)))
      .toEqual({ kind: 'docx', text: 'A & B\tC\nD\nE' });
  });
  it('projects plain Word blocks and re-encodes only admitted internal raster images', async () => {
    const preview = await docxPreview(richDocxDocument());
    expect(preview.blocks?.slice(0, -1)).toEqual([
      { kind: 'heading', level: 2, text: 'Field report' },
      { kind: 'list', ordered: true, items: ['First observation', 'Second observation'] },
      { kind: 'list', ordered: false, items: ['Unordered note'] },
      { kind: 'table', rows: [['Count', '42']] },
      { kind: 'paragraph', text: '<script>literal</script>' },
    ]);
    const block = preview.blocks?.at(-1);
    expect(block?.kind).toBe('image');
    if (block?.kind !== 'image') throw new Error('Missing raster projection');
    const png = Buffer.from(block.png, 'base64');
    expect(png.subarray(0, 8)).toEqual(embeddedDocxPng().subarray(0, 8));
    expect(png.includes('fixture metadata')).toBe(false);
    expect(JSON.stringify(preview)).not.toMatch(/external\.invalid|fake\.png|FIXTURE-MACRO/);
    const { default: sharp } = await import('sharp');
    const jpeg = await sharp(embeddedDocxPng()).jpeg().toBuffer();
    expect((await docxPreview(richDocxDocument(jpeg))).blocks?.at(-1)).toMatchObject({ kind: 'image', png: expect.stringMatching(/^iVBORw0KGgo/) });
    const overPixels = await sharp({ create: { width: 2_100, height: 2_100, channels: 3, background: '#227799' } }).png().toBuffer();
    const limited = await docxPreview(richDocxDocument(overPixels));
    expect(limited.blocks).toEqual(preview.blocks?.slice(0, -1));
  });

  it('retains safe text when an optional structure exceeds its own limit or contains nested tables', async () => {
    const heading = '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Title</w:t></w:r></w:p>';
    const nested = '<w:tbl><w:tr><w:tc><w:tbl><w:tr><w:tc><w:p><w:r><w:t>Nested content</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:tc></w:tr></w:tbl>';
    expect(await docxPreview(docxDocument(heading + nested))).toEqual({ kind: 'docx', text: 'Title\nNested content' });
    const paragraphs = '<w:p><w:r><w:t>Line</w:t></w:r></w:p>'.repeat(1_024);
    const capped = await docxPreview(docxDocument(heading + paragraphs));
    expect(capped.blocks).toBeUndefined();
    expect(capped.text.split('\n')).toHaveLength(1_025);
  });

  it.each([
    Buffer.from('not a zip'), documentZip([['other.xml', wordDocument()]]),
    documentZip([['word/document.xml', '<wrong/>']]),
    documentZip([['word/document.xml', '<!DOCTYPE x [<!ENTITY e SYSTEM "file:///etc/passwd">]>' + wordDocument('<w:p><w:r><w:t>&e;</w:t></w:r></w:p>')]]),
    documentZip([['word/document.xml', wordDocument()], ['word/document.xml', wordDocument()]]),
  ])('refuses invalid, missing, duplicate or entity-bearing documents', async bytes => {
    await expect(docxPreview(bytes)).rejects.toMatchObject({ code: 'FILE_PREVIEW_INVALID' });
  });
  it('rejects forged directory sizes before accepting actual inflated bytes', async () => {
    const bytes = documentZip([['word/document.xml', wordDocument('A'.repeat(1_000_000))]], true);
    const directory = bytes.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    bytes.writeUInt32LE(1, directory + 24); bytes.writeUInt32LE(1, 22);
    await expect(docxPreview(bytes)).rejects.toMatchObject({ code: 'FILE_PREVIEW_INVALID' });
  });
  it.each([
    Buffer.alloc(2 * 1024 * 1024 + 1),
    documentZip(Array.from({ length: 513 }, (_, i) => [`${i}.xml`, ''])),
    documentZip([['word/document.xml', wordDocument('<w:p><w:r><w:t>' + 'A'.repeat(200_001) + '</w:t></w:r></w:p>')]]),
    documentZip([['word/document.xml', wordDocument('<w:p>'.repeat(65) + '</w:p>'.repeat(65))]]),
    documentZip([['word/document.xml', wordDocument('A'.repeat(1_000_000))]], true),
  ])('refuses input, archive, text, depth and compression amplification limits', async bytes => {
    await expect(docxPreview(bytes)).rejects.toMatchObject({ code: 'FILE_PREVIEW_LIMIT' });
  });
});
