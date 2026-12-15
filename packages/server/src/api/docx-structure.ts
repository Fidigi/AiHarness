import { SaxesParser, type SaxesTagNS } from 'saxes';
import type { DocxPreviewBlock } from '@ai-harness/core';

const OOXML = 'http://schemas.openxmlformats.org';
const STRICT = 'http://purl.oclc.org/ooxml';
export const WORD = new Set([`${OOXML}/wordprocessingml/2006/main`, `${STRICT}/wordprocessingml/main`]);
const DRAWING = new Set([`${OOXML}/drawingml/2006/main`, `${STRICT}/drawingml/main`]);
const REL = new Set([`${OOXML}/officeDocument/2006/relationships`, `${STRICT}/officeDocument/relationships`]);
const PACKAGE_REL = `${OOXML}/package/2006/relationships`;
const MEDIA = /^media\/[\w-][\w.-]{0,127}\.(?:png|jpe?g)$/i;
const MAX_BLOCKS = 1_024;
export const MAX_IMAGES = 8;

function walkDocxXml(xml: string, open: (tag: SaxesTagNS, parents: readonly SaxesTagNS[]) => void,
  close?: (tag: SaxesTagNS) => void, text?: (text: string) => void): void {
  const parser = new SaxesParser({ xmlns: true });
  const parents: SaxesTagNS[] = [];
  let count = 0;
  const fail = () => { throw new Error('Invalid rich document projection'); };
  parser.on('doctype', fail);
  parser.on('error', fail);
  parser.on('opentag', tag => {
    if (parents.length >= 64 || ++count > 50_000) fail();
    open(tag, parents);
    parents.push(tag);
  });
  parser.on('closetag', tag => { close?.(tag); parents.pop(); });
  if (text) { parser.on('text', text); parser.on('cdata', text); }
  parser.write(xml).close();
}

const val = (tag: SaxesTagNS, name = 'val') => Object.values(tag.attributes).find(a => WORD.has(a.uri) && a.local === name)?.value;
const isWord = (tag: SaxesTagNS | undefined, local: string) => !!tag && WORD.has(tag.uri) && tag.local === local;

type Paragraph = { kind: 'p'; parts: string[]; heading?: 1 | 2 | 3 | 4 | 5 | 6; numbering?: string; depth?: string; images: string[] };
type RawBlock = Paragraph | Extract<DocxPreviewBlock, { kind: 'table' }>;

