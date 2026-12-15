import { defaultTreeAdapter, parse, type DefaultTreeAdapterTypes } from 'parse5';
import type { HtmlPreview, HtmlPreviewNode, HtmlPreviewTag } from '@ai-harness/core';

const HTML = 'http://www.w3.org/1999/xhtml';
const MAX_INPUT = 128 * 1024;
const MAX_NODES = 2_048;
// Each nested element costs both a DTO object and a children array on the JSON boundary.
const MAX_DEPTH = 14;
const allowed = new Set<string>([
  'p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'table', 'caption',
  'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'pre', 'code', 'blockquote', 'br', 'hr', 'strong', 'em',
] satisfies HtmlPreviewTag[]);
const omitted = new Set([
  'script', 'style', 'template', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet',
  'form', 'input', 'button', 'select', 'textarea', 'option', 'canvas', 'audio', 'video', 'picture',
  'noscript', 'noembed', 'noframes', 'title', 'xmp', 'plaintext',
]);

/** Use a pure parser, never a browser document or a resource-loading environment. */
export function htmlPreview(source: string, redact: (text: string) => string): HtmlPreview {
  const fallback: HtmlPreview = { kind: 'html' };
  if (source.length > MAX_INPUT) return fallback;
  try {
    let elements = 0;
    const document = parse(source, { treeAdapter: {
      ...defaultTreeAdapter,
      createElement(...args: Parameters<typeof defaultTreeAdapter.createElement>) {
        if (++elements > MAX_NODES) throw new Error('HTML projection limit');
        return defaultTreeAdapter.createElement(...args);
      },
    } });
    const element = (children: DefaultTreeAdapterTypes.ChildNode[], name: string) =>
      children.find((node): node is DefaultTreeAdapterTypes.Element => 'tagName' in node && node.tagName === name);
    const root = element(document.childNodes, 'html');
    const body = root && element(root.childNodes, 'body');
    const nodes: HtmlPreviewNode[] = [], text: string[] = [];
    let visited = 0;
    function project(children: DefaultTreeAdapterTypes.ChildNode[], output: HtmlPreviewNode[], depth: number): void {
      if (depth > MAX_DEPTH) throw new Error('HTML projection depth');
      for (const node of children) {
        if (++visited > MAX_NODES) throw new Error('HTML projection limit');
        if ('value' in node) {
          output.push(node.value);
          text.push(node.value);
        } else if ('tagName' in node && node.namespaceURI === HTML && !omitted.has(node.tagName)) {
          if (allowed.has(node.tagName)) {
            const content: HtmlPreviewNode[] = [];
            if (node.childNodes.length) project(node.childNodes, content, depth + 1);
            output.push({ tag: node.tagName as HtmlPreviewTag, children: content });
          } else if (node.childNodes.length) project(node.childNodes, output, depth + 1);
        }
      }
    }
    project(body?.childNodes ?? [], nodes, 0);
    // Entity decoding or flattened markup can reconstruct a value that raw source did not expose.
    const visible = text.join('');
    if (redact(visible) !== visible) return fallback;
    return { kind: 'html', nodes };
  } catch { return fallback; }
}
