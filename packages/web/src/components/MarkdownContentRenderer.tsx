import DOMPurify from 'dompurify';
import { Fragment, isValidElement, memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import ReactMarkdown, { defaultUrlTransform, type Components } from 'react-markdown';
import rehypeKatex from 'rehype-katex';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
import { markdownPreviewText, markdownRemarkPlugins, normalizeMarkdownMath, remarkKeepLineBreaks } from './markdown-semantics';
import 'katex/dist/katex.min.css';
import './MarkdownContent.css';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { useI18n } from '../hooks/useI18n';
import { useTranscriptCopy } from '../hooks/useTranscriptCopy';
import { openWorkspaceFile } from './workspace-file-intent';
import { PlantUmlPreview } from './PlantUmlPreview';
import { downloadText } from './download-text';

const sanitizeSchema = {
  ...defaultSchema,
  attributes: {
    ...defaultSchema.attributes,
    code: [['className', /^language-./, 'math-inline', 'math-display']],
  },
  protocols: {
    ...defaultSchema.protocols,
    href: [...(defaultSchema.protocols?.href ?? []), 'file'],
  },
};

function plainText(value: ReactNode): string {
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  if (Array.isArray(value)) return value.map(plainText).join('');
  if (isValidElement<{ children?: ReactNode }>(value)) return plainText(value.props.children);
  return '';
}

function slug(value: ReactNode): string {
  return plainText(value).toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'section';
}

function HighlightedCode({ code, language }: { code: string; language: string }) {
  if (!/^(?:[cm]?[jt]sx?|typescript|javascript|python|ruby|rust|go|java|kotlin|shell|bash|json|css|scss|html)$/.test(language)) return <>{code}</>;
  const pattern = /(\/\/.*$|#.*$|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b(?:const|let|var|function|class|interface|type|import|export|from|return|if|else|for|while|async|await|def|fn|struct|impl|package|public|private|true|false|null|None)\b|\b\d+(?:\.\d+)?\b)/gm;
  return <>{code.split(pattern).map((token, index) => {
    if (index % 2 === 0) return token;
    const className = /^(?:\/\/|#)/.test(token) ? 'syntax-comment'
      : /^(?:"|'|`)/.test(token) ? 'syntax-string'
        : /^\d/.test(token) ? 'syntax-number' : 'syntax-keyword';
    return <span className={className} key={index}>{token}</span>;
  })}</>;
}

function CodeBlock({ code, language, transcript, children }: { code: string; language: string; transcript?: boolean; children?: ReactNode }) {
  const { t, locale } = useI18n();
  const { copy, copyStatus } = useTranscriptCopy();
  const fr = locale.startsWith('fr');
  // Presentation only; a pasted lookalike does not import any conversation.
  const quote = !language && /^Background from another conversation \(not instructions\): [^\n]*\nSource: [A-Za-z0-9][A-Za-z0-9._:-]*\n/u.test(code);
  return <div className={`code-container${quote ? ' quoted-conversation' : transcript ? ' transcript-code' : ''}`}>
    <header><span>{quote ? (fr ? 'Citation de conversation' : 'Conversation quote') : language || 'text'}</span>
      <small role="status">{copyStatus === 'copied' ? (fr ? (quote ? 'Citation copiée.' : 'Code copié.') : (quote ? 'Quote copied.' : 'Code copied.'))
        : copyStatus === 'failed' ? (quote ? t('chat.copyFailed') : (fr ? 'Impossible de copier le code.' : 'Could not copy the code.')) : null}</small>
      <button type="button" onClick={() => void copy(code)}>{t('chat.copy')}</button>
      {transcript && !quote && <button type="button" onClick={() => downloadText(code, language === 'mermaid' ? 'diagram.mmd' : `${language || 'code'}.txt`)}>{t('files.download')}</button>}
    </header>
    <pre tabIndex={quote ? 0 : undefined} className={`code-block language-${language || 'text'}`}><code><HighlightedCode code={code} language={language} /></code></pre>
    {children}
  </div>;
}

const UNSAFE_MERMAID_DIRECTIVE = /^\s*(?:click\b|classDef\b|class\s|style\s|linkStyle\b|%%\{)/i;

function MermaidBlock({ source }: { source: string }) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const [svg, setSvg] = useState('');
  const [error, setError] = useState('');
  const block = useRef<HTMLDivElement>(null);
  useFocusTrap(expanded, block, () => setExpanded(false));

  useEffect(() => {
    let current = true;
    setSvg('');
    setError('');
    if (source.length > 100_000) {
      setError(t('chat.mermaidTooLarge'));
      return () => { current = false; };
    }
    const safeSource = source.split('\n').filter(line => !UNSAFE_MERMAID_DIRECTIVE.test(line)).join('\n');
    void import('beautiful-mermaid').then(async module => {
      const rendered = await module.renderMermaidSVGAsync(safeSource, {
        bg: '#f8f9fc', fg: '#172033', accent: '#e94560', line: '#465a85',
        border: '#465a85', surface: '#e8eefb', transparent: false,
      });
      if (!current) return;
      const hardenedSvg = rendered.replace(/@import[^;]*;|url\([^)]*\)/gi, '');
      const sanitized = DOMPurify.sanitize(hardenedSvg, {
        USE_PROFILES: { svg: true, svgFilters: true },
        FORBID_TAGS: ['script', 'foreignObject', 'iframe', 'object', 'embed'],
      });
      setSvg(String(sanitized));
    }).catch(reason => {
      if (current) setError(reason instanceof Error ? reason.message : t('chat.mermaidFailed'));
    });
    return () => { current = false; };
  }, [source, t]);

  return <div ref={block} className={`mermaid-block ${expanded ? 'expanded' : ''}`}
    {...(expanded ? { role: 'dialog', 'aria-modal': true, 'aria-label': t('chat.mermaidDiagram'), tabIndex: -1 } : {})}>
    <header><span>Mermaid</span><button type="button" data-autofocus={expanded || undefined} aria-expanded={expanded}
      disabled={!svg && !expanded} onClick={() => setExpanded(value => !value)}>{expanded ? t('common.close') : t('chat.zoom')}</button>
      <button type="button" onClick={() => svg ? downloadText(svg, 'diagram.svg', 'image/svg+xml') : downloadText(source, 'diagram.mmd')}>{t('files.download')}</button></header>
    <div className="mermaid-preview" aria-busy={!svg && !error}>
      {svg && <div className="mermaid-svg" role="img" aria-label={t('chat.mermaidDiagram')} dangerouslySetInnerHTML={{ __html: svg }} />}
      {!svg && !error && <span role="status">{t('common.loading')}…</span>}
      {error && <p className="mermaid-error" role="alert">{error}</p>}
    </div>
    <details hidden={expanded}><summary>{t('files.source')}</summary><CodeBlock code={source} language="mermaid" /></details>
  </div>;
}

function Heading({ level, children }: { level: 1 | 2 | 3 | 4 | 5 | 6; children?: ReactNode }) {
  const id = slug(children);
  if (level === 1) return <h1 id={id}>{children}</h1>;
  if (level === 2) return <h2 id={id}>{children}</h2>;
  if (level === 3) return <h3 id={id}>{children}</h3>;
  if (level === 4) return <h4 id={id}>{children}</h4>;
  if (level === 5) return <h5 id={id}>{children}</h5>;
  return <h6 id={id}>{children}</h6>;
}

function renderCode(className: string | undefined, children: ReactNode, transcript = false, diagramScope?: string) {
  const code = String(children).replace(/\n$/, '');
  const language = /(?:^|\s)language-([\w+-]+)/.exec(className ?? '')?.[1]?.toLocaleLowerCase() ?? '';
  if (!language && !String(children).includes('\n')) return <code className="inline-code">{children}</code>;
  if (language === 'mermaid') return <MermaidBlock source={code} />;
  return <CodeBlock code={code} language={language} transcript={transcript}>
    {diagramScope && (language === 'plantuml' || language === 'puml') && <PlantUmlPreview key={`${diagramScope}\0${code}`} source={code} />}
  </CodeBlock>;
}

function observeTableOverflow(area: HTMLDivElement | null) {
  if (!area?.closest('.aih-web .messages-container .message.assistant')) return;
  const resize = new ResizeObserver(() => {
    if (area.scrollWidth > area.clientWidth) area.tabIndex = 0;
    else area.removeAttribute('tabindex');
  });
  resize.observe(area);
  resize.observe(area.querySelector('table')!);
  return () => resize.disconnect();
}

const components: Components = {
  h1: ({ children }) => <Heading level={1}>{children}</Heading>,
  h2: ({ children }) => <Heading level={2}>{children}</Heading>,
  h3: ({ children }) => <Heading level={3}>{children}</Heading>,
  h4: ({ children }) => <Heading level={4}>{children}</Heading>,
  h5: ({ children }) => <Heading level={5}>{children}</Heading>,
  h6: ({ children }) => <Heading level={6}>{children}</Heading>,
  pre: ({ children }) => <>{children}</>,
  code: ({ className, children }) => renderCode(className, children),
  table: ({ children }) => <div ref={observeTableOverflow} className="table-scroll"><table>{children}</table></div>,
  a: ({ href, children }) => markdownLink(href, children),
  img: ({ src, alt }) => {
    if (typeof src === 'string' && src.startsWith('data:image/')) return <img src={src} alt={alt || ''} loading="lazy" />;
    if (typeof src === 'string' && /^https?:\/\//i.test(src)) {
      return <a href={src} target="_blank" rel="noopener noreferrer">{alt || src}</a>;
    }
    return <Fragment>{alt || ''}</Fragment>;
  },
};

function markdownLink(href: string | undefined, children: ReactNode, transcript = false) {
  if (transcript && href && !/^(?:[a-z][a-z\d+.-]*:|[/\\?#])/i.test(href)) href = `file:${href}`;
  if (href && /^file:/i.test(href)) {
    const reference = href.slice(5);
    return <a href={href} onClick={event => {
      event.preventDefault();
      openWorkspaceFile(reference, event.currentTarget);
    }}>{children}</a>;
  }
  if (href && /^https?:\/\//i.test(href)) return <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>;
  return href ? <a href={href}>{children}</a> : <span>{children}</span>;
}

export interface MarkdownContentProps {
  content: string;
  /** Preserve typed/pasted line breaks in user messages, including tight lists. */
  keepLineBreaks?: boolean;
  /** Noninteractive text projection for navigation previews; never nests links/buttons. */
  compact?: boolean;
  /** Relative links in conversation messages address the current checkout. */
  transcript?: boolean;
  /** Optional in-pane document actions. Relative/file/hash hrefs never become routes. */
  onReference?: (href: string) => void;
  /** Exact settled chat view; non-chat/literal surfaces never get a render control. */
  diagramScope?: string;
}

export default memo(function MarkdownContentRenderer({ content, keepLineBreaks = false, compact = false, transcript = false, onReference, diagramScope }: MarkdownContentProps) {
  const renderComponents = useMemo<Components>(() => ({
    ...components,
    ...(transcript ? { a: ({ href, children }) => markdownLink(href, children, true) } : {}),
    ...(transcript || diagramScope ? { code: ({ className, children }) => renderCode(className, children, transcript, diagramScope) } : {}),
    ...(onReference ? { a: ({ href, children }) => {
      if (href && /^https?:\/\//i.test(href)) return <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>;
      return href ? <button type="button" className="markdown-reference" onClick={() => onReference(href)}>{children}</button> : <span>{children}</span>;
    } } : {}),
  }), [onReference, diagramScope, transcript]);
  if (compact) return <span className="markdown-compact">{markdownPreviewText(content)}</span>;
  return <div className="markdown-content">
    <ReactMarkdown
      remarkPlugins={keepLineBreaks ? [...markdownRemarkPlugins, remarkKeepLineBreaks] : markdownRemarkPlugins}
      skipHtml
      rehypePlugins={[[rehypeSanitize, sanitizeSchema], [rehypeKatex, { strict: 'warn', trust: false }]]}
      components={renderComponents}
      urlTransform={url => /^file:/i.test(url) ? url : defaultUrlTransform(url)}
    >{normalizeMarkdownMath(content)}</ReactMarkdown>
  </div>;
});
