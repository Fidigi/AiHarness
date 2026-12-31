import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { useEscapeLayer } from '../hooks/useEscapeLayer';
import { createPortal } from 'react-dom';
import { Icon } from './Icon';
import type { SubagentConfiguration, SubagentProfile } from '@ai-harness/core';
import { useI18n } from '../hooks/useI18n';
import {
  createSubagentProfile,
  deleteSubagentProfile,
  duplicateSubagentProfile,
  getSubagentConfiguration,
  updateSubagentProfile,
  updateSubagentSettings,
} from '../services/api';
import { useSessionStore } from '../store/session-store';
import { useSettingsScope } from '../store/use-settings-scope';
import { readSettingsNavigation, writeSettingsNavigation } from '../store/settings-navigation';
import { subagentSettingsMessage } from './subagent-settings-messages';
import { useSettingsDraftGuard } from './settings-drafts';

interface EditorValue {
  /** Existing profile id; present means update mode. */
  id?: string;
  identifier: string;
  name: string;
  description: string;
  instructions: string;
  kind: SubagentProfile['kind'];
  enabled: boolean;
  tools: string;
  skills: string;
  extensions: string;
  model: string;
  thinking: NonNullable<SubagentProfile['thinking']> | '';
  maxTurns: number;
  inheritContext: boolean;
  background: boolean;
}

function editorValue(profile?: SubagentProfile): EditorValue {
  return {
    id: profile?.id,
    identifier: profile?.id ?? '',
    name: profile?.name ?? '',
    description: profile?.description ?? '',
    instructions: profile?.instructions ?? '',
    kind: profile?.kind ?? 'custom',
    enabled: profile?.enabled ?? true,
    tools: profile?.tools.join(', ') ?? '',
    skills: profile?.skills.join(', ') ?? '',
    extensions: profile?.extensions.join(', ') ?? '',
    model: profile?.model ?? '',
    thinking: profile?.thinking ?? '',
    maxTurns: profile?.maxTurns ?? 8,
    inheritContext: profile?.inheritContext ?? true,
    background: profile?.background ?? true,
  };
}

function list(value: string): string[] {
  return [...new Set(value.split(',').map(item => item.trim()).filter(Boolean))];
}

function matchesFilter(profile: SubagentProfile | undefined, filter: string): boolean {
  const query = filter.trim().toLocaleLowerCase();
  return Boolean(profile && (!query || profile.name.toLocaleLowerCase().includes(query)
    || profile.description.toLocaleLowerCase().includes(query) || profile.kind.includes(query)));
}

export function SubagentSettings({ presented, detailHeader }: { presented: boolean; detailHeader: HTMLElement | null }) {
  const [targetScope, setTargetScope] = useSettingsScope('subagents', 'project');
  return <ScopedSubagentSettings key={targetScope} targetScope={targetScope} setTargetScope={setTargetScope}
    presented={presented} detailHeader={detailHeader} />;
}

