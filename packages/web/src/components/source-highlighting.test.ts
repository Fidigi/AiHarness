import { expect, it } from 'vitest';
import { highlightSource } from './source-highlighting';
import { canHighlightSource, sourceGrammar, type SourceToken } from './source-language';

const original = (lines: SourceToken[][] | undefined) => lines?.map(line => line.map(([text]) => text).join('')).join('\n');

it('selects a broad supported catalog by extension and full file name, not caller-provided grammar modules', () => {
  for (const name of ('a.ts a.tsx a.js a.jsx a.py a.rb a.php a.lua a.pl a.r a.go a.rs a.java a.kt a.swift a.scala a.groovy a.dart a.zig a.c a.cpp a.cs a.mm a.ex a.hs a.ml a.clj a.nix a.html a.vue a.svg a.css a.scss a.less a.json a.yaml a.toml a.ini a.properties a.md a.tex a.sh a.ps1 a.bat a.sql a.graphql a.proto Dockerfile Makefile a.hcl a.diff .env.production').split(' ')) {
    const grammar = sourceGrammar('folder/' + name);
    expect(grammar, name).toBeDefined();
    expect(original(highlightSource('literal', grammar!)), name).toBe('literal');
  }
  for (const name of ['README.txt', 'source.m', 'opaque.unknown', 'object.constructor', 'opaque.pdf']) {
    expect(sourceGrammar(name)).toBeUndefined();
  }
});

it('retains multiline tokens, exact Unicode and literal markup across displayed lines', () => {
  const cpp = '/* first comment\r\nsecond comment 😀 */\r\nint value = 42;\r\n';
  const cppLines = highlightSource(cpp, 'cpp');
  expect(original(cppLines)).toBe(cpp);
  expect(cppLines?.[1]).toContainEqual(['second comment 😀 */', 'comment']);
  expect(cppLines?.[2]).toContainEqual(['42', 'number']);

  const yaml = 'enabled: true\nmessage: "a string"\n# a note\n';
  const yamlLines = highlightSource(yaml, 'yaml');
  expect(original(yamlLines)).toBe(yaml);
  expect(yamlLines?.[1]).toContainEqual(['"a string"', 'string']);
  expect(yamlLines?.[2]).toContainEqual(['# a note', 'comment']);

  const ts = 'const message = `first line\nsecond line 😀`;';
  const tsLines = highlightSource(ts, 'typescript');
  expect(original(tsLines)).toBe(ts);
  expect(tsLines?.[1]).toContainEqual(['second line 😀', 'string']);

  const html = '<script>window.untrusted = true</script>\n<div title="a &amp; b">😀</div>';
  expect(original(highlightSource(html, 'markup'))).toBe(html);
});

it('does not tokenize unsupported, oversized, excessive-line or exceptionally wide input', () => {
  for (const source of ['a'.repeat(128 * 1024 + 1), 'a\n'.repeat(4_001), 'a'.repeat(4_097)]) {
    expect(canHighlightSource(source)).toBe(false);
    expect(highlightSource(source, 'typescript')).toBeUndefined();
  }
  expect(highlightSource('one line', 'unregistered-language')).toBeUndefined();
});
