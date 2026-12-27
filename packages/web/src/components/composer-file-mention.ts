export function composerFileMention(text: string, caret: number) {
  const match = /(^|\s)@(?:"((?:\\.|[^"\\])*)|([^\s"]*))$/u.exec(text.slice(0, caret));
  if (!match) return;
  const tail = text.slice(caret);
  const quoted = match[2] !== undefined;
  const rest = quoted ? /^(?:\\.|[^"\\])*"/u.exec(tail)?.[0] : /^[^\s"]*/u.exec(tail)?.[0];
  return {
    start: match.index + match[1]!.length,
    end: caret + (rest?.length ?? 0),
    query: (match[2] ?? match[3] ?? '').replace(/\\(["\\])/gu, '$1'),
  };
}
