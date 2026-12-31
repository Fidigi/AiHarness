import { useLayoutEffect, useRef, useState } from 'react';
import type { WorkspaceFileContent } from '../services/api';
import { apiFetch } from '../services/api-transport';
import { useTranscriptCopy } from '../hooks/useTranscriptCopy';
import { underFilePath } from './FileManagementDialog';

export type FileDraft = {
  file: WorkspaceFileContent;
  base: string;
  original: string;
  text: string;
  changed: boolean;
};

const drafts = new Map<string, FileDraft>();
const key = (cwd: string, path: string) => JSON.stringify([cwd, path]);
const dirty = (draft: FileDraft) => draft.text !== draft.original;
function beforeUnload(event: BeforeUnloadEvent) {
  event.preventDefault();
  event.returnValue = '';
}
function refreshUnloadGuard() {
  if ([...drafts.values()].some(dirty)) window.addEventListener('beforeunload', beforeUnload);
  else window.removeEventListener('beforeunload', beforeUnload);
}
function retireDrafts() {
  drafts.clear();
  refreshUnloadGuard();
  window.removeEventListener('aih-auth-required', retireDrafts);
}

export function fileEditMessages(locale: string) {
  return locale.startsWith('fr') ? {
    edit: 'Modifier', title: 'Source à modifier', save: 'Enregistrer', cancel: 'Annuler', reload: 'Recharger le fichier', copy: 'Copier le brouillon',
    conflict: 'Le fichier a changé sur le disque. Copiez votre brouillon ou rechargez le fichier.',
    failed: 'Enregistrement impossible. Le brouillon est conservé.', copied: 'Brouillon copié.', copyFailed: 'Copie impossible.',
    discard: 'Abandonner les modifications non enregistrées de ce fichier ?', limit: 'Fermez un brouillon avant de modifier un autre fichier.',
    reasons: { size: 'Fichier trop volumineux pour la modification.', encoding: 'Format de texte non modifiable.',
      access: 'Ce fichier ne peut pas être modifié.', redacted: 'L’aperçu contient du texte masqué.' },
  } : {
    edit: 'Edit', title: 'File text', save: 'Save', cancel: 'Cancel', reload: 'Reload file', copy: 'Copy draft',
    conflict: 'The file changed on disk. Copy your draft or reload the file.',
    failed: 'Could not save. Your draft is still here.', copied: 'Draft copied.', copyFailed: 'Could not copy.',
    discard: 'Discard unsaved changes to this file?', limit: 'Close a draft before editing another file.',
    reasons: { size: 'File too large to edit.', encoding: 'This text format cannot be edited.',
      access: 'This file cannot be edited.', redacted: 'The preview contains redacted text.' },
  };
}

export function getFileDraft(cwd: string, path: string): FileDraft | undefined {
  return drafts.get(key(cwd, path));
}

export function startFileDraft(cwd: string, file: WorkspaceFileContent): boolean {
  const id = key(cwd, file.path);
  if (drafts.has(id)) return true;
  if (drafts.size >= 8 || !file.edit || !('base' in file.edit) || file.content === undefined) return false;
  const original = file.content.replace(/\r\n/gu, '\n');
  if (!drafts.size) window.addEventListener('aih-auth-required', retireDrafts);
  drafts.set(id, { file, base: file.edit.base, original, text: original, changed: false });
  return true;
}

export function dropFileDraft(cwd: string, path: string, confirm?: string): boolean {
  const id = key(cwd, path), draft = drafts.get(id);
  if (draft && confirm && dirty(draft) && !window.confirm(confirm)) return false;
  if (drafts.delete(id)) {
    refreshUnloadGuard();
    if (!drafts.size) window.removeEventListener('aih-auth-required', retireDrafts);
  }
  return true;
}

export function hasFileDraftsBelow(cwd: string, directory: string): boolean {
  return [...drafts].some(([id, draft]) => id === key(cwd, draft.file.path) && underFilePath(draft.file.path, directory));
}

