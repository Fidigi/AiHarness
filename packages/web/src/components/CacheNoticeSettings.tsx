import { useEffect, useRef, useState } from 'react';
import type { TranscriptNoticeSettings } from '@ai-harness/core';
import { useI18n } from '../hooks/useI18n';
import { getConfigurationScope, updateConfigurationScope } from '../services/api';
import { publishNotice } from '../services/notices';
import { cacheNoticeMessages } from './cache-notice-messages';
import { settingsAdminMessage, type SettingsAdminMessage } from './settings-admin-messages';

/** Global presentation defaults; per-project overrides are stored in native scoped configuration. */
export function CacheNoticeSettings() {
  const { locale } = useI18n();
  const text = cacheNoticeMessages(locale);
  const mounted = useRef(false);
  const [settings, setSettings] = useState<Partial<TranscriptNoticeSettings>>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<SettingsAdminMessage>();
  useEffect(() => {
    mounted.current = true;
    let current = true;
    void getConfigurationScope('global').then(result => {
      if (!current) return;
      if (result.success && result.data) setSettings(result.data.values.notices ?? {});
      else setError('readFailed');
    });
    return () => { current = false; mounted.current = false; };
  }, []);
  return <details className="cache-notice-settings">
    <summary>{text.title}</summary>
    <p className="settings-help">{text.help}</p>
    {error && <p role="alert">{settingsAdminMessage(locale, error)}</p>}
    {(Object.keys(text.labels) as Array<keyof TranscriptNoticeSettings>).map(key => <div key={key}>
      <label><input type="checkbox" checked={settings?.[key] === true} disabled={!settings || busy}
        onChange={async event => {
          const next = event.target.checked;
          setBusy(true);
          const result = await updateConfigurationScope('global', { notices: { [key]: next } });
          const canonical = result.success ? result : await getConfigurationScope('global');
          if (!mounted.current) return;
          if (canonical.success && canonical.data) {
            setSettings(canonical.data.values.notices ?? {});
            setError(undefined);
          } else {
            setSettings(undefined);
            setError('readbackFailed');
          }
          if (!result.success) publishNotice(settingsAdminMessage(locale, 'saveFailed'), { level: 'error' });
          setBusy(false);
        }} />{text.labels[key]}</label>
    </div>)}
  </details>;
}
