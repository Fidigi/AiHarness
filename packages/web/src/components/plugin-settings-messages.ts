import type { Locale } from '../i18n/types.js';

const messages = {
  en: {
    back: 'Back to plugins',
    installTrust: 'Trust this workspace before installing to Project, or choose Global.',
    managed: 'Enablement and removal are managed by the source configuration.',
    unavailable: 'The selected package is unavailable in this view.',
    updateBatch: 'Package update results. Executable changes require resource reload.',
    reloadRejected: 'Executable reload was rejected; no candidate generation was admitted.',
    updated: 'Updated',
    skipped: 'Skipped',
    failed: 'Update failed',
    cancelled: 'Update cancelled',
    'not-attempted': 'Not attempted after cancellation',
    pinned: 'Skipped: exact npm version',
    untrusted: 'Skipped: project trust required',
    'configuration-managed': 'Skipped: managed by source configuration',
  },
  fr: {
    back: 'Retour aux plugins',
    installTrust: 'Approuvez cet espace de travail avant une installation dans le projet, ou choisissez la portée globale.',
    managed: 'L’activation et la suppression sont gérées par la configuration source.',
    unavailable: 'Le package sélectionné n’est pas disponible dans cette vue.',
    updateBatch: 'Résultats des mises à jour. Les changements exécutables nécessitent un rechargement des ressources.',
    reloadRejected: 'Rechargement des extensions refusé ; aucune nouvelle génération n’a été admise.',
    updated: 'Mis à jour',
    skipped: 'Ignoré',
    failed: 'Échec de la mise à jour',
    cancelled: 'Mise à jour annulée',
    'not-attempted': 'Non tenté après annulation',
    pinned: 'Ignoré : version npm exacte',
    untrusted: 'Ignoré : confiance du projet requise',
    'configuration-managed': 'Ignoré : géré par la configuration source',
  },
} as const;

/** Feature-only copy stays in the lazy Settings graph; package names stay literal. */
export function pluginSettingsMessage(locale: Locale, key: keyof typeof messages.en): string {
  return (messages[locale] ?? messages.en)[key];
}
