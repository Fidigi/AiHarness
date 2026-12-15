import { useEffect, useRef, useState } from 'react';
import type { PluginReleaseNotesStatus } from '@ai-harness/core';
import { pluginReleaseNotes } from '../services/api';

export function PluginReleaseNotes({ cwd, projectId, locale, revision }: { cwd?: string; projectId?: string; locale: string; revision?: string }) {
  const [notes, setNotes] = useState<PluginReleaseNotesStatus>();
  const [busy, setBusy] = useState(false), [failed, setFailed] = useState(false);
  const epoch = useRef(0);
  const fr = locale === 'fr';
  useEffect(() => {
    const generation = ++epoch.current;
    setNotes(undefined); setFailed(false); setBusy(true);
    void (async () => {
      let result = await pluginReleaseNotes({ cwd, projectId });
      if (generation !== epoch.current) return;
      if (result.success && result.data?.packages.some(pkg => pkg.firstEncounter)) {
        const initialized = await pluginReleaseNotes({ cwd, projectId }, 'initialize');
        if (generation !== epoch.current) return;
        if (initialized.success) result = initialized;
        else result = { ...result, success: false };
      }
      setNotes(result.data); setFailed(!result.success); setBusy(false);
    })();
    return () => { ++epoch.current; };
  }, [cwd, projectId, revision]);
  const acknowledge = async (key: string, receipt: string) => {
    const generation = epoch.current;
    setBusy(true); setFailed(false);
    const result = await pluginReleaseNotes({ cwd, projectId, key, receipt }, 'acknowledge');
    if (generation !== epoch.current) return;
    if (result.success) setNotes(result.data); else setFailed(true);
    setBusy(false);
  };
  return <section aria-label={fr ? 'Notes des plugins' : 'Plugin release notes'}>
    <h4>{fr ? 'Notes des plugins' : 'Plugin release notes'}{notes && ` (${notes.packages.filter(pkg => pkg.unreadEntries.length).length} ${fr ? 'non lus' : 'unread'})`}</h4>
    <p>{fr ? 'Notes facultatives fournies par les auteurs des plugins.' : 'Optional notes supplied by plugin authors.'}</p>
    {failed && <p role="alert">{fr ? 'Notes indisponibles ou modifiées. Actualisez avant de réessayer.' : 'Notes unavailable or changed. Refresh before trying again.'}</p>}
    {notes?.truncated && <p role="status">{fr ? 'Liste limitée ; certains packages ne sont pas affichés.' : 'Bounded list; some packages are not displayed.'}</p>}
    {notes?.packages.filter(pkg => pkg.state === 'available').map(pkg => <details key={pkg.key}>
      <summary>{pkg.packageName ?? pkg.source} — {pkg.version}{pkg.unreadEntries.length ? (fr ? ' — non lu' : ' — unread') : ''}</summary>
      <pre style={{ whiteSpace: 'pre-wrap', maxHeight: 400, overflow: 'auto' }}>{pkg.entries.map(entry => entry.markdown).join('\n\n')}</pre>
      <button type="button" disabled={busy} onClick={() => void acknowledge(pkg.key, pkg.receipt)}>{fr ? 'Marquer comme lu' : 'Mark as read'}</button>
    </details>)}
  </section>;
}
