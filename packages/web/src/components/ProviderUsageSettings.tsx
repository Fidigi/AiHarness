import { useEffect, useId, useRef, useState } from 'react';
import type { AccountUsageMetric, AccountUsageReport, AccountUsageWindow, ProviderUsageConnection, ProviderUsageId, ProviderUsageResult } from '@ai-harness/core';
import { useI18n } from '../hooks/useI18n';
import { apiFetch } from '../services/api-transport';

const providers: Record<ProviderUsageId, string> = {
  'openai-codex': 'OpenAI Codex', deepseek: 'DeepSeek', openrouter: 'OpenRouter', moonshotai: 'Moonshot AI',
  'moonshotai-cn': 'Moonshot AI CN', minimax: 'MiniMax', 'minimax-cn': 'MiniMax CN',
  'vercel-ai-gateway': 'Vercel AI Gateway', 'opencode-go': 'OpenCode Go', 'kimi-coding': 'Kimi Coding',
};
const copy = {
  en: { title: 'Account usage and balances', intro: 'Reported by the provider, not estimated from conversations. Check sends the selected connection’s credential from the server only to its official account endpoint. Nothing is queried automatically.',
    provider: 'Account usage provider', connection: 'Configured connection', check: 'Check account usage', unavailable: 'Account usage unavailable for this connection.',
    error: 'Account usage query failed.', checking: 'Checking account usage…', loading: 'Loading configured connections…', captured: 'Checked at', stale: 'Stale result', reset: 'Resets at',
    used: 'Used', remaining: 'Remaining', limit: 'Limit', unlimited: 'Unlimited', available: 'Available', notAvailable: 'Unavailable', minutes: 'min',
    metric: { balance: 'Balance', granted: 'Granted balance', 'topped-up': 'Topped-up balance', cash: 'Cash balance', voucher: 'Voucher balance', credit: 'Credit balance',
      spent: 'Total usage', daily: 'Today', weekly: 'This week', monthly: 'This month', availability: 'API calls', credits: 'Credits', parallel: 'Parallel requests' },
    window: { primary: 'Primary window', secondary: 'Secondary window', rolling: 'Rolling window', weekly: 'Weekly window', monthly: 'Monthly window',
      overall: 'Overall quota', limit: 'Quota window', 'key-limit': 'Key limit' } },
  fr: { title: 'Usage et soldes du compte', intro: 'Données du fournisseur, pas des estimations tirées des conversations. La consultation envoie l’identifiant de la connexion choisie depuis le serveur, uniquement au service de compte officiel. Rien n’est consulté automatiquement.',
    provider: 'Fournisseur du compte', connection: 'Connexion configurée', check: 'Consulter l’usage du compte', unavailable: 'Usage du compte indisponible pour cette connexion.',
    error: 'La consultation de l’usage a échoué.', checking: 'Consultation de l’usage…', loading: 'Chargement des connexions configurées…', captured: 'Consulté à', stale: 'Résultat périmé', reset: 'Renouvellement',
    used: 'Utilisé', remaining: 'Restant', limit: 'Limite', unlimited: 'Illimité', available: 'Disponible', notAvailable: 'Indisponible', minutes: 'min',
    metric: { balance: 'Solde', granted: 'Solde offert', 'topped-up': 'Solde rechargé', cash: 'Solde en espèces', voucher: 'Bons', credit: 'Solde de crédit',
      spent: 'Usage total', daily: 'Aujourd’hui', weekly: 'Cette semaine', monthly: 'Ce mois-ci', availability: 'Appels API', credits: 'Crédits', parallel: 'Requêtes parallèles' },
    window: { primary: 'Fenêtre principale', secondary: 'Fenêtre secondaire', rolling: 'Fenêtre glissante', weekly: 'Fenêtre hebdomadaire', monthly: 'Fenêtre mensuelle',
      overall: 'Quota global', limit: 'Fenêtre de quota', 'key-limit': 'Limite de la clé' } },
} as const;

export default function ProviderUsageSettings() {
  const { locale } = useI18n();
  const language = locale === 'fr' ? 'fr' : 'en';
  const [open, setOpen] = useState(false);
  return <details className="settings-section provider-usage-settings" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{copy[language].title}</summary>
    {open && <AccountUsage language={language} />}
  </details>;
}