export function docxStructure(xml: string): RawBlock[] {
  const blocks: RawBlock[] = [];
  let paragraph: Paragraph | undefined, table: string[][] | undefined, row: string[] | undefined, cell: string[] | undefined;
  let textOpen = false, units = 0, images = 0;
  const bounded = () => { if (++units > MAX_BLOCKS) throw new Error('Rich document limit'); };
  walkDocxXml(xml, (tag, parents) => {
    const parent = parents.at(-1);
    if (paragraph && !table && DRAWING.has(tag.uri) && tag.local === 'blip' && parents.some(item => isWord(item, 'drawing'))) {
      const embed = Object.values(tag.attributes).find(a => REL.has(a.uri) && a.local === 'embed')?.value;
      if (embed && embed.length <= 128 && ++images <= MAX_IMAGES) paragraph.images.push(embed);
    }
    if (!WORD.has(tag.uri)) return;
    if (tag.local === 'tbl') {
      if (table || paragraph) throw new Error('Unsupported nested table');
      bounded(); table = [];
    } else if (tag.local === 'tr' && table && isWord(parent, 'tbl')) {
      bounded(); row = [];
    } else if (tag.local === 'tc' && row && isWord(parent, 'tr')) {
      bounded(); cell = [];
    } else if (tag.local === 'p') {
      if (paragraph || table && !cell) throw new Error('Unsupported nested paragraph');
      bounded(); paragraph = { kind: 'p', parts: [], images: [] };
    } else if (paragraph) {
      if (tag.local === 't') textOpen = true;
      else if (tag.local === 'tab') paragraph.parts.push('\t');
      else if (tag.local === 'br' || tag.local === 'cr') paragraph.parts.push('\n');
      else if (tag.local === 'pStyle' && isWord(parent, 'pPr')) {
        const style = val(tag)?.toLowerCase();
        if (style === 'title') paragraph.heading = 1;
        else if (style && /^heading[1-6]$/.test(style)) paragraph.heading = Number(style.at(-1)) as Paragraph['heading'];
        else if (style && /^list(?:bullet|number)[1-9]?$/.test(style)) paragraph.numbering = style.startsWith('listnumber') ? 'ordered' : 'bullet';
      } else if (isWord(parent, 'numPr')) {
        if (tag.local === 'numId') paragraph.numbering = val(tag);
        if (tag.local === 'ilvl') paragraph.depth = val(tag);
      }
    }
  }, tag => {
    if (!WORD.has(tag.uri)) return;
    if (tag.local === 't') textOpen = false;
    else if (tag.local === 'p' && paragraph) {
      if (cell) cell.push(paragraph.parts.join(''));
      else blocks.push(paragraph);
      paragraph = undefined;
    } else if (tag.local === 'tc' && row && cell) {
      row.push(cell.join('\n')); cell = undefined;
    } else if (tag.local === 'tr' && table && row) {
      if (row.length) table.push(row);
      row = undefined;
    } else if (tag.local === 'tbl' && table) {
      if (table.length) blocks.push({ kind: 'table', rows: table });
      table = undefined;
    }
  }, text => { if (textOpen) paragraph?.parts.push(text); });
  return blocks;
}

/** Native main-part relationships only; never resolve a URL or extract a path. */
export function docxImageTargets(xml: string): Map<string, string | undefined> {
  const targets = new Map<string, string | undefined>();
  walkDocxXml(xml, (tag, parents) => {
    if (parents.length !== 1 || parents[0]?.local !== 'Relationships' || parents[0].uri !== PACKAGE_REL
      || tag.local !== 'Relationship' || tag.uri !== PACKAGE_REL) return;
    const id = tag.attributes.Id?.value, target = tag.attributes.Target?.value;
    const type = tag.attributes.Type?.value, mode = tag.attributes.TargetMode?.value;
    if (!id || id.length > 128) return;
    const internalImage = (!mode || mode === 'Internal') && type?.endsWith('/image') && REL.has(type.slice(0, -6));
    targets.set(id, !targets.has(id) && internalImage && target && MEDIA.test(target) ? `word/${target}` : undefined);
  });
  return targets;
}

export function docxNumbering(xml: string): (id: string, depth: string) => boolean {
  const formats = new Map<string, boolean>();
  const numbers = new Map<string, string>();
  let abstract: string | undefined, number: string | undefined, level: string | undefined;
  walkDocxXml(xml, (tag, parents) => {
    if (!WORD.has(tag.uri)) return;
    const parent = parents.at(-1);
    if (tag.local === 'abstractNum' && isWord(parent, 'numbering')) abstract = val(tag, 'abstractNumId');
    if (tag.local === 'num' && isWord(parent, 'numbering')) number = val(tag, 'numId');
    if (tag.local === 'abstractNumId' && number) numbers.set(number, val(tag) ?? '');
    if (tag.local === 'lvl' && abstract) level = val(tag, 'ilvl');
    if (tag.local === 'numFmt' && abstract && level && /^(decimal|lowerLetter|upperLetter|lowerRoman|upperRoman)$/.test(val(tag) ?? '')) {
      formats.set(`${abstract}:${level}`, true);
    }
  }, tag => {
    if (!WORD.has(tag.uri)) return;
    if (tag.local === 'abstractNum') abstract = undefined;
    if (tag.local === 'num') number = undefined;
    if (tag.local === 'lvl') level = undefined;
  });
  return (id, depth) => formats.has(`${numbers.get(id) ?? ''}:${depth}`);
}
