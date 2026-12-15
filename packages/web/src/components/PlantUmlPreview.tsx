import { useLayoutEffect, useRef, useState } from 'react';
import { useI18n } from '../hooks/useI18n';
import { apiFetch } from '../services/api-transport';

const SOURCE_LIMIT = 32 * 1024;
const PNG_LIMIT = 1024 * 1024;
const signature = [137, 80, 78, 71, 13, 10, 26, 10];
const copy = {
  en: { render: 'Render PlantUML locally', cancel: 'Close PlantUML preview', loading: 'Rendering PlantUML locally…',
    image: 'PlantUML diagram', invalid: 'PlantUML could not render this source.', unavailable: 'Local PlantUML rendering is unavailable.',
    busy: 'The local PlantUML renderer is busy. Try again.', large: 'PlantUML source exceeds 32 KiB. You can still read or copy it.' },
  fr: { render: 'Rendre le diagramme PlantUML localement', cancel: 'Fermer l’aperçu PlantUML', loading: 'Rendu local du diagramme PlantUML…',
    image: 'Diagramme PlantUML', invalid: 'PlantUML n’a pas pu rendre ce code source.', unavailable: 'Le rendu local PlantUML est indisponible.',
    busy: 'Le moteur PlantUML local est occupé. Réessayez.', large: 'Le code PlantUML dépasse 32 Kio. Vous pouvez toujours le lire ou le copier.' },
} as const;

type Outcome = 'loading' | 'invalid' | 'unavailable' | 'busy' | 'ready';
interface PreviewOwner { request: AbortController; url?: string }

async function readRaster(response: Response): Promise<Blob> {
  const reader = response.body?.getReader();
  if (!reader) throw new Error();
  const chunks: Uint8Array[] = [];
  let total = 0, done = false;
  try {
    if (response.headers.get('content-type') !== 'image/png' || Number(response.headers.get('content-length')) > PNG_LIMIT) throw new Error();
    for (;;) {
      const part = await reader.read();
      if (part.done) { done = true; break; }
      total += part.value.byteLength;
      if (total > PNG_LIMIT) throw new Error();
      chunks.push(part.value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    if (total < 33 || signature.some((byte, index) => bytes[index] !== byte)
      || bytes[12] !== 73 || bytes[13] !== 72 || bytes[14] !== 68 || bytes[15] !== 82) throw new Error();
    const header = new DataView(bytes.buffer), width = header.getUint32(16), height = header.getUint32(20);
    if (!width || !height || width > 2048 || height > 2048) throw new Error();
    return new Blob([bytes], { type: 'image/png' });
  } finally {
    if (!done) void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

/** Remounted by chat scope + exact source. No requests during rendering or restore. */
export function PlantUmlPreview({ source }: { source: string }) {
  const { locale } = useI18n(), labels = copy[locale === 'fr' ? 'fr' : 'en'];
  const [preview, setPreview] = useState<{ status: Outcome; url?: string }>();
  const owner = useRef<PreviewOwner | undefined>(undefined);
  const large = source.length > SOURCE_LIMIT || new TextEncoder().encode(source).byteLength > SOURCE_LIMIT;
  const retire = () => {
    const current = owner.current;
    owner.current = undefined;
    current?.request.abort();
    if (current?.url) URL.revokeObjectURL(current.url);
  };
  useLayoutEffect(() => retire, []);

  const toggle = async () => {
    if (preview?.status === 'loading' || preview?.status === 'ready') { retire(); setPreview(undefined); return; }
    if (large || owner.current) return;
    const request = new AbortController(), current: PreviewOwner = { request };
    owner.current = current;
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(8_000)]);
    setPreview({ status: 'loading' });
    try {
      const reply = await apiFetch('/api/diagrams/plantuml', { method: 'POST', redirect: 'error', cache: 'no-store', signal,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' }, body: source });
      if (!reply.ok) {
        void reply.body?.cancel().catch(() => undefined);
        if (owner.current === current) setPreview({ status: reply.status === 429 ? 'busy' : reply.status >= 500 ? 'unavailable' : 'invalid' });
      } else {
        const blob = await readRaster(reply);
        if (owner.current !== current) return;
        signal.throwIfAborted();
        current.url = URL.createObjectURL(blob);
        setPreview({ status: 'ready', url: current.url });
      }
    } catch { if (owner.current === current) setPreview({ status: 'unavailable' }); }
    finally { if (owner.current === current && !current.url) owner.current = undefined; }
  };
  const open = preview?.status === 'loading' || preview?.status === 'ready';
  return <div className="plantuml-preview" data-plantuml={preview?.status ?? 'source'}>
    <button type="button" onClick={() => void toggle()} disabled={large} aria-expanded={open}>{open ? labels.cancel : labels.render}</button>
    {large && <p role="status">{labels.large}</p>}
    {preview && preview.status !== 'ready' && <p role="status">{labels[preview.status]}</p>}
    {preview?.url && <img src={preview.url} alt={labels.image} onError={() => { retire(); setPreview({ status: 'invalid' }); }} />}
  </div>;
}
