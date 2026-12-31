import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../hooks/useI18n';
import { apiFetch } from '../services/api-transport';

const prefix = '/api/llama-router';
const labels = {
  en: { title: 'llama.cpp router', refresh: 'Refresh models', load: 'Load', unload: 'Unload', confirm: 'Confirm', back: 'Back',
    error: 'The request was refused or the service is unavailable. Refresh before trying again.', accepted: 'Router accepted the request.',
    search: 'Search Hugging Face GGUF models', searchButton: 'Search', inspect: 'Choose repository', quant: 'Quantization', download: 'Download',
    cancel: 'Cancel download', gated: 'This repository requires access. The llama.cpp server needs a Hugging Face token with access.',
    warning: 'This router may be shared with other clients.', empty: 'No models reported by the router.', pending: 'Waiting for the router…',
    states: { accepted: 'Requested', downloading: 'Downloading', complete: 'Complete', failed: 'Failed', 'cancel-requested': 'Cancel requested',
      cancelled: 'Cancelled', expired: 'Status expired', unloaded: 'Unloaded', loading: 'Loading', loaded: 'Loaded', sleeping: 'Sleeping' } },
  fr: { title: 'Routeur llama.cpp', refresh: 'Actualiser les modèles', load: 'Charger', unload: 'Décharger', confirm: 'Confirmer', back: 'Retour',
    error: 'La demande est refusée ou le service est indisponible. Actualisez avant de réessayer.', accepted: 'Le routeur a accepté la demande.',
    search: 'Rechercher des modèles GGUF sur Hugging Face', searchButton: 'Rechercher', inspect: 'Choisir le dépôt', quant: 'Quantification', download: 'Télécharger',
    cancel: 'Annuler le téléchargement', gated: 'Ce dépôt requiert un accès. Le serveur llama.cpp doit disposer d’un jeton Hugging Face autorisé.',
    warning: 'Le routeur peut être partagé avec d’autres clients.', empty: 'Le routeur ne signale aucun modèle.', pending: 'En attente du routeur…',
    states: { accepted: 'Demandé', downloading: 'Téléchargement', complete: 'Terminé', failed: 'Échec', 'cancel-requested': 'Annulation demandée',
      cancelled: 'Annulé', expired: 'État expiré', unloaded: 'Déchargé', loading: 'Chargement', loaded: 'Chargé', sleeping: 'En veille' } },
};

type Status = keyof typeof labels.en.states;
interface Download { id: string; model: string; state: Status }
interface Model { id: string; status: Status; failed?: true }
interface Details { gated: false | 'manual' | 'auto'; quantizations: Array<{ name: string; bytes?: number }> }
interface Intent { label: string; target: string; path: string; body: object }
const ongoing = (job: Download | undefined) => job && ['accepted', 'downloading', 'cancel-requested'].includes(job.state);

async function request<T>(path: string, signal: AbortSignal, body?: object): Promise<T> {
  const response = await apiFetch(prefix + path, { signal, ...(body ? { method: 'POST',
    headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}) });
  if (!response.ok) throw new Error();
  return response.json() as Promise<T>;
}

