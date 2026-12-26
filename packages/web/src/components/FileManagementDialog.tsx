import { useId, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import type { WorkspaceFileEntry } from '../services/api';
import { apiFetch } from '../services/api-transport';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { Icon } from './Icon';

export type FileAction = { kind: 'mkdir'; directory: string }
  | { kind: 'rename' | 'delete'; entry: WorkspaceFileEntry }
  | { kind: 'move'; entry: WorkspaceFileEntry; directory?: string };
export const underFilePath = (path: string, root: string): boolean => path === root || path.startsWith(`${root}/`);
export const parentFilePath = (path: string): string => path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '.';

function messages(locale: string) {
  return locale.startsWith('fr') ? {
    menu: 'Actions sur', mkdir: 'Nouveau dossier', rename: 'Renommer', move: 'Déplacer', delete: 'Supprimer…',
    confirm: 'Supprimer définitivement', prompt: 'Cette suppression est définitive, sans corbeille.',
    draftLoss: 'Les onglets concernés seront fermés et leurs brouillons abandonnés.',
    name: 'Nom', folder: 'Dossier de destination (chemin relatif, . pour la racine)', cancel: 'Annuler',
    count: (count: number) => `Entrées concernées, dossier compris : ${count}`,
    checking: 'Vérification de la cible…', conflict: 'La cible a changé. Actualisez l’explorateur avant de recommencer.',
    exists: 'Ce nom existe déjà dans le dossier de destination.', denied: 'L’opération n’est pas autorisée sur cette cible.',
    invalid: 'Nom ou dossier de destination invalide.', failed: 'L’opération a échoué.',
    limit: 'Ce dossier contient trop d’entrées ou de sous-dossiers pour cette opération.',
    occupied: 'Ce dossier est utilisé par le workspace.',
    parked: 'Copiez ou fermez d’abord le brouillon en attente dans la destination.',
  } : {
    menu: 'Actions for', mkdir: 'New folder', rename: 'Rename', move: 'Move', delete: 'Delete…',
    confirm: 'Delete permanently', prompt: 'This deletion is permanent and does not use a trash folder.',
    draftLoss: 'Affected file tabs will close and their drafts will be discarded.',
    name: 'Name', folder: 'Destination folder (relative path, . for root)', cancel: 'Cancel',
    count: (count: number) => `Affected entries, including the folder: ${count}`,
    checking: 'Checking the target…', conflict: 'The target changed. Refresh the explorer before trying again.',
    exists: 'That name already exists in the destination folder.', denied: 'This operation is not allowed on the target.',
    invalid: 'Invalid name or destination folder.', failed: 'The operation failed.',
    limit: 'This folder contains too many entries or nested folders for this operation.',
    occupied: 'This folder is in use by the workspace.',
    parked: 'Copy or close the draft parked at the destination first.',
  };
}

export function FileEntryActions({ entry, locale, select }: { entry: WorkspaceFileEntry; locale: string; select: (action: FileAction) => void }) {
  const copy = messages(locale);
  return <details className="file-entry-actions" name="workspace-entry-actions" onBlur={event => {
    if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
  }}>
    <summary aria-label={`${copy.menu} ${entry.path}`}><Icon name="more" /></summary>
    <div role="group" aria-label={`${copy.menu} ${entry.path}`}>
      {entry.isDirectory && <button type="button" onClick={event => {
        const details = event.currentTarget.closest('details')!;
        details.querySelector('summary')?.focus(); details.open = false;
        select({ kind: 'mkdir', directory: entry.path });
      }}>{copy.mkdir}</button>}
      {(['rename', 'move', 'delete'] as const).map(kind => <button key={kind} type="button" onClick={event => {
        const details = event.currentTarget.closest('details')!;
        details.querySelector('summary')?.focus(); details.open = false;
        select({ kind, entry });
      }}>{copy[kind]}</button>)}
    </div>
  </details>;
}

export function NewExplorerFolder({ locale, onClick }: { locale: string; onClick: () => void }) {
  return <button type="button" aria-label={messages(locale).mkdir} onClick={onClick}><Icon name="plus" /></button>;
}

interface FileResult { path: string; confirmation?: string; count?: number; directory?: boolean }
export default function FileManagementDialog({ cwd, locale, action, canMove, onDone, onClose, restoreFocus }: {
  cwd: string; locale: string; action: FileAction; canMove: (destination: string) => boolean;
  onDone: (path: string) => void; onClose: () => void; restoreFocus: RefObject<HTMLButtonElement | null>;
}) {
  const copy = messages(locale), dialog = useRef<HTMLDivElement>(null), id = useId();
  const abort = useRef<AbortController | null>(null);
  const pending = useRef(false);
  const source = 'entry' in action ? action.entry.path : undefined;
  const revision = 'entry' in action ? action.entry.revision : undefined;
  const [name, setName] = useState(action.kind === 'rename' ? action.entry.name : '');
  const [directory, setDirectory] = useState((action.kind === 'move' ? action.directory : undefined) ?? (source ? parentFilePath(source) : '.'));
  const [ticket, setTicket] = useState<FileResult>();
  const [busy, setBusy] = useState(action.kind === 'delete');
  const [error, setError] = useState('');
  useFocusTrap(true, dialog, () => { if (!pending.current) onClose(); }, restoreFocus);

  const request = async (input: Record<string, unknown>, signal: AbortSignal): Promise<FileResult | undefined> => {
    try {
      const response = await apiFetch('/api/files/manage', { method: 'POST', signal,
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cwd, ...input }) });
      const result = await response.json();
      if (signal.aborted) return undefined;
      if (response.ok && typeof result.path === 'string') return result;
      setError(result.code === 'FILE_ENTRY_EXISTS' ? copy.exists
        : ['FILE_ENTRY_CHANGED', 'FILE_CONFIRMATION_REQUIRED'].includes(result.code) ? copy.conflict
          : result.code === 'FILE_TREE_LIMIT' ? copy.limit : result.code === 'WORKTREE_OCCUPIED' ? copy.occupied
            : response.status === 403 ? copy.denied : response.status === 400 ? copy.invalid : copy.failed);
    } catch { if (!signal.aborted) setError(copy.failed); }
    return undefined;
  };
  useLayoutEffect(() => {
    const controller = new AbortController(); abort.current = controller;
    if (action.kind === 'delete') void request({ action: 'prepare-delete', source, revision }, controller.signal).then(result => {
      if (!controller.signal.aborted) { setTicket(result?.path === source ? result : undefined); setBusy(false); }
    });
    return () => controller.abort();
  }, []);

  return createPortal(<div className="file-manage-backdrop">
    <div className="file-manage-dialog" ref={dialog} tabIndex={-1} aria-modal="true"
      role={action.kind === 'delete' ? 'alertdialog' : 'dialog'} aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>{copy[action.kind]}</h2>
      <p><code>{cwd}/{source ?? (action.kind === 'mkdir' ? action.directory : '')}</code></p>
      <form onSubmit={async event => {
        event.preventDefault();
        const controller = abort.current;
        if (!controller || busy || pending.current || action.kind === 'delete' && !ticket?.confirmation) return;
        const target = action.kind === 'rename' || action.kind === 'move'
          ? `${directory === '.' ? '' : `${directory}/`}${action.kind === 'rename' ? name : action.entry.name}` : undefined;
        if (target && target !== source && !canMove(target)) { setError(copy.parked); return; }
        pending.current = true; setBusy(true); setError('');
        const result = await request(action.kind === 'mkdir' ? { action: 'mkdir', directory: action.directory, name }
          : action.kind === 'delete' ? { action: 'delete', source, confirmation: ticket!.confirmation, confirm: true }
            : { action: 'move', source, revision, directory, name: action.kind === 'rename' ? name : action.entry.name }, controller.signal);
        if (controller.signal.aborted) return;
        pending.current = false; setBusy(false);
        if (result) onDone(result.path);
        else if (action.kind === 'delete') setTicket(undefined);
      }}>
        {action.kind === 'delete' ? <>
          <p>{copy.prompt} {copy.draftLoss}</p>
          {ticket?.directory && <p>{copy.count(ticket.count ?? 0)}</p>}
          {busy && !ticket && <p role="status">{copy.checking}</p>}
        </> : action.kind === 'move' ? <label>{copy.folder}
          <input required data-autofocus value={directory} disabled={busy} onChange={event => setDirectory(event.target.value)} />
        </label> : <label>{copy.name}
          <input required data-autofocus value={name} disabled={busy} onChange={event => setName(event.target.value)} />
        </label>}
        {error && <p role="alert" className="panel-error">{error}</p>}
        <div className="file-manage-footer">
          <button type="button" data-autofocus={action.kind === 'delete' || undefined}
            disabled={busy && (pending.current || action.kind !== 'delete')} onClick={onClose}>{copy.cancel}</button>
          <button type="submit" disabled={busy || action.kind === 'delete' && !ticket?.confirmation}>
            {action.kind === 'delete' ? copy.confirm : copy[action.kind]}
          </button>
        </div>
      </form>
    </div>
  </div>, document.body);
}
