/** Only display hints (open marker / selected ID), scoped by the caller to cwd and parent. */
export function readSidePreference(key: string): string | undefined {
  try { const value = sessionStorage.getItem(key); return value && value.length <= 256 ? value : undefined; }
  catch { return; }
}

export function writeSidePreference(key: string, value?: string): void {
  try { if (value) sessionStorage.setItem(key, value); else sessionStorage.removeItem(key); }
  catch { /* Optional tab storage never blocks the editor. */ }
}
