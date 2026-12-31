import { registerFeatureLocaleMessages } from '../i18n/registry';

registerFeatureLocaleMessages({
  en: {
    'terminal.title': 'Terminal',
    'terminal.openFromFiles': 'Open terminal from file explorer',
    'terminal.hide': 'Hide terminal',
    'terminal.tabs': 'Terminal tabs',
    'terminal.new': 'New terminal',
    'terminal.close': 'Close {name}',
    'terminal.empty': 'No terminal is open for this workspace.',
    'terminal.loadFailed': 'Could not restore workspace terminals.',
    'terminal.createFailed': 'Could not create the terminal.',
    'terminal.closeFailed': 'Could not close the terminal.',
    'terminal.closeConfirmation': 'Close {name}? Its running process will be terminated.',
  },
  fr: {
    'terminal.title': 'Terminal',
    'terminal.openFromFiles': 'Ouvrir le terminal depuis l’explorateur',
    'terminal.hide': 'Masquer le terminal',
    'terminal.tabs': 'Onglets du terminal',
    'terminal.new': 'Nouveau terminal',
    'terminal.close': 'Fermer {name}',
    'terminal.empty': 'Aucun terminal n’est ouvert pour ce workspace.',
    'terminal.loadFailed': 'Impossible de restaurer les terminaux du workspace.',
    'terminal.createFailed': 'Impossible de créer le terminal.',
    'terminal.closeFailed': 'Impossible de fermer le terminal.',
    'terminal.closeConfirmation': 'Fermer {name} ? Son processus actif sera arrêté.',
  },
});

export function terminalLifecycleMessages(locale: string) {
  return locale === 'fr' ? {
    moveToDock: 'Déplacer le terminal dans le dock inférieur',
    moveToReader: 'Déplacer le terminal dans le panneau droit',
    connecting: 'Connexion au terminal…',
    creating: 'Création du terminal…',
    input: 'Saisie du terminal refusée. Masquez puis rouvrez le terminal avant de continuer.',
    limit: 'Saisie trop volumineuse ou en attente : 64 Kio par envoi, 256 Kio et 64 envois en attente maximum.',
    connection: 'Connexion au terminal indisponible. Reconnexion sans renvoyer la saisie.',
    expired: 'Ce terminal n’est plus disponible. Créez explicitement un nouveau terminal.',
    status: { running: 'En cours', exited: 'Terminé', killed: 'Arrêté', failed: 'Échec' },
    truncated: 'Historique du terminal incomplet : reprise depuis la sortie conservée.',
  } : {
    moveToDock: 'Move terminal to lower dock',
    moveToReader: 'Move terminal to right pane',
    connecting: 'Connecting to terminal…',
    creating: 'Creating terminal…',
    input: 'Terminal input refused. Hide and reopen the terminal before continuing.',
    limit: 'Input too large or pending: 64 KiB per send, at most 256 KiB and 64 pending sends.',
    connection: 'Terminal connection unavailable. Reconnecting without resending input.',
    expired: 'This terminal is no longer available. Explicitly create a new terminal.',
    status: { running: 'Running', exited: 'Exited', killed: 'Stopped', failed: 'Failed' },
    truncated: 'Terminal history incomplete: replaying retained output.',
  };
}
