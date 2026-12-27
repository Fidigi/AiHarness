import { useEffect, useState } from 'react';
import { defaultKeybindings, shortcutActions, type Keybindings } from '../services/keyboard';
import { applyAppearance, legacyPreferenceKeys, preferenceKey, readStoredPreferences, validatedAppearance, type ThemePreference } from './appearance';
export type SendMode = 'enter' | 'mod-enter';
export interface BrowserPreferences {
  version: 4;
  theme: ThemePreference;
  sendMode: SendMode;
  contentWidth: number;
  fontSize: number;
  reasoningOpen: boolean;
  sound: boolean;
  soundVolume: number;
  soundEvents: { completion: boolean; attention: boolean };
  notifications: boolean;
  pushNotifications: boolean;
  notificationEvents: { completion: boolean; attention: boolean };
  pushEvents: { completion: boolean; attention: boolean };
  selectionActions: boolean;
  filesOpen: boolean;
  sidebarVisible: boolean;
  lastSettingsSection: string;
  keybindings: Keybindings;
}

const EVENT = 'aih-preferences';
const defaults: BrowserPreferences = {
  version: 4,
  ...validatedAppearance(null),
  sendMode: 'enter',
  reasoningOpen: false,
  sound: false,
  soundVolume: 0.25,
  soundEvents: { completion: true, attention: true },
  notifications: false,
  pushNotifications: false,
  notificationEvents: { completion: true, attention: true },
  pushEvents: { completion: true, attention: true },
  selectionActions: true,
  filesOpen: true,
  sidebarVisible: true,
  lastSettingsSection: 'appearance',
  keybindings: defaultKeybindings,
};

function validated(value: unknown): BrowserPreferences {
  if (!value || typeof value !== 'object') return defaults;
  const input = value as Partial<BrowserPreferences>;
  const keybindings = { ...defaultKeybindings };
  if (input.keybindings && typeof input.keybindings === 'object') {
    for (const action of shortcutActions) {
      const chord = input.keybindings[action];
      if (typeof chord === 'string' && chord.length > 0 && chord.length < 64) keybindings[action] = chord;
    }
  }
  return {
    version: 4,
    ...validatedAppearance(input),
    sendMode: input.sendMode === 'mod-enter' ? 'mod-enter' : defaults.sendMode,
    reasoningOpen: input.reasoningOpen === true,
    sound: input.sound === true,
    soundVolume: typeof input.soundVolume === 'number'
      ? Math.max(0, Math.min(1, input.soundVolume)) : defaults.soundVolume,
    soundEvents: input.soundEvents && typeof input.soundEvents === 'object'
      ? { ...defaults.soundEvents, ...input.soundEvents } : defaults.soundEvents,
    notifications: input.notifications === true,
    pushNotifications: input.pushNotifications === true,
    notificationEvents: input.notificationEvents && typeof input.notificationEvents === 'object'
      ? { ...defaults.notificationEvents, ...input.notificationEvents } : defaults.notificationEvents,
    pushEvents: input.pushEvents && typeof input.pushEvents === 'object'
      ? { ...defaults.pushEvents, ...input.pushEvents }
      : input.notificationEvents && typeof input.notificationEvents === 'object'
        ? { ...defaults.pushEvents, ...input.notificationEvents } : defaults.pushEvents,
    selectionActions: input.selectionActions !== false,
    filesOpen: input.filesOpen !== false,
    sidebarVisible: input.sidebarVisible !== false,
    lastSettingsSection: typeof input.lastSettingsSection === 'string' && /^[a-z-]{1,40}$/.test(input.lastSettingsSection)
      ? input.lastSettingsSection : defaults.lastSettingsSection,
    keybindings,
  };
}

export function readPreferences(): BrowserPreferences {
  try {
    const { value, migrate } = readStoredPreferences();
    const preferences = validated(value);
    if (migrate) {
      try { window.localStorage.setItem(preferenceKey, JSON.stringify(preferences)); } catch { /* Migration is best effort. */ }
    }
    return preferences;
  } catch {
    return defaults;
  }
}

export function writePreferences(preferences: BrowserPreferences): void {
  const next = validated(preferences);
  try { window.localStorage.setItem(preferenceKey, JSON.stringify(next)); } catch { /* Optional storage. */ }
  applyAppearance(next);
  window.dispatchEvent(new CustomEvent(EVENT, { detail: next }));
}

export function usePreferences(): [BrowserPreferences, (changes: Partial<BrowserPreferences>) => void] {
  const [preferences, setPreferences] = useState<BrowserPreferences>(readPreferences);
  useEffect(() => {
    let current = preferences;
    applyAppearance(current);
    const update = (next: BrowserPreferences) => { current = next; setPreferences(next); };
    const custom = (event: Event) => update(validated((event as CustomEvent).detail));
    const storage = (event: StorageEvent) => {
      if (event.key !== null && event.key !== preferenceKey && !legacyPreferenceKeys.some(key => key === event.key)) return;
      const next = readPreferences();
      applyAppearance(next);
      update(next);
    };
    const media = window.matchMedia?.('(prefers-color-scheme: dark)');
    const system = () => {
      if (current.theme.endsWith('system')) applyAppearance(current);
    };
    window.addEventListener(EVENT, custom);
    window.addEventListener('storage', storage);
    media?.addEventListener('change', system);
    return () => {
      window.removeEventListener(EVENT, custom);
      window.removeEventListener('storage', storage);
      media?.removeEventListener('change', system);
    };
  }, []); // Preferences update through the custom event below.
  return [preferences, changes => {
    const next = validated({ ...preferences, ...changes, version: 4 });
    // Own writes must update this hook even before its passive subscription exists.
    setPreferences(next);
    writePreferences(next);
  }];
}
