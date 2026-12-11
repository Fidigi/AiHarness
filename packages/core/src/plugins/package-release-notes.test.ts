import { expect, it } from 'vitest';
import { packageReleaseNotes } from './package-release-notes.js';

const text = '# Publisher notes\n## Unreleased\nNot shipped\n## [3.0.0]\nFuture\n## [2.0.0] - 2026-01-01\nCurrent\n## 1.10.0\nMinor\n## [1.9.0]\nOlder';
it('bounds notes to the installed version and a strictly older numeric baseline', () => {
  expect(packageReleaseNotes(text, '2.0.0', '1.9.0')?.map(entry => entry.version)).toEqual(['2.0.0','1.10.0']);
  expect(packageReleaseNotes(text, '1.9.0', '2.0.0')).toEqual([]);
  expect(packageReleaseNotes(text, '2.0.0', '2.0.0')).toEqual([]);
  expect(packageReleaseNotes(text, '2.0.0')?.map(entry => entry.version)).toEqual(['2.0.0','1.10.0','1.9.0']);
});
it('uses the same release bucket for v prefixes, prereleases and build metadata', () => {
  expect(packageReleaseNotes(text,'v2.0.0-beta.1+build','1.10.0-rc.1')?.map(entry=>entry.version)).toEqual(['2.0.0']);
  expect(packageReleaseNotes(text,'2.0.0','v2.0.0-alpha')).toEqual([]);
});
it.each(['unknown','1.2','99999999999999999999.0.0'])('does not invent a baseline or installed version for %s', value => {
  expect(packageReleaseNotes(text,value)).toBeUndefined();expect(packageReleaseNotes(text,'2.0.0',value)).toBeUndefined();
});
it('keeps fenced examples and publisher markup inert instead of treating their headers as releases', () => {
  const body = '## [2.0.0]\n<script>not executed</script>\n![remote](https://invalid.example/image)\n```md\n## [99.0.0]\nexample\n```\n~~~\n## [77.0.0]\n~~~\n## Unreleased\nignore';
  const entries = packageReleaseNotes(body,'2.0.0','1.0.0')!;
  expect(entries).toHaveLength(1);expect(entries[0]?.markdown).toContain('## [99.0.0]');expect(entries[0]?.markdown).toContain('<script>');
  expect(entries[0]?.markdown).not.toContain('ignore');
});
it('bounds section work independently of file admission', () => {
  expect(()=>packageReleaseNotes('## 1.0.0\n'.repeat(1001),'1.0.0')).toThrow('section limit');
});
