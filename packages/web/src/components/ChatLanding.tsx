import type { ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useI18n } from '../hooks/useI18n';
import { useSessionStore } from '../store/session-store';
import { Icon } from './Icon';
import './draft-intro.css';

export default function ChatLanding({ draft, terminalControl, unavailable }: {
  draft?: boolean;
  terminalControl?: ReactNode;
  unavailable?: string;
}) {
  const { t } = useI18n();
  const { id } = useParams();
  const navigate = useNavigate();
  const workspace = useSessionStore(state => state.workspace);
  const fallback = useSessionStore(state => unavailable ? state.sessions.find(session => session.id !== id) : undefined);

  if (draft) return <header className="draft-intro">
    <h2><img src="/icons/icon.svg" alt="" width={40} height={40} /> AiHarness</h2>
    {workspace && <div className="draft-intro-context">
      <span title={workspace.cwd}><Icon name="folder" /> {workspace.name}</span>
      {workspace.git && <span title={workspace.git.branch}><Icon name="branch" /> {workspace.git.branch || t('workspace.detached')}</span>}
    </div>}
  </header>;

  return <div className="chat-empty" role={unavailable ? 'alert' : undefined}>
    {terminalControl}
    <h2>{t(unavailable ? 'chat.sessionUnavailable' : 'chat.welcome')}</h2>
    <p>{unavailable || t('chat.selectOrCreate')}</p>
    {unavailable && <button onClick={() => navigate(`${fallback ? `/chat/${encodeURIComponent(fallback.id)}` : '/'}?cwd=${encodeURIComponent(workspace?.cwd ?? '')}`)}>
      {t(fallback ? 'chat.openAvailableSession' : 'chat.returnToConversations')}
    </button>}
  </div>;
}
