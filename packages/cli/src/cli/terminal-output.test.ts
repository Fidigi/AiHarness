import { stripVTControlCharacters as stripTerminalOutput } from './fixtures/terminal-output.mjs';
import { expect, it } from 'vitest';

it.each([
  ['Kitty acquisition', '[Mock AI\x1b[>1u Response]', '[Mock AI Response]'],
  ['Kitty restoration', 'draft\x1b[<u', 'draft'],
  ['Kitty restoration during response', '[Moc\x1b[<1uk AI Response]', '[Mock AI Response]'],
  ['Kitty restoration after response bracket', '[\x1b[<1uMock AI Response]', '[Mock AI Response]'],
  ['terminal version query', 'before\x1b[>0qafter', 'beforeafter'],
  ['literal suffix and color', '\x1b[31mliteral 1u / u / 0q\x1b[0m', 'literal 1u / u / 0q'],
  ['OSC title', '\x1b]2;private title\x07visible', 'visible'],
])('projects %s without inventing or removing printable suffixes', (_kind, raw, expected) => {
  expect(stripTerminalOutput(raw)).toBe(expected);
});
