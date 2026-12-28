interface Typography {
  ui: string;
  mono: string;
  uiWeight: number;
  monoWeight: number;
  chatSize?: number;
}

// A single installed font name, never CSS, a stack or a URL.
export function familyName(value: unknown): string {
  const name = typeof value === 'string' ? value.trim() : '';
  return /^[\p{L}\p{M}\p{N} ._+-]{1,80}$/u.test(name) ? name : '';
}

// Inlined in the head so an existing choice applies before the Web entry runs.
// This optional record doesn't reinterpret the v4 interface size/reading width.
function installTypography(readFamily: typeof familyName) {
  const key = 'ai-harness-typography-v1';
  const normalize = (raw: Partial<Typography> | null): Typography => {
    const weight = (value: unknown) => typeof value === 'number' && value >= 100 && value <= 600 && value % 100 === 0 ? value : 400;
    const size = raw?.chatSize;
    return { ui: readFamily(raw?.ui), mono: readFamily(raw?.mono), uiWeight: weight(raw?.uiWeight), monoWeight: weight(raw?.monoWeight),
      chatSize: typeof size === 'number' && Number.isInteger(size) && size >= 12 && size <= 24 ? size : undefined };
  };
  const read = () => {
    try { return normalize(JSON.parse(localStorage.getItem(key) ?? 'null')); }
    catch { return normalize(null); }
  };
  let current = read();
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach(listener => listener());
  const paint = () => {
    const { style } = document.documentElement;
    for (const kind of ['ui', 'mono'] as const) {
      const family = current[kind], weight = current[`${kind}Weight`];
      style.setProperty(`--font-${kind}`, family ? `${JSON.stringify(family)},` : '');
      style.setProperty(kind === 'ui' ? '--ui-weight' : '--font-mono-weight', weight === 400 ? '' : String(weight));
    }
    style.setProperty('--chat-size', current.chatSize === undefined ? '' : `${current.chatSize}px`);
    if (current.ui || current.mono || current.uiWeight !== 400 || current.monoWeight !== 400 || current.chatSize !== undefined) {
      const existing = document.getElementById('aih-appearance-palettes');
      window.aihLoadPalettes?.();
      if (!existing) document.getElementById('aih-appearance-palettes')?.addEventListener('load', notify, { once: true });
    }
    notify();
  };
  paint();
  window.addEventListener('storage', event => {
    if (event.key === key || event.key === null) { current = read(); paint(); }
  });
  return {
    getSnapshot: () => current,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    update(changes: Partial<Typography>) {
      current = normalize({ ...current, ...changes });
      try { localStorage.setItem(key, JSON.stringify(current)); } catch { /* Optional storage. */ }
      paint();
    },
  };
}

declare global { interface Window { aihTypography: ReturnType<typeof installTypography> } }
export function typographyInitScript(): string {
  return `window.aihTypography=(${installTypography.toString()})(${familyName.toString()});`;
}
