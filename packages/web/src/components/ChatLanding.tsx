import type { ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useI18n } from '../hooks/useI18n';
import { useSessionStore } from '../store/session-store';
import { Icon } from './Icon';
import './draft-intro.css';
import './transcript-recovery.css';

export default function ChatLanding({ draft, savedEmpty, chooseContext, terminalControl, unavailable }: {
  draft?: boolean;
  savedEmpty?: boolean;
  chooseContext?: (kind: 'project' | 'checkout') => void;
  terminalControl?: ReactNode;
  unavailable?: string;
}) {
  const { t, locale } = useI18n();
  const { id } = useParams();
  const navigate = useNavigate();
  const workspace = useSessionStore(state => state.workspace);
  const fallback = useSessionStore(state => unavailable
    ? state.sessions.find(session => session.id !== id && session.cwd === workspace?.cwd) : undefined);

  if (savedEmpty) return <p className="saved-chat-empty">{locale === 'fr' ? 'Aucun message pour le moment.' : 'No messages yet.'}</p>;

  if (draft) return <header className="draft-intro">
    <h2><img src="/icons/icon.svg" alt="" width={40} height={40} /> AiHarness</h2>
    {workspace && <div className="draft-intro-context">
      <button type="button" aria-haspopup="dialog" disabled={!chooseContext} onClick={() => chooseContext?.('project')}>
        <Icon name="folder" /><span className="visually-hidden">{t('workspace.choose')}: </span>
        <span>{workspace.git?.projectName ?? workspace.name}</span><Icon name="chevron-down" />
      </button>
      {workspace.git && (workspace.operationTrusted ?? workspace.trusted) && <button type="button" title={workspace.cwd}
        disabled={!chooseContext} onClick={() => chooseContext?.('checkout')}>
        <Icon name="branch" /><span className="visually-hidden">{locale.startsWith('fr')
          ? 'Choisir le répertoire de travail de ce brouillon' : 'Choose checkout for this draft'}: </span>
        <span>{workspace.git.branch || t('workspace.detached')}</span><Icon name="chevron-down" />
      </button>}
    </div>}
  </header>;

  return <div className="chat-empty" role={unavailable ? 'alert' : undefined}>
    {terminalControl}
    {unavailable ? <section className="chat-recovery">
      <h2><Icon name="info" /> {t('chat.sessionUnavailable')}</h2>
      {unavailable !== t('chat.sessionUnavailable') && <p>{unavailable}</p>}
      <div className="transcript-recovery-actions"><button type="button"
        onClick={() => navigate(`${fallback ? `/chat/${encodeURIComponent(fallback.id)}` : '/'}?cwd=${encodeURIComponent(workspace?.cwd ?? '')}`)}>
        {t(fallback ? 'chat.openAvailableSession' : 'chat.returnToConversations')}
      </button></div>
    </section> : <><h2>{t('chat.welcome')}</h2><p>{t('chat.selectOrCreate')}</p></>}
  </div>;
}
