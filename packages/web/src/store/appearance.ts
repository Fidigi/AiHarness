// Existing stored IDs remain the AiHarness palettes, including System's pair.
export const themeRows = [
  ['reference-system'],
  ['reference-light', 'reference-mist', 'reference-lilac', 'reference-sand', 'reference-rose'],
  ['reference-dark', 'reference-pine', 'reference-dusk', 'reference-ember', 'reference-slate'],
  ['reference-contrast-light', 'reference-contrast-dark', 'reference-zenburn'],
  ['system', 'light', 'dark', 'mist', 'rose', 'pine'],
] as const;
export type ThemePreference = (typeof themeRows)[number][number];
const themes = themeRows.flat();
const keys = ['ai-harness-preferences-v4', 'ai-harness-preferences-v3', 'ai-harness-preferences-v2', 'ai-harness-preferences-v1'] as const;
export const [preferenceKey, ...legacyPreferenceKeys] = keys;

type Appearance = { theme: ThemePreference; contentWidth: number; fontSize: number };

// These functions are also inlined in the document head. First paint and
// React use the same validated appearance.
function readStored(keys: readonly string[]): { value: unknown; migrate: boolean } {
  for (const key of keys) {
    const raw = window.localStorage.getItem(key);
    if (raw !== null) return { value: JSON.parse(raw), migrate: key !== keys[0] };
  }
  return { value: null, migrate: false };
}

function normalizeAppearance(value: unknown, themes: readonly ThemePreference[]): Appearance {
  const saved = value !== null && typeof value === 'object' && !Array.isArray(value);
  const input = saved ? value as Partial<Appearance> : {};
  const number = (input: unknown) => typeof input === 'number' || typeof input === 'string' ? Number(input) : 0;
  return {
    theme: input.theme && themes.includes(input.theme) ? input.theme : saved ? 'system' : 'reference-system',
    contentWidth: Math.max(820, Math.min(2000, number(input.contentWidth) || (saved ? 1000 : 820))),
    fontSize: Math.max(12, Math.min(24, number(input.fontSize) || (saved ? 16 : 14))),
  };
}

function installPaletteStyles(href: string): void {
  if (document.getElementById('aih-appearance-palettes')) return;
  const link = document.createElement('link');
  link.id = 'aih-appearance-palettes';
  link.rel = 'stylesheet';
  link.href = href;
  link.setAttribute('blocking', 'render');
  document.head.append(link);
}

function paintAppearance(preferences: Appearance, load: () => void): void {
  const systemDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? true;
  const scheme = systemDark ? 'dark' : 'light';
  const { theme, contentWidth, fontSize } = preferences;
  const root = document.documentElement;
  root.dataset.theme = theme === 'system' ? scheme : theme === 'reference-system' ? 'reference-' + scheme : theme;
  if (!['light', 'dark', 'reference-light', 'reference-dark'].includes(root.dataset.theme)) load();
  root.style.setProperty('--content-width', `${contentWidth}px`);
  root.style.setProperty('--base-font-size', `${fontSize}px`);
}

export const readStoredPreferences = () => readStored(keys);
export const validatedAppearance = (value: unknown) => normalizeAppearance(value, themes);
declare global { interface Window { aihLoadPalettes?: () => void } }
// The HTML owns this loader so a saved alternate theme and the Settings swatches
// share one asset request, without adding it to a fresh System profile.
export const loadPaletteStyles = () => window.aihLoadPalettes?.();
export const applyAppearance = (appearance: Appearance) => paintAppearance(appearance, loadPaletteStyles);

export function appearanceInitScript(styles: string): string {
  return `(()=>{const load=window.aihLoadPalettes=()=>(${installPaletteStyles.toString()})(${JSON.stringify(styles)});let value=null;try{value=(${readStored.toString()})(${JSON.stringify(keys)}).value}catch{};(${paintAppearance.toString()})((${normalizeAppearance.toString()})(value,${JSON.stringify(themes)}),load)})();`;
}
