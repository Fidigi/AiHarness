// Only this audited shell runs with DOM access. Package code runs in its
// opaque-origin worker, which cannot navigate even its containing frame.
// Keep the isolated bootstrap as source: a bundled dynamic import would
// reference the host's preload helper, which is deliberately not in the worker.
const workerMain = `async moduleUrl => {
  const entry = await import(moduleUrl);
  let revision = -1;
  const renderer = entry.mount({ render: nodes => self.postMessage(JSON.stringify({ kind: 'view', revision, nodes })) });
  self.onmessage = event => {
    const message = event.data;
    if (message.kind === 'update') {
      revision = message.revision;
      renderer.update(message.state, message.theme);
    } else if (message.kind === 'action' && message.revision === revision) {
      const answer = renderer.input?.(message.action, message.value);
      if (answer !== undefined) self.postMessage(JSON.stringify({ kind: 'intent', revision, id: message.id, answer }));
    }
  };
  self.postMessage('{"kind":"loaded"}');
}`;

function shell(workerBody: string) {
  const root = document.querySelector<HTMLElement>('main')!;
  let worker: Worker | undefined, origin = '', channel = '', revision = -1, rendered = -1;
  let pending: { id: number; revision: number } | undefined, counter = 0;
  let latest: unknown, loaded = false, started = false, failed = false;
  const send = (kind: string, extra?: object) => parent.postMessage({ kind, channel, ...extra }, origin);
  const reject = () => { if (!failed) { failed = true; worker?.terminate(); send('failed'); } };
  const tags = 'section div p span strong em small pre h2 h3 ul li label input textarea button output'.split(' ');
  function display(tree: unknown) {
    let count = 0;
    const node = (raw: unknown, depth: number): Node => {
      if (++count > 160 || depth > 12) throw new Error('View limit');
      if (typeof raw === 'string') return document.createTextNode(raw);
      const input = raw as { tag: string; children?: unknown[]; text?: string; label?: string; action?: string; value?: string; layout?: string; disabled?: boolean };
      if (!input || !tags.includes(input.tag)) throw new Error('Unsupported element');
      const el = document.createElement(input.tag);
      if (typeof input.label === 'string') el.setAttribute('aria-label', input.label);
      if (typeof input.text === 'string') el.textContent = input.text;
      if (input.layout === 'row' || input.layout === 'grid') el.className = input.layout;
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLButtonElement) el.disabled = input.disabled === true;
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) el.value = typeof input.value === 'string' ? input.value : '';
      if (el instanceof HTMLButtonElement) el.type = 'button';
      if (typeof input.action === 'string' && input.action.length <= 120
        && (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLButtonElement)) {
        el.dataset.action = input.action;
        el.addEventListener(el instanceof HTMLButtonElement ? 'click' : 'input', event => {
          if (!event.isTrusted || rendered !== revision || failed) return;
          const id = ++counter;
          pending = { id, revision };
          worker?.postMessage({ kind: 'action', id, revision, action: input.action, value: el instanceof HTMLButtonElement ? undefined : el.value });
        });
      }
      if (input.children !== undefined) {
        if (!Array.isArray(input.children)) throw new Error('Invalid children');
        for (const child of input.children) el.append(node(child, depth + 1));
      }
      return el;
    };
    const focused = (document.activeElement as HTMLElement | null)?.dataset.action;
    root.replaceChildren(node(tree, 0));
    if (focused) [...root.querySelectorAll<HTMLElement>('[data-action]')].find(el => el.dataset.action === focused)?.focus();
  }
  let messages = 0, rateStart = 0;
  addEventListener('message', event => {
    if (event.source !== parent || !event.data || typeof event.data !== 'object' || failed) return;
    const message = event.data;
    if (!started && message.kind === 'init' && typeof message.source === 'string' && message.source.length <= 262144) {
      origin = event.origin; channel = message.channel; started = true;
      try {
        const source = URL.createObjectURL(new Blob([message.source], { type: 'text/javascript' }));
        const bootstrap = URL.createObjectURL(new Blob([
          `(${workerBody})(${JSON.stringify(source)}).catch(()=>self.postMessage('{"kind":"failed"}'))`,
        ], { type: 'text/javascript' }));
        // Chromium's opaque-origin module-worker entry fetch fails. A classic
        // bootstrap can import the ESM blob under the exact same inherited CSP.
        worker = new Worker(bootstrap);
        worker.onerror = reject;
        worker.onmessage = reply => {
          const now = performance.now();
          if (now - rateStart > 1000) { rateStart = now; messages = 0; }
          if (++messages > 100 || typeof reply.data !== 'string' || reply.data.length > 32768) { reject(); return; }
          try {
            const payload = JSON.parse(reply.data);
            if (payload.kind === 'failed') { reject(); return; }
            if (payload.kind === 'loaded' && !loaded) {
              loaded = true; URL.revokeObjectURL(source); URL.revokeObjectURL(bootstrap);
              if (latest) worker?.postMessage(latest);
            } else if (payload.kind === 'view' && payload.revision === revision) {
              display(payload.nodes); rendered = revision;
              send('ready', { height: root.getBoundingClientRect().height + 2 });
            } else if (payload.kind === 'intent' && pending?.id === payload.id && pending?.revision === revision && payload.revision === revision) {
              pending = undefined;
              send('intent', { revision, answer: JSON.stringify(payload.answer) });
            }
          } catch { reject(); }
        };
      } catch { reject(); }
    } else if (started && event.origin === origin && message.channel === channel && message.kind === 'update') {
      revision = message.revision; pending = undefined;
      const theme = message.theme;
      root.style.setProperty('--surface', theme.surface);
      root.style.setProperty('--text', theme.text);
      root.style.setProperty('--accent', theme.accent);
      document.documentElement.style.colorScheme = theme.scheme;
      latest = { kind: 'update', revision, state: message.state, theme };
      if (loaded) worker?.postMessage(latest);
    }
  });
  addEventListener('keydown', event => {
    if (started && event.isTrusted && event.key === 'Escape') send('escape');
  });
}

export const webComponentShell = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' blob:; worker-src blob:; style-src 'unsafe-inline'; connect-src 'none'; base-uri 'none'; form-action 'none'">
<style>html{font:15px system-ui}body{margin:0}main{box-sizing:border-box;padding:.6rem;line-height:1.4;background:var(--surface);color:var(--text);overflow-wrap:anywhere}button,input,textarea{font:inherit;max-width:100%;margin:.15rem;box-sizing:border-box}button{padding:.35rem .65rem}button:focus-visible,input:focus-visible,textarea:focus-visible{outline:2px solid var(--accent)}p,h2,h3{margin:.25rem 0}.row,.grid{gap:.3rem}.row{display:flex;flex-wrap:wrap}.grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr))}@media(pointer:coarse){button,input{min-height:44px}}</style>
<main></main><script>(${shell.toString()})(${JSON.stringify(workerMain)})</script>`;