const STALE_MS = 5 * 60_000;
type Reading = { status: 'idle' | 'checking' | 'unavailable' | 'error' | 'ready'; report?: AccountUsageReport };
function AccountUsage({ language }: { language: keyof typeof copy }) {
  const labels = copy[language], id = useId();
  const [providersList, setProvidersList] = useState<ProviderUsageConnection[]>();
  const [listError, setListError] = useState(false);
  const [provider, setProvider] = useState<ProviderUsageId>('openai-codex');
  const [connection, setConnection] = useState('');
  const [reading, setReading] = useState<Reading>({ status: 'idle' });
  const [stale, setStale] = useState(false);
  const request = useRef<AbortController | undefined>(undefined);
  useEffect(() => {
    const controller = new AbortController();
    void apiFetch('/api/provider-usage/connections', { signal: controller.signal }).then(async response => {
      if (!response.ok) throw new Error();
      const list = await response.json() as ProviderUsageConnection[];
      if (!controller.signal.aborted) setProvidersList(list);
    }).catch(() => { if (!controller.signal.aborted) setListError(true); });
    return () => { controller.abort(); request.current?.abort(); };
  }, []);
  const choices = providersList?.filter(choice => choice.provider === provider) ?? [];
  const connectionId = choices.some(choice => choice.connection === connection) ? connection : choices[0]?.connection;
  const reset = () => { request.current?.abort(); request.current = undefined; setReading({ status: 'idle' }); setStale(false); };
  useEffect(() => {
    if (!reading.report) return;
    const remaining = reading.report.capturedAt + STALE_MS - Date.now();
    setStale(remaining <= 0);
    const timeout = setTimeout(() => setStale(true), Math.max(0, remaining));
    return () => clearTimeout(timeout);
  }, [reading.report]);

  const check = async () => {
    if (!connectionId || request.current) return;
    const controller = new AbortController(), previous = reading.report;
    request.current = controller; setReading({ status: 'checking', report: previous });
    const owned = () => request.current === controller && !controller.signal.aborted;
    try {
      const response = await apiFetch('/api/provider-usage/query', { method: 'POST', signal: controller.signal,
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ provider, connection: connectionId, confirm: true }) });
      const result = await response.json() as ProviderUsageResult;
      if (!owned()) return;
      if (response.status === 401 || response.status === 403) { setReading({ status: 'unavailable' }); return; }
      if (result.provider !== provider || !response.ok) throw new Error();
      if (result.status === 'ready') setReading({ status: 'ready', report: result.report });
      else if (result.status === 'unavailable') setReading({ status: 'unavailable' });
      else setReading({ status: 'error', report: previous });
    } catch { if (owned()) setReading({ status: 'error', report: previous }); }
    finally { if (request.current === controller) request.current = undefined; }
  };
  const timestamp = (value: number) => <time dateTime={new Date(value).toISOString()}>{new Date(value).toLocaleString(language)}</time>;
  const metricValue = (row: AccountUsageMetric) => row.key === 'availability' ? row.value ? labels.available : labels.notAvailable
    : row.value === 'unlimited' ? labels.unlimited : 'currency' in row ? `${row.value} ${row.currency}` : row.value;
  const amount = (value: number, row: AccountUsageWindow) => `${new Intl.NumberFormat(language, { maximumFractionDigits: 4 }).format(value)}${row.unit === 'percent' ? '%' : row.currency ? ` ${row.currency}` : ''}`;
  const report = reading.report;
  return <section aria-label={labels.title}>
    <p className="settings-help">{labels.intro}</p>
    <div className="provider-usage-fields">
      <div>
        <label htmlFor={`${id}-provider`}>{labels.provider}</label>
        <select id={`${id}-provider`} value={provider} onChange={event => { reset(); setConnection(''); setProvider(event.currentTarget.value as ProviderUsageId); }}>
          {Object.entries(providers).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
        </select>
      </div>
      {choices.length > 0 && <div>
        <label htmlFor={`${id}-connection`}>{labels.connection}</label>
        <select id={`${id}-connection`} value={connectionId} onChange={event => { reset(); setConnection(event.currentTarget.value); }}>
          {choices.map(choice => <option key={choice.connection} value={choice.connection}>{choice.label}</option>)}
        </select>
      </div>}
    </div>
    <button type="button" disabled={!connectionId} aria-disabled={reading.status === 'checking'}
      aria-describedby={`${id}-feedback`} onClick={() => void check()}>{labels.check}</button>
    <div className="provider-usage-feedback" role="status">
      <div id={`${id}-feedback`}>
        {!providersList && !listError && <p>{labels.loading}</p>}
        {reading.status === 'checking' && <p>{labels.checking}</p>}
        {(reading.status === 'unavailable' || providersList && !connectionId || listError) && <p>{labels.unavailable}</p>}
        {reading.status === 'error' && <p className="status-warning">{labels.error}</p>}
      </div>
      {report && <>
        {(stale || reading.status === 'error') && <p>{labels.stale}</p>}
        <p>{labels.captured}: {timestamp(report.capturedAt)}</p>
        <dl>{report.metrics.map(row => <div key={`${row.key}:${'currency' in row ? row.currency : ''}`}>
          <dt>{labels.metric[row.key]}</dt><dd>{metricValue(row)}</dd>
        </div>)}</dl>
        <dl>{report.windows.map((row, index) => <div key={`${row.kind}:${row.group ?? ''}:${index}`}>
          <dt>{labels.window[row.kind]}{row.group === undefined ? '' : ` #${row.group + 1}`}{row.minutes ? ` · ${row.minutes} ${labels.minutes}` : ''}</dt>
          <dd>{row.unlimited ? labels.unlimited : [row.remaining === undefined ? '' : `${labels.remaining}: ${amount(row.remaining, row)}`,
            row.used === undefined ? '' : `${labels.used}: ${amount(row.used, row)}`,
            row.limit === undefined ? '' : `${labels.limit}: ${amount(row.limit, row)}`].filter(Boolean).join(' · ')}
            {row.period && ` · ${labels.metric[row.period]}`}{row.resetsAt !== undefined && <> · {labels.reset}: {timestamp(row.resetsAt)}</>}
          </dd>
        </div>)}</dl>
      </>}
    </div>
  </section>;
}
