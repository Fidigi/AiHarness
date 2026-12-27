import { Children, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useEscapeLayer } from '../hooks/useEscapeLayer';
import { useI18n } from '../hooks/useI18n';
import { browseWorkspace } from '../services/api';

type Creation = { path: string; branch: string; createBranch: boolean };

/** A suggestion is an unused sibling in a complete allowed listing, never admission to create it. */
export default function WorktreeForm({ cwd, topLevel, active, create, close, children }: {
  cwd: string; topLevel: boolean; active: boolean; create: (input: Creation) => Promise<void>; close: () => void; children: ReactNode;
}) {
  const { t, locale } = useI18n(), fr = locale.startsWith('fr');
  const [branch, setBranch] = useState(''), [path, setPath] = useState(''), [createBranch, setCreateBranch] = useState(true);
  const [reading, setReading] = useState(false), [unavailable, setUnavailable] = useState(false), [creating, setCreating] = useState(false);
  const owner = useRef<AbortController | undefined>(undefined);
  const form = useRef<HTMLDivElement>(null), heading = useRef<HTMLHeadingElement>(null);
  useEscapeLayer(active, 'menu', close, form);
  useLayoutEffect(() => { if (active) heading.current?.focus(); }, [active]);
  useEffect(() => () => owner.current?.abort(), []);
  const retire = () => { owner.current?.abort(); setReading(false); setUnavailable(false); };
  const suggest = async () => {
    retire();
    const parts = branch.split('/');
    if (!topLevel || branch.length > 255 || parts.some(part => !/^[a-z0-9][a-z0-9._-]*$/i.test(part)
      || part.includes('..') || part.endsWith('.') || part.endsWith('.lock'))) { setUnavailable(true); return; }
    const controller = new AbortController(); owner.current = controller; setReading(true);
    const { data } = await browseWorkspace(cwd, true, controller.signal);
    if (controller.signal.aborted) return;
    setReading(false);
    const source = data?.entries.find(entry => entry.path === cwd && entry.isDirectory && !entry.isSymbolicLink);
    if (data?.truncated !== false || !source) { setUnavailable(true); return; }
    const suffix = parts.join('-'), name = `${source.name}-${suffix}`;
    if (new TextEncoder().encode(name).length > 255 || data.entries.some(entry => entry.name.toLowerCase() === name.toLowerCase())) {
      setUnavailable(true); return;
    }
    setPath(`${source.path}-${suffix}`);
  };
  const submit = async () => {
    retire(); setCreating(true);
    try { await create({ branch, path, createBranch }); } finally { setCreating(false); }
  };
  return <div className="worktree-form" ref={form}>
    <h3 ref={heading} tabIndex={-1}>{t('workspace.worktreeAdd')}</h3>
    <label>{t('workspace.worktreeBranch')}<input value={branch} placeholder={t('workspace.worktreeBranch')}
      onChange={event => { retire(); setBranch(event.target.value); }} /></label>
    <label className="worktree-new-branch"><input type="checkbox" checked={createBranch} onChange={event => setCreateBranch(event.target.checked)} /> {t('workspace.worktreeNewBranch')}</label>
    <label>{t('workspace.worktreePath')}<input value={path} placeholder={t('workspace.worktreePath')}
      onChange={event => { retire(); setPath(event.target.value); }} /></label>
    {topLevel && <button type="button" disabled={!branch || !!path || reading || creating} onClick={() => void suggest()}>
      {fr ? 'Suggérer une destination' : 'Suggest a destination'}</button>}
    {unavailable && <small role="status">{fr ? 'Aucune destination voisine disponible dans les racines autorisées. Indiquez un chemin.'
      : 'No unused sibling destination was found within the allowed roots. Enter a path.'}</small>}
    <div className="worktree-form-actions">
      <button type="button" onClick={close}>{t('common.cancel')}</button>
      <button type="button" className="primary" disabled={!branch || !path || creating} onClick={() => void submit()}>{t('workspace.worktreeCreate')}</button>
    </div>
    {Children.count(children) > 0 && <div className="worktree-removal">{children}</div>}
  </div>;
}