export default function LlamaRouterSettings() {
  const { locale } = useI18n();
  const text = labels[locale];
  const operation = useRef<AbortController | undefined>(undefined);
  const [connection, setConnection] = useState<{ configured: boolean; hub?: true }>();
  const [models, setModels] = useState<Model[]>();
  const [job, setJob] = useState<Download>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [intent, setIntent] = useState<Intent>();
  const [query, setQuery] = useState('');
  const [repositories, setRepositories] = useState<string[]>();
  const [details, setDetails] = useState<Details & { repository: string }>();
  const [quantization, setQuantization] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    void request<{ configured: boolean; hub?: true }>('/connection', controller.signal)
      .then(value => { if (!controller.signal.aborted) setConnection(value); }).catch(() => {});
    return () => { controller.abort(); operation.current?.abort(); };
  }, []);

  async function catalog(signal: AbortSignal, polling = false) {
    const result = await request<{ models: Model[]; download?: Download }>('/models', signal);
    if (!signal.aborted && (!polling || !operation.current)) { setModels(result.models); setJob(result.download); }
  }
  useEffect(() => {
    if (!ongoing(job) || busy) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      if (operation.current) return;
      void catalog(controller.signal, true).catch(() => {
        if (!controller.signal.aborted && !operation.current) setNotice(text.error);
      });
    }, 2_000);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [job, busy, text]);

  function run(work: (signal: AbortSignal) => Promise<void>) {
    if (operation.current) return;
    const controller = new AbortController(); operation.current = controller;
    setBusy(true); setNotice('');
    void work(controller.signal).catch(() => {
      if (!controller.signal.aborted) setNotice(text.error);
    }).finally(() => {
      if (operation.current === controller) operation.current = undefined;
      if (!controller.signal.aborted) setBusy(false);
    });
  }
  function confirm() {
    if (!intent) return;
    const selected = intent;
    setIntent(undefined);
    run(async signal => {
      const result = await request<{ download?: Download }>(selected.path, signal, selected.body);
      if (signal.aborted) return;
      if (result.download) setJob(result.download);
      setNotice(text.accepted);
      await catalog(signal);
    });
  }
  if (!connection?.configured) return null;
  return <section className="settings-section llama-router-settings" aria-label={text.title}>
    <div className="model-setting-heading">
      <h3>{text.title}</h3>
      <button type="button" aria-disabled={busy} onClick={() => run(catalog)}>{text.refresh}</button>
    </div>
    {(busy || notice) && <p role="status">{busy ? text.pending : notice}</p>}
    {models?.length === 0 && <p>{text.empty}</p>}
    {!!models?.length && <ul className="llama-router-models">{models.map(model => {
      const action = model.status === 'unloaded' ? 'load' : model.status === 'loaded' || model.status === 'sleeping' ? 'unload' : undefined;
      return <li key={model.id}>
        <span><code>{model.id}</code> — {text.states[model.failed ? 'failed' : model.status]}</span>
        {action && <button type="button" disabled={busy} onClick={() => setIntent({ label: text[action], target: model.id,
          path: '/models/action', body: { action, model: model.id, confirm: true } })}>{text[action]}</button>}
      </li>;
    })}</ul>}
    {connection.hub && <>
      <form onSubmit={event => { event.preventDefault(); setDetails(undefined); setRepositories(undefined); run(async signal => {
        const result = await request<{ repositories: string[] }>('/hub/search', signal, { query: query.trim() });
        if (!signal.aborted) setRepositories(result.repositories);
      }); }}>
        <label>{text.search} <input value={query} maxLength={128} onChange={event => setQuery(event.target.value)} disabled={busy} /></label>{' '}
        <button disabled={busy || !query.trim()}>{text.searchButton}</button>
      </form>
      {repositories && <ul aria-label={text.inspect}>{repositories.map(repository => <li key={repository}>
        <button type="button" disabled={busy} onClick={() => { setDetails(undefined); setQuantization(''); run(async signal => {
          const result = await request<Details>('/hub/details', signal, { repository });
          if (!signal.aborted) setDetails({ ...result, repository });
        }); }}>{repository}</button>
      </li>)}</ul>}
      {details && <div>
        {details.gated && <p>{text.gated}</p>}
        <label>{text.quant} <select disabled={busy} value={quantization} onChange={event => setQuantization(event.target.value)}>
          <option value="">—</option>{details.quantizations.map(row => <option key={row.name} value={row.name}>{row.name}
            {row.bytes !== undefined ? ` · ${new Intl.NumberFormat(locale, { style: 'unit', unit: 'byte', notation: 'compact' }).format(row.bytes)}` : ''}
          </option>)}
        </select></label>{' '}
        <button type="button" disabled={busy || !quantization || Boolean(ongoing(job))} onClick={() => setIntent({ label: text.download,
          target: `${details.repository}:${quantization}`, path: '/downloads', body: { repository: details.repository, quantization,
            confirm: true, ...(details.gated ? { confirmGated: true } : {}) } })}>{text.download}</button>
      </div>}
    </>}
    {job && <p role="status">{job.model} — {text.states[job.state]}{' '}
      {job.state === 'downloading' && <button type="button" disabled={busy} onClick={() => setIntent({ label: text.cancel, target: job.model,
        path: `/downloads/${encodeURIComponent(job.id)}/cancel`, body: { confirm: true } })}>{text.cancel}</button>}
    </p>}
    {intent && <fieldset><legend>{intent.label}: {intent.target}</legend>
      <p>{text.warning}</p>
      <button type="button" disabled={busy} onClick={confirm}>{text.confirm}</button>{' '}
      <button type="button" onClick={() => setIntent(undefined)}>{text.back}</button>
    </fieldset>}
  </section>;
}
