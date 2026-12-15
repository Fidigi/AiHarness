import { refractor } from 'refractor/all';
import { canHighlightSource, type SourceTone, type SourceToken } from './source-language';

type Node = ReturnType<typeof refractor.highlight>['children'][number];

// Project grammar tokens onto the existing contrast-tested native theme tones.
const tones: Readonly<Record<string, SourceTone>> = {
  comment: 'comment', prolog: 'comment', doctype: 'comment',
  string: 'string', char: 'string', 'attr-value': 'string', regex: 'string',
  number: 'number', boolean: 'number', constant: 'number',
  keyword: 'keyword', tag: 'keyword', selector: 'keyword', atrule: 'keyword', important: 'keyword',
};

export function highlightSource(source: string, grammar: string): SourceToken[][] | undefined {
  if (!canHighlightSource(source) || !refractor.registered(grammar)) return;
  const lines: SourceToken[][] = [[]];
  let count = 0;
  function append(nodes: readonly Node[], inherited?: SourceTone): boolean {
    for (const node of nodes) {
      if (node.type === 'element') {
        const classes = node.properties.className;
        const tone = Array.isArray(classes) ? classes.find(name => typeof name === 'string' && Object.hasOwn(tones, name)) : undefined;
        if (!append(node.children, typeof tone === 'string' ? tones[tone] : inherited)) return false;
      } else if (node.type === 'text') {
        const parts = node.value.split('\n');
        for (let index = 0; index < parts.length; index++) {
          if (index > 0) lines.push([]);
          const text = parts[index]!;
          if (!text) continue;
          if (++count > 12_000) return false;
          lines.at(-1)!.push([text, inherited]);
        }
      } else return false;
    }
    return true;
  }
  if (!append(refractor.highlight(source, grammar).children)) return;
  // Formatting must never introduce, strip or rewrite source characters.
  return lines.map(line => line.map(([text]) => text).join('')).join('\n') === source ? lines : undefined;
}
