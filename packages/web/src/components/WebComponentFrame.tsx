import { useLayoutEffect, useRef, useState } from 'react';
import type { TerminalComponentSnapshot } from '@ai-harness/core';
import { apiFetch } from '../services/api-transport';
import { webComponentShell } from './web-component-sandbox';

export default function WebComponentFrame({ sessionId, request, loadingLabel, onIntent, onFallback, onEscape }: {
  sessionId: string; request: TerminalComponentSnapshot; loadingLabel: string;
  onIntent(message: string, revision: number, signal: AbortSignal): Promise<void>;
  onFallback(): void; onEscape?: () => void;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const lifetime = useRef<AbortController | null>(null);
  const live = useRef({ request, onIntent, onFallback, onEscape });
  live.current = { request, onIntent, onFallback, onEscape };
  const [source, setSource] = useState(''), [height, setHeight] = useState(96), [ready, setReady] = useState(false);
  const channel = useRef('');
  const initiated = useRef<Window | null>(null);
  const sent = useRef<{ revision: number; state: string; palette: string }>(undefined);
  const update = () => {
    const revision = live.current.request.revision, web = live.current.request.web;
    if (!initiated.current || !web || web.unavailable) return;
    const css = getComputedStyle(document.documentElement);
    const theme = { surface: css.getPropertyValue('--surface-panel'), text: css.getPropertyValue('--text-primary'),
      accent: css.getPropertyValue('--text-link'), scheme: css.colorScheme };
    const palette = JSON.stringify(theme);
    // Layout writes can mutate the root without changing any guest input.
    if (sent.current?.revision === revision && sent.current.state === web.state && sent.current.palette === palette) return;
    sent.current = { revision, state: web.state, palette };
    initiated.current.postMessage({ kind: 'update', channel: channel.current, revision, state: JSON.parse(web.state), theme }, '*');
  };
  useLayoutEffect(() => {
    const controller = new AbortController(); lifetime.current = controller;
    channel.current = [...crypto.getRandomValues(new Uint32Array(4))].join(':');
    let received = false, sending = false;
    const fail = () => { if (!controller.signal.aborted) { controller.abort(); live.current.onFallback(); } };
    const timeout = window.setTimeout(fail, 6_000);
    const listen = (event: MessageEvent) => {
      if (controller.signal.aborted || !initiated.current || event.source !== initiated.current || event.origin !== 'null'
        || !event.data || event.data.channel !== channel.current) return;
      if (event.data.kind === 'failed') fail();
      if (event.data.kind === 'escape') live.current.onEscape?.();
      if (event.data.kind === 'ready') {
        if (!received) { received = true; window.clearTimeout(timeout); setReady(true); }
        if (typeof event.data.height === 'number' && Number.isFinite(event.data.height)) setHeight(Math.max(60, Math.min(480, Math.ceil(event.data.height))));
      }
      if (event.data.kind !== 'intent' || !received || sending || event.data.revision !== live.current.request.revision
        || typeof event.data.answer !== 'string' || new TextEncoder().encode(event.data.answer).length > 16_384) return;
      sending = true;
      void live.current.onIntent(event.data.answer, event.data.revision, controller.signal).catch(() => {
        if (!controller.signal.aborted) fail();
      }).finally(() => { sending = false; });
    };
    window.addEventListener('message', listen);
    const theme = new MutationObserver(update);
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme', 'style'] });
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    media.addEventListener('change', update);
    void (async () => {
      const base = `/api/agent/sessions/${encodeURIComponent(sessionId)}/components/${encodeURIComponent(request.id)}/module`;
      const response = await apiFetch(`${base}?cwd=${encodeURIComponent(request.cwd)}`, { signal: controller.signal });
      if (!response.ok) return fail();
      const data = await response.json();
      if (!controller.signal.aborted && typeof data.source === 'string' && data.source.length <= 262144) setSource(data.source);
      else fail();
    })().catch(fail);
    return () => {
      controller.abort(); initiated.current = null; sent.current = undefined;
      window.clearTimeout(timeout); window.removeEventListener('message', listen);
      theme.disconnect(); media.removeEventListener('change', update);
    };
  }, [sessionId, request.id, request.cwd]);
  useLayoutEffect(update, [request.revision]);

  return <>
    {!ready && <p className="extension-web-status" role="status">{loadingLabel}…</p>}
    <div aria-busy={!ready} className="extension-web-frame">
      {source && <iframe ref={frame} sandbox="allow-scripts" title={request.title} srcDoc={webComponentShell}
        allow="camera 'none'; microphone 'none'; geolocation 'none'; clipboard-write 'none'; clipboard-read 'none'"
        referrerPolicy="no-referrer" height={height} onLoad={() => {
          const target = frame.current?.contentWindow;
          if (!target || lifetime.current?.signal.aborted || initiated.current) return;
          initiated.current = target;
          target.postMessage({ kind: 'init', channel: channel.current, source }, '*');
          update();
        }} />}
    </div>
  </>;
}
