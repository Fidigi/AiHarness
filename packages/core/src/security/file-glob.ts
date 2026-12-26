import { Minimatch } from 'minimatch';

const MAX_EXPANSIONS = 100_000;

// The brace expander can return a prefix rather than throw. Bound its work before
// compilation: a missing alternative in an exclusion could admit executable code.
function checkExpansion(pattern: string): void {
  if (!pattern.includes('{')) return;
  const stack: { start: number; alternatives: number; product: number }[] = [];
  let product = 1;
  let groups = 0;
  // Minimatch 11.0.9 compiles simple, safe integer ranges of >=100 values as
  // one matcher. Inside classes and extglobs it can fall back to enumeration.
  const compact = !/[[(]/u.test(pattern);
  for (const token of pattern.matchAll(/\[[{}]\]|[{},]/gu)) {
    if (token[0] === '{') {
      if (++groups > 1_000 || stack.length >= 100) throw new RangeError();
      stack.push({ start: token.index + 1, alternatives: 0, product });
      product = 1;
    } else if (token[0] === ',' && stack.length) {
      stack[stack.length - 1]!.alternatives += product;
      product = 1;
    } else if (token[0] === '}' && stack.length) {
      const group = stack.pop()!;
      const body = pattern.slice(group.start, token.index);
      const range = /^([+-]?\d+|[a-zA-Z])\.\.([+-]?\d+|[a-zA-Z])(?:\.\.([+-]?\d+))?$/u.exec(body);
      if (range) {
        const number = (value: string) => /^[a-zA-Z]$/u.test(value) ? value.charCodeAt(0) : Number(value);
        const from = number(range[1]!), to = number(range[2]!), step = Math.abs(Number(range[3] ?? 1)) || 1;
        if (![from, to, step].every(Number.isSafeInteger)) throw new RangeError();
        const count = Math.floor(Math.abs(to - from) / step) + 1;
        const optimized = compact && count >= 100 && pattern[group.start - 2] !== '$' && /^-?\d+\.\.-?\d+$/u.test(body);
        product = optimized ? 1 : count;
      }
      product = group.product * (group.alternatives + product);
      if (product > MAX_EXPANSIONS || product * pattern.length > 4_000_000) throw new RangeError();
    }
  }
}

/** Compile once per selection with Node's path.matchesGlob options, not shell negation or comments. */
export function compileFileGlob(pattern: string, style: 'native' | 'posix' = 'native'): (candidate: string) => boolean {
  try {
    checkExpansion(pattern);
    const matcher = new Minimatch(pattern, {
      platform: style === 'native' && process.platform === 'win32' ? 'win32' : 'linux',
      nocase: process.platform === 'darwin' || process.platform === 'win32', nocaseMagicOnly: true,
      windowsPathsNoEscape: true, nonegate: true, nocomment: true, optimizationLevel: 2,
      braceExpandMax: MAX_EXPANSIONS,
    });
    if (matcher.set.length !== matcher.globParts.length || matcher.set.some(row => row.filter(part => typeof part === 'symbol').length > 200)) {
      throw new RangeError();
    }
    return candidate => matcher.match(candidate);
  } catch {
    throw new Error('Invalid glob pattern or expansion limit exceeded.');
  }
}
