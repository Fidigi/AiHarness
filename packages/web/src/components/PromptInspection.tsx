import type { AgentCapabilities } from '../services/api';
import { useI18n } from '../hooks/useI18n';
import './prompt-inspection.css';
import { Icon } from './Icon';
import { registerFeatureLocaleMessages } from '../i18n/registry';

registerFeatureLocaleMessages({
  en: {
    'chat.promptInspectionScope': 'Read-time snapshot. The preview excludes hooks; history is the last retained loadout on the active branch, not proof of a sent or successful request. Neither is the final serialized provider request. Reopen this panel to refresh.',
    'chat.promptObservedAt': 'Observed at',
    'chat.promptConfigured': 'Current configuration',
    'chat.promptResolved': 'Current resolved instructions (before hooks)',
    'chat.promptHistorical': 'Historical prompt (after hooks, before dispatch)',
    'chat.promptBranch': 'Active branch at observation',
    'chat.promptNotRecorded': 'No historical prompt recorded on this branch.',
  },
  fr: {
    'chat.promptInspectionScope': 'Instantané à la lecture. L’aperçu exclut les hooks ; l’historique est le dernier loadout conservé sur la branche active, pas une preuve d’envoi ou de réussite. Aucun des deux n’est la requête finale sérialisée du fournisseur. Rouvrez ce panneau pour actualiser.',
    'chat.promptObservedAt': 'Observé le',
    'chat.promptConfigured': 'Configuration actuelle',
    'chat.promptResolved': 'Instructions actuelles résolues (avant hooks)',
    'chat.promptHistorical': 'Prompt historique (après hooks, avant envoi)',
    'chat.promptBranch': 'Branche active à la lecture',
    'chat.promptNotRecorded': 'Aucun prompt historique enregistré sur cette branche.',
  },
});

export default function CapabilitiesPanel({ capabilities, displayToolName, toolsOnly, close }: {
  capabilities?: AgentCapabilities; displayToolName: (name: string) => string; toolsOnly: boolean; close: () => void;
}) {
  const { t } = useI18n(), name = t(toolsOnly ? 'chat.tools' : 'chat.context');
  return <section className="capabilities-panel" aria-label={name} tabIndex={0}>
    <header><strong>{name}</strong><button type="button" onClick={close} aria-label={t('common.close')}><Icon name="close" /></button></header>
    {!capabilities ? <p role="status">{t('common.loading')}…</p> : <>
    {!toolsOnly && <details open>
      <summary>{t('chat.systemPrompt')}</summary>
      {capabilities.promptInspection ? <PromptInspection inspection={capabilities.promptInspection} />
        : <pre>{capabilities.systemPrompt || t('chat.systemPromptEmpty')}</pre>}
    </details>}
    <details open>
      <summary>{t('chat.activeTools', { count: capabilities.tools.length })}</summary>
      {capabilities.tools.map(tool => <details key={tool.name} className="tool-definition">
        <summary>{displayToolName(tool.name)}</summary>
        <p>{tool.description}</p>
        <pre>{JSON.stringify(tool.parameters, null, 2)}</pre>
      </details>)}
    </details>
    </>}
  </section>;
}

function PromptInspection({ inspection }: { inspection: NonNullable<AgentCapabilities['promptInspection']> }) {
  const { t } = useI18n();
  return <>
    <p>{t('chat.promptInspectionScope')}</p>
    <p>{t('chat.promptObservedAt')}: {inspection.observedAt}</p>
    <h4>{t('chat.promptConfigured')}</h4>
    <pre>{inspection.configured || t('chat.systemPromptEmpty')}</pre>
    <h4>{t('chat.promptResolved')}</h4>
    <pre>{inspection.resolvedPreview || t('chat.systemPromptEmpty')}</pre>
    <h4>{t('chat.promptHistorical')}</h4>
    {inspection.historical ? <>
      <p>{inspection.historical.provider} / {inspection.historical.model ?? '—'}</p>
      <p>{t('chat.promptBranch')}: {inspection.historical.branchLeafId ?? '—'}</p>
      <pre>{inspection.historical.systemPrompt || t('chat.systemPromptEmpty')}</pre>
    </> : <p>{t('chat.promptNotRecorded')}</p>}
  </>;
}