function ScopedSubagentSettings({ targetScope, setTargetScope, presented, detailHeader }: {
  targetScope: 'global' | 'project'; setTargetScope(scope: 'global' | 'project'): void;
  presented: boolean; detailHeader: HTMLElement | null;
}) {
  const { t, locale } = useI18n();
  const workspace = useSessionStore(state => state.workspace);
  const [selectedId, setSelectedId] = useState(() => {
    const position = readSettingsNavigation(workspace?.cwd).positions.subagents;
    return position?.group === targetScope ? position.selection : undefined;
  });
  const [overview, setOverview] = useState(!selectedId);
  const [mobile, setMobile] = useState(() => window.matchMedia('(max-width: 959px)').matches);
  const navigationRef = useRef<HTMLElement | null>(null);
  const detailRef = useRef<HTMLDivElement | null>(null);
  const backRef = useRef<HTMLButtonElement | null>(null);
  const navigationFocus = useRef(false);
  const detailPrefix = useId();
  useEffect(() => {
    const media = window.matchMedia('(max-width: 959px)');
    const changed = () => {
      if (media.matches && detailRef.current?.contains(document.activeElement)) setOverview(false);
      setMobile(media.matches);
    };
    media.addEventListener('change', changed);
    return () => media.removeEventListener('change', changed);
  }, []);
  useLayoutEffect(() => {
    if (!navigationFocus.current) return;
    navigationFocus.current = false;
    if (!presented) return;
    if (overview) {
      const choice = navigationRef.current?.querySelector<HTMLElement>('[aria-current="true"]:not(:disabled)');
      (choice ?? navigationRef.current)?.focus();
    } else if (mobile) backRef.current?.focus();
  }, [mobile, overview, presented, selectedId]);
  const selectProfile = (profile: SubagentProfile) => {
    setSelectedId(profile.id);
    setOverview(false);
    const current = readSettingsNavigation(workspace?.cwd);
    writeSettingsNavigation(workspace?.cwd, { ...current, section: 'subagents',
      positions: { ...current.positions, subagents: { group: targetScope, selection: profile.id } } });
  };
  const [configuration, setConfiguration] = useState<SubagentConfiguration>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('');
  const [editor, setEditor] = useState<EditorValue>();
  const editorState = useRef(editor);
  useLayoutEffect(() => { editorState.current = editor; }, [editor]);
  const editorBaseline = useRef<EditorValue | undefined>(undefined);
  const editorInvoker = useRef<HTMLElement>(null);
  const guardEditorDiscard = useSettingsDraftGuard(Boolean(editor && (Object.keys(editor) as Array<keyof EditorValue>)
    .some(key => editor[key] !== editorBaseline.current?.[key])), editorInvoker);
  const editAction = useRef<HTMLButtonElement>(null);
  const inlineReturn = useRef(false);
  const closeEditor = () => {
    if (editor?.id && document.activeElement instanceof HTMLElement) editorInvoker.current = document.activeElement;
    guardEditorDiscard(() => { inlineReturn.current = Boolean(editor?.id); setEditor(undefined); });
  };
  useLayoutEffect(() => {
    if (editor || !inlineReturn.current) return;
    inlineReturn.current = false;
    if (!presented) return;
    const target = editAction.current;
    const frame = requestAnimationFrame(() => {
      if (target?.isConnected && !target.closest('[inert]')) target.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [editor, presented]);
  const editorRef = useRef<HTMLFormElement>(null);
  useFocusTrap(presented && Boolean(editor && !editor.id), editorRef, closeEditor);
  useEscapeLayer(presented && Boolean(editor?.id), 'menu', closeEditor, editorRef);
  const scope = [
    workspace?.cwd,
    targetScope === 'project' ? workspace?.id : undefined,
    targetScope,
  ] as const;

  const load = async () => {
    setLoading(true);
    setError('');
    const result = await getSubagentConfiguration(...scope);
    if (result.success) setConfiguration(result.data);
    else setError(result.error || t('subagents.loadError'));
    setLoading(false);
  };

  useEffect(() => { void load(); }, [workspace?.id, targetScope]);

  const visible = useMemo(() => (configuration?.profiles ?? []).filter(profile => matchesFilter(profile, filter)),
    [configuration?.profiles, filter]);
  const editChoices = useRef(visible);
  useLayoutEffect(() => { editChoices.current = visible; }, [visible]);
  const matches = selectedId ? visible.filter(profile => profile.id === selectedId) : [];
  const selected = selectedId ? matches.length === 1 ? matches[0] : undefined : visible[0];

  const openProfile = (id: string, invoker: HTMLElement) => {
    if (editor?.id === id) return;
    editorInvoker.current = invoker;
    guardEditorDiscard(() => {
      const targets = editChoices.current.filter(choice => choice.id === id);
      if (targets.length !== 1) return;
      const target = targets[0]!;
      navigationFocus.current = mobile;
      selectProfile(target);
      const next = editorValue(target);
      editorBaseline.current = next; setEditor(next);
    });
  };
  const backToProfiles = (invoker: HTMLElement) => {
    editorInvoker.current = invoker;
    guardEditorDiscard(() => { setEditor(undefined); navigationFocus.current = true; setOverview(true); });
  };

  const apply = async (operation: Promise<{ success: boolean; data?: SubagentConfiguration; error?: string }>) => {
    setLoading(true);
    setError('');
    const result = await operation;
    if (result.success && result.data) setConfiguration(result.data);
    else setError(result.error || t('subagents.saveError'));
    setLoading(false);
    return result;
  };

  const saveEditor = async (event: FormEvent) => {
    event.preventDefault();
    if (!editor) return;
    const profile = {
      ...(!editor.id && editor.identifier.trim() ? { id: editor.identifier.trim() } : {}),
      name: editor.name,
      description: editor.description,
      instructions: editor.instructions,
      kind: editor.kind,
      enabled: editor.enabled,
      tools: list(editor.tools),
      skills: list(editor.skills),
      extensions: list(editor.extensions),
      ...(editor.model.trim() ? { model: editor.model.trim() } : { model: undefined }),
      ...(editor.thinking ? { thinking: editor.thinking } : { thinking: undefined }),
      maxTurns: editor.maxTurns,
      inheritContext: editor.inheritContext,
      background: editor.background,
    };
    const result = editor.id
      ? await apply(updateSubagentProfile(editor.id, profile, ...scope))
      : await apply(createSubagentProfile(profile, ...scope));
    if (!result.success) return;
    const current = editorState.current;
    const id = editor.id || editor.identifier.trim();
    const saved = id ? result.data?.profiles.filter(profile => profile.id === id) : undefined;
    if (!editor.id && id && current && !current.id && current.identifier.trim()
      && current.identifier.trim() !== id && saved?.length === 1) return;
    if (current && current.id === editor.id && (editor.id || (id && current.identifier === editor.identifier)) && saved?.length === 1
      && (Object.keys(editor) as Array<keyof EditorValue>).some(key => current[key] !== editor[key])) {
      const next = editorValue(saved[0]);
      if (!editor.id) selectProfile(saved[0]!);
      editorBaseline.current = next;
      setEditor(editor.id ? { ...current } : { ...next, ...Object.fromEntries(Object.entries(current)
        .filter(([key, value]) => value !== editor[key as keyof EditorValue])) });
    } else {
      inlineReturn.current = Boolean(editor.id);
      setEditor(undefined);
    }
  };

  const editorForm = editor && (
        <form ref={editorRef} tabIndex={-1} className="subagent-profile-editor" role={editor.id ? undefined : 'dialog'} aria-labelledby="subagent-editor-title"
          onSubmit={event => void saveEditor(event)}>
          <h4 id="subagent-editor-title">{editor.id ? t('subagents.edit') : t('subagents.create')}</h4>
          <div className="subagent-editor-grid">
            <label>{t('subagents.id')}<input maxLength={80} pattern="[a-z][a-z0-9_-]{0,79}"
              disabled={Boolean(editor.id)} value={editor.identifier}
              placeholder={t('subagents.autoId')}
              onChange={event => setEditor({ ...editor, identifier: event.target.value })} /></label>
            <label>{t('subagents.name')}<input required maxLength={120} value={editor.name}
              onChange={event => setEditor({ ...editor, name: event.target.value })} /></label>
            <label>{t('subagents.kind')}<select value={editor.kind}
              onChange={event => setEditor({ ...editor, kind: event.target.value as SubagentProfile['kind'] })}>
              {(['explore', 'general', 'plan', 'custom'] as const).map(kind => (
                <option key={kind} value={kind}>{t(`subagents.kind.${kind}`)}</option>
              ))}
            </select></label>
            <label className="wide">{t('subagents.description')}<input required maxLength={1000} value={editor.description}
              onChange={event => setEditor({ ...editor, description: event.target.value })} /></label>
            <label className="wide">{t('subagents.instructions')}<textarea required rows={5} maxLength={100000} value={editor.instructions}
              onChange={event => setEditor({ ...editor, instructions: event.target.value })} /></label>
            <label>{t('subagents.tools')}<input value={editor.tools}
              onChange={event => setEditor({ ...editor, tools: event.target.value })} placeholder={t('subagents.inheritAll')} /></label>
            <label>{t('subagents.skills')}<input value={editor.skills}
              onChange={event => setEditor({ ...editor, skills: event.target.value })} placeholder={t('subagents.inheritAll')} /></label>
            <label>{t('subagents.extensions')}<input value={editor.extensions}
              onChange={event => setEditor({ ...editor, extensions: event.target.value })} placeholder={t('subagents.inheritAll')} /></label>
            <label>{t('subagents.model')}<input value={editor.model}
              onChange={event => setEditor({ ...editor, model: event.target.value })} placeholder={t('chat.setting.auto')} /></label>
            <label>{t('subagents.thinking')}<select value={editor.thinking}
              onChange={event => setEditor({ ...editor, thinking: event.target.value as EditorValue['thinking'] })}>
              <option value="">{t('chat.setting.auto')}</option>
              {['off', 'low', 'medium', 'high', 'xhigh', 'max'].map(level => <option key={level}>{level}</option>)}
            </select></label>
            <label>{t('subagents.maxTurns')}<input type="number" min="1" max="32" value={editor.maxTurns}
              onChange={event => setEditor({ ...editor, maxTurns: Number(event.target.value) })} /></label>
          </div>
          <div className="subagent-editor-options">
            <label><input type="checkbox" checked={editor.enabled}
              onChange={event => setEditor({ ...editor, enabled: event.target.checked })} />{t('subagents.profileEnabled')}</label>
            <label><input type="checkbox" checked={editor.inheritContext}
              onChange={event => setEditor({ ...editor, inheritContext: event.target.checked })} />{t('subagents.inheritContext')}</label>
            <label><input type="checkbox" checked={editor.background}
              onChange={event => setEditor({ ...editor, background: event.target.checked })} />{t('subagents.background')}</label>
          </div>
          <footer>
            <button type="button" onClick={closeEditor}>{t('common.cancel')}</button>
            <button className="primary" type="submit" disabled={loading}>{t('common.save')}</button>
          </footer>
        </form>
  );
  const showingDetail = mobile && !overview && Boolean(selected) && !(editor && !editor.id);
  const detailBack = <button ref={backRef} type="button" className="subagent-context-back" aria-label={subagentSettingsMessage(locale, 'back')}
    onClick={event => backToProfiles(event.currentTarget)}><Icon name="chevron-left" /><span>{t('settings.category.subagents')}</span></button>;
  return (
    <section className="settings-section" id="subagents">
      {presented && showingDetail && detailHeader && createPortal(<>{detailBack}<h2>{selected!.name}</h2></>, detailHeader)}
      <h3>{t('subagents.title')}</h3>
      <p className="settings-help">{t('subagents.help')}</p>
      {configuration && (
        <div className="subagent-engine-settings">
          <label className="subagent-scope-control">
            <span>{t('subagents.targetScope')}</span>
            <select data-settings-focus="scope" value={targetScope} disabled={loading} onChange={event => {
              const nextScope = event.target.value as 'global' | 'project';
              guardEditorDiscard(() => { setEditor(undefined); setTargetScope(nextScope); });
            }}>
              <option value="project" disabled={!workspace?.id}>{t('subagents.scope.project')}</option>
              <option value="global">{t('subagents.scope.global')}</option>
            </select>
          </label>
          <label className="subagent-concurrency-control">
            <span>{t('subagents.concurrency')}</span>
            <input type="number" min="1" max="16" value={configuration.maxConcurrency} disabled={loading}
              onChange={event => void apply(updateSubagentSettings({ maxConcurrency: Number(event.target.value) }, ...scope))} />
          </label>
          <label className="subagent-engine-toggle">
            <input type="checkbox" checked={configuration.engineEnabled} disabled={loading}
              onChange={event => void apply(updateSubagentSettings({ engineEnabled: event.target.checked }, ...scope))} />
            {t('subagents.engine')}
          </label>
          <small>{t('subagents.scope', { scope: configuration.scope, source: configuration.source })}</small>
        </div>
      )}
      <div className="subagent-toolbar">
        <label>
          <span>{t('subagents.filter')}</span>
          <input type="search" value={filter} onChange={event => {
            const value = event.target.value;
            if (editor?.id && !matchesFilter(selected, value)) {
              editorInvoker.current = event.currentTarget;
              guardEditorDiscard(() => { setEditor(undefined); setFilter(value); });
            } else setFilter(value);
          }} />
        </label>
        <button type="button" disabled={loading} onClick={event => {
          const invoker = event.currentTarget;
          guardEditorDiscard(() => {
            editorInvoker.current = invoker;
            const next = editorValue(); editorBaseline.current = next; setEditor(next);
          });
        }}>{t('subagents.create')}</button>
        <button type="button" disabled={loading} onClick={() => void load()}>{t('common.refresh')}</button>
      </div>
      {loading && <p role="status">{t('common.loading')}…</p>}
      {error && <p role="alert" className="status-warning">{error}</p>}
      {editor && !editor.id && editorForm}

      {!loading && configuration && visible.length === 0 && <p className="settings-help" role="status">
        {subagentSettingsMessage(locale, filter.trim() ? 'noMatch' : 'empty')}
      </p>}
      {selectedId && !selected && visible.length > 0 && <p role="status" className="settings-help">
        {subagentSettingsMessage(locale, 'unavailable')}
      </p>}
      <div className="subagent-context">
        <nav ref={navigationRef} tabIndex={-1} aria-label={t('subagents.title')} hidden={mobile && !overview && Boolean(selected)}>
          {visible.map((profile, index) => <button key={profile.id} type="button" disabled={loading}
            aria-label={`${profile.name} (${profile.id})`} aria-current={profile === selected ? 'true' : undefined}
            aria-expanded={profile === selected && (!mobile || !overview)} aria-controls={`${detailPrefix}-${index}`}
            onClick={event => openProfile(profile.id, event.currentTarget)}>
            <strong>{profile.name}</strong>
            <small>{profile.id} · {t(`subagents.kind.${profile.kind}`)} · {subagentSettingsMessage(locale, profile.enabled ? 'enabled' : 'disabled')}</small>
          </button>)}
        </nav>
        <div ref={detailRef} className="subagent-context-detail" hidden={mobile && (overview || !selected)}>
          {showingDetail && !detailHeader && detailBack}
      <div className="subagent-profile-list" data-settings-group={targetScope}>
        {visible.map((profile, index) => (
          <article key={profile.id} className="subagent-profile-card" data-kind={profile.kind} data-settings-selection={profile.id}
            aria-label={profile.name} id={`${detailPrefix}-${index}`} hidden={profile !== selected}>
            <header>
              <div><strong>{profile.name}</strong><small>{profile.id}</small></div>
              <span>{t(`subagents.kind.${profile.kind}`)}{profile.builtIn ? ` · ${t('subagents.builtIn')}` : ''}</span>
            </header>
            {editor?.id === profile.id ? editorForm : <>
            <p>{profile.description}</p>
            <dl>
              <dt>{t('subagents.maxTurns')}</dt><dd>{profile.maxTurns}</dd>
              <dt>{t('subagents.model')}</dt><dd>{profile.model || t('chat.setting.auto')}</dd>
              <dt>{t('subagents.tools')}</dt><dd>{profile.tools.length ? profile.tools.join(', ') : t('subagents.inheritAll')}</dd>
              <dt>{t('subagents.skills')}</dt><dd>{profile.skills.length ? profile.skills.join(', ') : t('subagents.inheritAll')}</dd>
            </dl>
            </>}
            <footer>
              {editor?.id !== profile.id && <><label><input type="checkbox" checked={profile.enabled} disabled={loading}
                aria-label={t('subagents.toggleProfile', { profile: profile.name })}
                onChange={event => { selectProfile(profile); void apply(updateSubagentProfile(profile.id, { enabled: event.target.checked }, ...scope)); }} />
                {t('subagents.profileEnabled')}</label>
              <button ref={profile === selected ? editAction : undefined} type="button" disabled={loading} onClick={event => openProfile(profile.id, event.currentTarget)}>{t('common.edit')}</button></>}
              <button type="button" disabled={loading}
                onClick={() => guardEditorDiscard(() => {
                  setEditor(undefined); selectProfile(profile); void apply(duplicateSubagentProfile(profile.id, ...scope));
                })}>{t('subagents.duplicate')}</button>
              {!profile.builtIn && <button type="button" disabled={loading}
                onClick={() => guardEditorDiscard(() => {
                  if (window.confirm(t('subagents.deleteConfirm', { profile: profile.name }))) {
                    setEditor(undefined); selectProfile(profile);
                    void apply(deleteSubagentProfile(profile.id, ...scope));
                  }
                })}>{t('common.delete')}</button>}
            </footer>
          </article>
        ))}
      </div>
        </div>
      </div>
    </section>
  );
}
