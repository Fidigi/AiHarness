import { useEffect, useState } from 'react';
import type { ScopedConfigurationValues } from '@ai-harness/core';
import { useI18n } from '../hooks/useI18n';
import { getConfigurationScope, updateConfigurationScope } from '../services/api';
import { settingsAdminMessage } from './settings-admin-messages';

export function QueueDeliverySettings() {
  const { locale } = useI18n();
  const fr = locale === 'fr';
  const [values, setValues] = useState<ScopedConfigurationValues>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<'readFailed' | 'saveFailed'>();
  useEffect(() => {
    let live = true;
    void getConfigurationScope('global').then(result => {
      if (!live) return;
      if (result.success && result.data) setValues(result.data.values);
      else setError('readFailed');
    });
    return () => { live = false; };
  }, []);
  return <details className="cache-notice-settings">
    <summary>{fr ? 'Livraison des messages en attente' : 'Queued message delivery'}</summary>
    <p className="settings-help">{fr ? 'Valeurs serveur. Les réglages agent du projet approuvé restent prioritaires.'
      : 'Server defaults. Trusted project agent settings still take precedence.'}</p>
    <p className="settings-help" role="status">{busy ? fr ? 'Enregistrement sur le serveur…' : 'Saving to the server…'
      : !values && !error ? fr ? 'Chargement…' : 'Loading…' : null}</p>
    {error && <p role="alert">{error === 'readFailed' ? settingsAdminMessage(locale, error)
      : fr ? 'Enregistrement non confirmé. La dernière valeur lue est affichée.'
        : 'Save not confirmed. Showing the last known value.'}</p>}
    <div className="preference-grid">
      {([['steeringMode', fr ? 'Redirection' : 'Steering'], ['followUpMode', fr ? 'Suivi' : 'Follow-up']] as const).map(([key, label]) => (
        <label key={key}>{label}<select aria-label={label} value={values?.[key] ?? ''} disabled={!values} aria-disabled={busy} onChange={async event => {
          if (busy) return;
          const mode = event.target.value as 'one-at-a-time' | 'all' | '';
          setError(undefined);
          setBusy(true);
          const result = await updateConfigurationScope('global', { [key]: mode || null });
          setBusy(false);
          if (result.success && result.data) { setValues(result.data.values); setError(undefined); }
          else setError('saveFailed');
        }}>
          <option value="">{fr ? 'Réglage agent' : 'Agent default'}</option>
          <option value="one-at-a-time">{fr ? 'Un par un' : 'One at a time'}</option>
          <option value="all">{fr ? 'Tous ensemble' : 'All together'}</option>
        </select></label>
      ))}
    </div>
  </details>;
}
