import { expect, it } from 'vitest';
import { htmlPreview } from './html-preview.js';

const same = (text: string) => text;

it('projects HTML structure and decoded text without adopting attributes, controls or other namespaces', () => {
  const source = '<head><base href="https://external.invalid"><link rel="stylesheet" href="x"><title>Hidden head</title></head>'
    + '<body><h2 id="borrowed" style="color:red" onclick="ignored">Title &amp; notes</h2>'
    + '<p>Go to <a href="https://external.invalid">literal link label</a></p>'
    + '<ul><li>One<li>Two</ul><table><caption>Counts</caption><tr><th>Item<td>42</table>'
    + '<script>hidden script</script><style>hidden css</style><form>hidden form<button>Submit</button></form>'
    + '<iframe src="x">hidden fallback</iframe><template><p>hidden template</p></template>'
    + '<svg><foreignObject><p>hidden foreign</p></foreignObject></svg><math><mi>hidden math</mi></math>'
    + '<img src="x" srcset="y 2x"><custom-label onload="ignored"><strong>Safe label</strong></custom-label></body>';
  expect(htmlPreview(source, same)).toEqual({ kind: 'html', nodes: [
    { tag: 'h2', children: ['Title & notes'] },
    { tag: 'p', children: ['Go to ', 'literal link label'] },
    { tag: 'ul', children: [{ tag: 'li', children: ['One'] }, { tag: 'li', children: ['Two'] }] },
    { tag: 'table', children: [{ tag: 'caption', children: ['Counts'] }, { tag: 'tbody', children: [{ tag: 'tr', children: [
      { tag: 'th', children: ['Item'] }, { tag: 'td', children: ['42'] },
    ] }] }] },
    { tag: 'strong', children: ['Safe label'] },
  ] });
});

it('admits only bounded input and tree shape and never projects a credential reconstructed by parsing', () => {
  for (const source of ['x'.repeat(128 * 1024 + 1), '<p>x</p>'.repeat(2_049), '<div>'.repeat(16) + 'deep' + '</div>'.repeat(16)]) {
    expect(htmlPreview(source, same)).toEqual({ kind: 'html' });
  }
  const redact = (text: string) => text.replaceAll('keyXYZ', '[REDACTED]');
  const encoded = '<p>&#107;<strong>ey</strong><em>XYZ</em></p>';
  expect(redact(encoded)).toBe(encoded);
  expect(htmlPreview(encoded, redact)).toEqual({ kind: 'html' });
});
