/** Inert DOCX presentation. Images are re-encoded PNG data, never input URLs. */
export type DocxPreviewBlock =
  | { kind: 'paragraph'; text: string }
  | { kind: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; text: string }
  | { kind: 'list'; ordered: boolean; items: string[] }
  | { kind: 'table'; rows: string[][] }
  | { kind: 'image'; png: string };

export interface DocxPreview {
  kind: 'docx';
  text: string;
  blocks?: DocxPreviewBlock[];
}
