import type { PluginReleaseNoteEntry } from '../types/index.js';

type Version = readonly [number, number, number];

/** Like the pinned package headings, prereleases/build metadata share the numeric release bucket. */
function version(value: string): Version | undefined {
  const match = /^v?(\d+)\.(\d+)\.(\d+)/.exec(value.trim());
  if (!match) return undefined;
  const parts: Version = [Number(match[1]), Number(match[2]), Number(match[3])];
  return parts.every(Number.isSafeInteger) ? parts : undefined;
}
function compare(left: Version, right: Version): number {
  return left[0] - right[0] || left[1] - right[1] || left[2] - right[2];
}

export function compareReleaseVersions(left: string, right: string): number | undefined {
  const a = version(left), b = version(right);
  return a && b ? compare(a, b) : undefined;
}

/** Parse inert publisher text, never rewrite/generate notes or resolve links/assets. */
export function packageReleaseNotes(text: string, installed: string, after?: string): PluginReleaseNoteEntry[] | undefined {
  const upper = version(installed), lower = after === undefined ? undefined : version(after);
  if (!upper || after !== undefined && !lower) return undefined;
  const entries: PluginReleaseNoteEntry[] = [];
  let current: Version | undefined, lines: string[] = [], fence: { marker: string; length: number } | undefined;
  let sections = 0;
  const finish = () => {
    if (current && compare(current, upper) <= 0 && (!lower || compare(current, lower) > 0)) {
      entries.push({ version: current.join('.'), markdown: lines.join('\n').trim() });
    }
  };
  for (const line of text.replace(/^\ufeff/, '').split(/\r?\n/)) {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (marker) {
      if (!fence) fence = { marker: marker[1]![0]!, length: marker[1]!.length };
      else if (marker[1]![0] === fence.marker && marker[1]!.length >= fence.length && !marker[2]!.trim()) fence = undefined;
      lines.push(line); continue;
    }
    if (!fence && /^##[ \t]+/.test(line)) {
      finish(); lines = [];
      if (++sections > 1_000) throw new Error('Package changelog section limit exceeded.');
      const heading = /^##[ \t]+\[?(v?\d+\.\d+\.\d+)/.exec(line);
      current = heading ? version(heading[1]!) : undefined;
    }
    if (current) lines.push(line);
  }
  finish();
  return entries;
}
