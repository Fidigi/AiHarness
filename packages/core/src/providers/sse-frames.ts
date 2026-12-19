/** Incremental bounded SSE framing; never rescan an incomplete line across chunks. */
export function providerSseFrames(maxBytes: number, oversized: () => never) {
  let line = '', bytes = 0, pendingCR = false;
  let data: string[] = [], event = '';
  const charge = (count: number) => { bytes += count; if (bytes > maxBytes) oversized(); };
  const flush = () => {
    const frame = { event, data: data.join('\n') };
    event = ''; data = []; bytes = 0;
    return frame.data || frame.event ? frame : undefined;
  };
  const endLine = (width: number) => {
    charge(width);
    if (!line) return flush();
    if (line === 'data') data.push('');
    else if (line.startsWith('data:')) data.push(line[5] === ' ' ? line.slice(6) : line.slice(5));
    else if (line === 'event') event = '';
    else if (line.startsWith('event:')) event = line[6] === ' ' ? line.slice(7) : line.slice(6);
    line = '';
    return undefined;
  };
  const append = (text: string) => { charge(Buffer.byteLength(text)); line += text; };
  return function* (text: string, eof = false) {
    let start = 0;
    if (pendingCR && (text.length || eof)) {
      pendingCR = false;
      if (text.startsWith('\n')) start = 1;
      const payload = endLine(1 + start);
      if (payload) yield payload;
    }
    for (const match of text.matchAll(/\r\n|[\r\n]/g)) {
      const at = match.index, delimiter = match[0];
      if (at < start) continue;
      append(text.slice(start, at));
      start = at + delimiter.length;
      if (delimiter === '\r' && start === text.length && !eof) { pendingCR = true; break; }
      const payload = endLine(delimiter.length);
      if (payload) yield payload;
    }
    append(text.slice(start));
    if (eof) {
      if (line) endLine(0);
      const payload = flush();
      if (payload) yield payload;
    }
  };
}
