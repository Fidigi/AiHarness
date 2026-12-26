import { crc32, deflateRawSync, deflateSync } from 'node:zlib';

// Small deterministic ZIP fixtures, not a production archive writer.
export function documentZip(entries: Array<[string, string | Buffer]>, deflate = false): Buffer {
  const local: Buffer[] = [], directory: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of entries) {
    const filename = Buffer.from(name), bytes = typeof text === 'string' ? Buffer.from(text) : text;
    const data = deflate ? deflateRawSync(bytes) : bytes;
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50); header.writeUInt16LE(20, 4);
    header.writeUInt16LE(deflate ? 8 : 0, 8); header.writeUInt32LE(crc32(bytes), 14);
    header.writeUInt32LE(data.length, 18); header.writeUInt32LE(bytes.length, 22); header.writeUInt16LE(filename.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6);
    central.writeUInt16LE(deflate ? 8 : 0, 10); central.writeUInt32LE(crc32(bytes), 16);
    central.writeUInt32LE(data.length, 20); central.writeUInt32LE(bytes.length, 24);
    central.writeUInt16LE(filename.length, 28); central.writeUInt32LE(offset, 42);
    local.push(header, filename, data); directory.push(central, filename);
    offset += header.length + filename.length + data.length;
  }
  const central = Buffer.concat(directory), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(central.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, central, end]);
}
export function wordDocument(body = '<w:p><w:r><w:t>Read-only DOCX &lt;script&gt;literal&lt;/script&gt;</w:t></w:r></w:p>'): string {
  return `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`;
}
export function docxDocument(body?: string): Buffer {
  return documentZip([
    ['[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'],
    ['word/document.xml', wordDocument(body)],
    ['word/_rels/document.xml.rels', '<Relationships><Relationship Target="https://external.invalid/never-fetch" TargetMode="External"/></Relationships>'],
  ]);
}
export function embeddedDocxPng(comment = 'fixture metadata'): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const name = Buffer.from(type), result = Buffer.alloc(data.length + 12);
    result.writeUInt32BE(data.length, 0); name.copy(result, 4); data.copy(result, 8);
    result.writeUInt32BE(crc32(Buffer.concat([name, data])), data.length + 8);
    return result;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(2, 0); header.writeUInt32BE(1, 4); header[8] = 8; header[9] = 6;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header),
    chunk('tEXt', Buffer.from(`Comment\0${comment}`)), chunk('IDAT', deflateSync(Buffer.from([0, 30, 90, 200, 255, 200, 60, 40, 255]))),
    chunk('IEND', Buffer.alloc(0))]);
}

export function richDocxDocument(image = embeddedDocxPng()): Buffer {
  const imageType = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image';
  const drawing = (id: string) => `<w:drawing><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData><a:blip xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:embed="${id}"/></a:graphicData></a:graphic></w:drawing>`;
  const p = (text: string, props = '') => `<w:p>${props}<w:r><w:t>${text}</w:t></w:r></w:p>`;
  const numbering = '<w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="7"/></w:numPr></w:pPr>';
  return documentZip([
    ['word/document.xml', wordDocument(p('Field report', '<w:pPr><w:pStyle w:val="Heading2"/></w:pPr>')
      + p('First observation', numbering) + p('Second observation', numbering)
      + p('Unordered note', '<w:pPr><w:pStyle w:val="ListBullet"/></w:pPr>')
      + `<w:tbl><w:tr><w:tc>${p('Count')}</w:tc><w:tc>${p('42')}</w:tc></w:tr></w:tbl>`
      + '<w:p><w:hyperlink><w:r><w:t>&lt;script&gt;literal&lt;/script&gt;</w:t></w:r></w:hyperlink></w:p>'
      + `<w:p><w:r>${drawing('rPicture')}${drawing('rExternal')}${drawing('rWrongFormat')}${drawing('rOutside')}</w:r></w:p>`)],
    ['word/numbering.xml', '<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/></w:lvl></w:abstractNum><w:num w:numId="7"><w:abstractNumId w:val="0"/></w:num></w:numbering>'],
    ['word/_rels/document.xml.rels', `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rPicture" Type="${imageType}" Target="media/image1.png"/><Relationship Id="rExternal" Type="${imageType}" Target="https://external.invalid/docx-image" TargetMode="External"/><Relationship Id="rWrongFormat" Type="${imageType}" Target="media/fake.png"/><Relationship Id="rOutside" Type="${imageType}" Target="../fake.png"/></Relationships>`],
    ['word/media/image1.png', image], ['word/media/fake.png', '<svg xmlns="http://www.w3.org/2000/svg"/>'], ['fake.png', image],
    ['word/vbaProject.bin', 'INERT-FIXTURE-MACRO-PART'],
  ]);
}

export function pdfDocument(pages = 2, pageHeight = 200): Buffer {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R /OpenAction << /S /JavaScript /JS (globalThis.web04Executed=true) >> >>',
    `<< /Type /Pages /Kids [${Array.from({ length: pages }, (_, i) => `${4 + i * 2} 0 R`).join(' ')}] /Count ${pages} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  for (let index = 0; index < pages; index++) {
    const stream = `BT /F1 18 Tf 20 160 Td (Read-only PDF page ${index + 1}) Tj ET`;
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 320 ${pageHeight}] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + index * 2} 0 R >>`,
      `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`);
  }
  let source = '%PDF-1.4\n'; const offsets = [0];
  for (const [index, object] of objects.entries()) { offsets.push(Buffer.byteLength(source)); source += `${index + 1} 0 obj\n${object}\nendobj\n`; }
  const xref = Buffer.byteLength(source);
  source += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.slice(1).map(value => `${String(value).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(source);
}
