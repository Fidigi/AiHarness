/** Text and fixed inert structure only; no attributes or browser-ready HTML. */
export type HtmlPreviewTag = 'p' | 'div' | 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6'
  | 'ul' | 'ol' | 'li' | 'table' | 'caption' | 'thead' | 'tbody' | 'tfoot' | 'tr' | 'th' | 'td'
  | 'pre' | 'code' | 'blockquote' | 'br' | 'hr' | 'strong' | 'em';

export type HtmlPreviewNode = string | { tag: HtmlPreviewTag; children: HtmlPreviewNode[] };
export interface HtmlPreview {
  kind: 'html';
  /** Absent when projection is refused; keep the literal source view. */
  nodes?: HtmlPreviewNode[];
}
