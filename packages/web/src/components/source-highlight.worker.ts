import { highlightSource } from './source-highlighting';

self.addEventListener('message', (event: MessageEvent<{ source: string; grammar: string }>) => {
  const { source, grammar } = event.data;
  try { self.postMessage(highlightSource(source, grammar)); }
  catch { self.postMessage(undefined); }
});