export function relocateFileDrafts(cwd: string, source: string, destination?: string): void {
  for (const [id, draft] of [...drafts]) {
    if (id !== key(cwd, draft.file.path) || !underFilePath(draft.file.path, source)) continue;
    if (!destination) { dropFileDraft(cwd, draft.file.path); continue; }
    const path = destination + draft.file.path.slice(source.length), next = key(cwd, path);
    if (drafts.has(next)) { draft.changed = true; continue; }
    drafts.delete(id);
    draft.file = { ...draft.file, path, name: path.slice(path.lastIndexOf('/') + 1) };
    // A save base is bound to the old path. Require explicit recovery at the new one.
    draft.changed = true;
    drafts.set(next, draft);
  }
}

export default function FileTextEditor({ cwd, file, draft, locale, onDone }: {
  cwd: string; file: WorkspaceFileContent; draft: FileDraft; locale: string; onDone: (reload: boolean) => void;
}) {
  const copy = fileEditMessages(locale);
  const editing = useRef<HTMLTextAreaElement>(null);
  const request = useRef<AbortController | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const { copy: copyText, copyStatus } = useTranscriptCopy();
  const conflict = draft.changed || !file.edit || !('base' in file.edit) || file.edit.base !== draft.base;
  useLayoutEffect(() => {
    editing.current?.focus();
    return () => request.current?.abort();
  }, []);

  const end = (reload: boolean, confirm?: string) => {
    if (dropFileDraft(cwd, file.path, confirm)) onDone(reload);
  };
  const save = async () => {
    if (request.current || conflict) return;
    if (!dirty(draft)) { end(false); return; }
    const controller = new AbortController();
    request.current = controller;
    setSaving(true); setError(false);
    try {
      const params = new URLSearchParams({ cwd, path: file.path });
      const response = await apiFetch(`/api/files/content?${params}`, {
        method: 'PUT', signal: controller.signal, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ base: draft.base, text: draft.text }),
      });
      if (controller.signal.aborted) return;
      if (response.status === 204) { end(true); return; }
      const status = await response.json().catch(() => undefined);
      if (controller.signal.aborted) return;
      if (response.status === 404 || status?.code === 'FILE_EDIT_CONFLICT') draft.changed = true;
      else setError(true);
    } catch { if (!controller.signal.aborted) setError(true); }
    finally {
      if (!controller.signal.aborted) { request.current = undefined; setSaving(false); }
    }
  };

  return <div className="file-text-editor" data-shortcut-capture onKeyDown={event => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 's') {
      event.preventDefault(); event.stopPropagation();
      if (!event.repeat) void save();
    }
  }}>
    <nav>
      <button type="button" disabled={saving || conflict} onClick={() => void save()}>{copy.save}</button>
      <button type="button" disabled={saving} onClick={() => end(conflict, copy.discard)}>{copy.cancel}</button>
      {conflict && <>
        <button type="button" disabled={saving} onClick={() => end(true, copy.discard)}>{copy.reload}</button>
        <button type="button" onClick={() => void copyText(draft.text)}>{copy.copy}</button>
      </>}
    </nav>
    {conflict && <p role="alert" className="panel-error">{copy.conflict}</p>}
    {error && !conflict && <p role="alert" className="panel-error">{copy.failed}</p>}
    {copyStatus && <p role="status">{copyStatus === 'copied' ? copy.copied : copy.copyFailed}</p>}
    <textarea ref={editing} aria-label={`${copy.title}: ${file.path}`} spellCheck={false} readOnly={saving}
      maxLength={256 * 1024} defaultValue={draft.text} onChange={event => {
        const wasDirty = dirty(draft);
        draft.text = event.target.value;
        if (wasDirty !== dirty(draft)) refreshUnloadGuard();
      }} />
  </div>;
}
