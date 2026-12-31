import { expect, it } from 'vitest';
import { MermaidStream, TerminalMermaid } from './terminal-mermaid.js';

const source = '```mermaid\nflowchart LR\n  A[AlphaMarker] --> B[BetaMarker]\n```\n';
const drawing = /│ *AlphaMarker *├/u;

it('uses the shipped renderer and keeps unsupported, nested, narrow and retired content literal', async () => {
  const renderer = new TerminalMermaid();
  const text = await renderer.project(source, 120);
  expect(text).toMatch(drawing); expect(text).not.toContain('```mermaid');
  expect(await renderer.project(source, 12)).toBe(source);
  const narrow = new MermaidStream('streaming', renderer, () => 12);
  expect(await narrow.feed(source)).toBe(source);
  expect(await narrow.feed('', true)).toContain('Mermaid diagram not rendered: needs 33 columns, 12 available');
  expect(await narrow.feed('', true)).toBe('');
  const wrong = '```mermaid\nunknownGraphKind AH_GRAPH\n```\n';
  expect(await renderer.project(wrong, 120)).toBe(wrong);
  const nested = '````text\n' + source + '````\n';
  expect(await renderer.project(nested, 120)).toBe(nested);
  const oversized = source.replace('AlphaMarker', 'x'.repeat(9_000));
  expect(await renderer.project(oversized, 120)).toBe(oversized);
  expect(await renderer.project(source, 120, AbortSignal.abort())).toBe(source);
});

it('holds split fences to the owning phase, preserves ordinary streaming and cancels without rendering', async () => {
  const renderer = new TerminalMermaid();
  for (const mode of ['off', 'final', 'streaming'] as const) {
    const stream = new MermaidStream(mode, renderer, () => 120);
    expect(await stream.feed('plain text\n```mer')).toBe('plain text\n');
    const rest = await stream.feed(source.slice('```mer'.length) + 'after diagram');
    const tail = await stream.feed('', true);
    if (mode === 'off') expect(rest + tail).toBe(source + 'after diagram');
    if (mode === 'final') { expect(rest).toBe(''); expect(tail).toMatch(drawing); }
    if (mode === 'streaming') { expect(rest).toMatch(drawing); expect(rest + tail).toContain('after diagram'); }
  }
  const stream = new MermaidStream('final', renderer, () => 120);
  expect(await stream.feed(source)).toBe(''); expect(stream.cancel()).toBe(source);
  expect(await stream.feed(source, true)).toBe(source);
});
