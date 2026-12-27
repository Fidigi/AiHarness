import { useLayoutEffect, useRef, type RefObject } from 'react';
import type { PaletteItem } from '../services/api';
import { useI18n } from '../hooks/useI18n';
import { Icon } from './Icon';
import { registerFeatureLocaleMessages } from '../i18n/registry';
import './composer-menu.css';

registerFeatureLocaleMessages({
  en: {
    'chat.suggestionKeys': 'Tab / Enter',
    'chat.loadingCommands': 'Loading commands…',
    'chat.commandSearchFailed': 'Commands could not be loaded.',
    'chat.noCommandMatches': 'No matching commands.',
    'chat.commandSource.builtin': 'Built-in',
    'chat.commandSource.extension': 'Extension',
    'chat.commandSource.prompt': 'Prompt',
    'chat.commandSource.skill': 'Skill',
    'chat.loadingFiles': 'Loading files…',
    'chat.searchingFiles': 'Searching the full checkout…',
    'chat.fileSearchFailed': 'File search is unavailable.',
    'chat.noFileMatches': 'No matching files.',
    'chat.completingArgument': 'Completing argument…',
    'chat.noArgumentCompletion': 'No completion available.',
    'chat.argumentCompletionFailed': 'Argument completion failed.',
  },
  fr: {
    'chat.suggestionKeys': 'Tab / Entrée',
    'chat.loadingCommands': 'Chargement des commandes…',
    'chat.commandSearchFailed': 'Impossible de charger les commandes.',
    'chat.noCommandMatches': 'Aucune commande correspondante.',
    'chat.commandSource.builtin': 'Intégrée',
    'chat.commandSource.extension': 'Extension',
    'chat.commandSource.prompt': 'Prompt',
    'chat.commandSource.skill': 'Skill',
    'chat.loadingFiles': 'Chargement des fichiers…',
    'chat.searchingFiles': 'Recherche dans tout le checkout…',
    'chat.fileSearchFailed': 'Recherche de fichiers indisponible.',
    'chat.noFileMatches': 'Aucun fichier correspondant.',
    'chat.completingArgument': 'Complétion de l’argument…',
    'chat.noArgumentCompletion': 'Aucune complétion disponible.',
    'chat.argumentCompletionFailed': 'La complétion de l’argument a échoué.',
  },
});

export function useComposerMenuSpace(menu: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const layout = menu.current?.closest<HTMLElement>('.composer-layout');
    const frame = layout?.querySelector('.composer-frame');
    if (!layout || !frame) return;
    const chat = layout.closest('.chat-view');
    const toolbar = chat?.querySelector('.chat-toolbar');
    const viewport = window.visualViewport;
    const update = () => {
      const top = Math.max(viewport?.offsetTop ?? 0, toolbar?.getBoundingClientRect().bottom ?? 0);
      layout.style.setProperty('--composer-menu-space', `${Math.max(0, Math.floor(frame.getBoundingClientRect().top - top - 12))}px`);
    };
    const observer = new ResizeObserver(update);
    for (const element of [layout.closest('form'), frame, toolbar, chat?.querySelector('.messages-container')]) if (element) observer.observe(element);
    update();
    window.addEventListener('resize', update);
    viewport?.addEventListener('resize', update);
    viewport?.addEventListener('scroll', update);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', update);
      viewport?.removeEventListener('resize', update);
      viewport?.removeEventListener('scroll', update);
      layout.style.removeProperty('--composer-menu-space');
    };
  }, [menu]);
}

export default function ComposerSuggestions({ id, commands, files, selected, status, onSelect }: {
  id: string;
  commands?: readonly PaletteItem[];
  files?: readonly { path: string; isDirectory: boolean }[];
  selected: number;
  status?: 'loading' | 'busy' | 'empty' | 'failed';
  onSelect: (text: string) => void;
}) {
  const { t } = useI18n();
  const shell = useRef<HTMLDivElement>(null), list = useRef<HTMLDivElement>(null);
  useComposerMenuSpace(shell);
  const label = t(commands ? 'chat.commandPalette' : files ? 'chat.filePalette' : 'chat.completeArgument');
  const messages = commands ? { loading: 'loadingCommands', empty: 'noCommandMatches', failed: 'commandSearchFailed', busy: 'loadingCommands' }
    : files ? { loading: 'loadingFiles', busy: 'searchingFiles', empty: 'noFileMatches', failed: 'fileSearchFailed' }
      : { loading: 'completingArgument', busy: 'completingArgument', empty: 'noArgumentCompletion', failed: 'argumentCompletionFailed' };
  const rows = commands?.map(item => ({ key: `${item.source}:${item.name}`, text: `/${item.name} `, content: <>
    <strong className="command-name">/{item.name}</strong><small>{t(`chat.commandSource.${item.source}`)}</small>
    {item.description && <span className="command-help">{item.description}</span>}
  </> })) ?? files?.map(item => {
    const split = item.path.lastIndexOf('/', item.path.length - (item.path.endsWith('/') ? 2 : 1)) + 1;
    const escaped = item.path.replace(/(["\\])/g, '\\$1');
    return { key: item.path, text: /[\s"]/.test(item.path) ? `@"${escaped}"` : `@${escaped}`, content: <>
      <span className="mention-path"><Icon name={item.isDirectory ? 'folder' : 'file'} />{' '}
        <span className="mention-directory">{item.path.slice(0, split)}</span><strong>{item.path.slice(split)}</strong>
      </span>
      <small>{item.isDirectory ? t('files.directory') : t('files.file')}</small>
    </> };
  }) ?? [];
  useLayoutEffect(() => {
    const scroller = list.current;
    const row = scroller?.querySelector('[aria-selected="true"]');
    if (!scroller || !row) return;
    const viewport = scroller.getBoundingClientRect();
    const bounds = row.getBoundingClientRect();
    if (bounds.top < viewport.top) scroller.scrollTop += bounds.top - viewport.top;
    else if (bounds.bottom > viewport.bottom) scroller.scrollTop += bounds.bottom - viewport.bottom;
  }, [selected, id, label, rows.length]);
  return <div className="composer-menu" ref={shell}>
    <div className="composer-menu-header"><span>{label}{rows.length ? ` · ${rows.length}` : ''}</span>{rows.length > 0 && <kbd>{t('chat.suggestionKeys')}</kbd>}</div>
    <div className="composer-menu-scroll" ref={list}>
      {status && <p role="status">{t(`chat.${messages[status]}`)}</p>}
      {rows.length > 0 && <div className="composer-menu-results" role="listbox" id={id} aria-label={label} aria-busy={status === 'busy' || undefined}>
        {rows.map((row, index) => <button key={row.key} id={`${id}-${index}`} type="button" role="option" tabIndex={-1}
          aria-selected={index === selected} onMouseDown={event => event.preventDefault()} onClick={() => onSelect(row.text)}>{row.content}</button>)}
      </div>}
    </div>
  </div>;
}
