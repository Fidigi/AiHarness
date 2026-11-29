// Source presentation only: keep the Server language and preview policy independent.
const grammars: Readonly<Record<string, string>> = {
  ts: 'typescript', tsx: 'tsx', mts: 'typescript', cts: 'typescript',
  js: 'javascript', jsx: 'jsx', mjs: 'javascript', cjs: 'javascript',
  py: 'python', rb: 'ruby', php: 'php', lua: 'lua', pl: 'perl', r: 'r',
  go: 'go', rs: 'rust', java: 'java', kt: 'kotlin', kts: 'kotlin', swift: 'swift',
  scala: 'scala', groovy: 'groovy', gradle: 'groovy', dart: 'dart', zig: 'zig',
  c: 'c', h: 'c', cpp: 'cpp', cc: 'cpp', cxx: 'cpp', hpp: 'cpp', hh: 'cpp', cs: 'csharp', mm: 'objectivec',
  ex: 'elixir', exs: 'elixir', hs: 'haskell', ml: 'ocaml', clj: 'clojure', nix: 'nix',
  html: 'markup', htm: 'markup', vue: 'markup', svelte: 'markup', astro: 'markup', svg: 'markup', xml: 'markup',
  css: 'css', scss: 'scss', less: 'less', json: 'json', jsonl: 'json', yaml: 'yaml', yml: 'yaml',
  toml: 'toml', ini: 'ini', cfg: 'ini', properties: 'properties', md: 'markdown', mdx: 'markdown', markdown: 'markdown', tex: 'latex',
  sh: 'bash', bash: 'bash', zsh: 'bash', fish: 'bash', ps1: 'powershell', psm1: 'powershell', bat: 'batch', cmd: 'batch',
  sql: 'sql', graphql: 'graphql', gql: 'graphql', proto: 'protobuf',
  dockerfile: 'dockerfile', tf: 'hcl', hcl: 'hcl', diff: 'diff', patch: 'diff', env: 'bash', gitignore: 'bash',
};

export function sourceGrammar(path: string): string | undefined {
  const name = path.slice(path.lastIndexOf('/') + 1).toLowerCase();
  if (name === 'dockerfile' || name.startsWith('dockerfile.')) return 'dockerfile';
  if (name === 'makefile' || name === 'gnumakefile') return 'makefile';
  if (name === '.env' || name.startsWith('.env.')) return 'bash';
  const dot = name.lastIndexOf('.');
  if (dot < 0) return undefined;
  const suffix = name.slice(dot + 1);
  return Object.hasOwn(grammars, suffix) ? grammars[suffix] : undefined;
}

export type SourceTone = 'comment' | 'string' | 'number' | 'keyword';
export type SourceToken = [text: string, tone?: SourceTone];

export function canHighlightSource(text: string): boolean {
  if (!text.length || text.length > 128 * 1024) return false;
  let lines = 1, width = 0;
  for (let index = 0; index < text.length; index++) {
    if (text.charCodeAt(index) === 10) {
      width = 0;
      if (++lines > 4_000) return false;
    } else if (++width > 4_096) return false;
  }
  return true;
}
