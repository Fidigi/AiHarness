/** Space separates literal terms; quotes at a term boundary keep an exact phrase.
 * An unfinished phrase consumes the rest so type-ahead works before the final quote. */
export function sessionSearchTerms(query: string, syntax: 'terms' | 'literal'): RegExp[] {
  const literal = (term: string) => new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'iu');
  if (syntax === 'literal') return [literal(query)];
  const terms = new Set<string>();
  let word = '', quoted = false;
  const finish = () => { if (word) terms.add(word); word = ''; };
  for (const char of query) {
    if (char === '"' && (quoted || !word)) {
      if (quoted) finish();
      quoted = !quoted;
    } else if (!quoted && /\s/u.test(char)) finish();
    else word += char;
  }
  finish();
  if (!terms.size) terms.add(query);
  return [...terms].map(literal);
}
