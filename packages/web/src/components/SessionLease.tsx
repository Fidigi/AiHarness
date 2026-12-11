import { useEffect } from 'react';
import { apiFetch } from '../services/api-transport';

export default function SessionLease({ sessionId }: { sessionId: string }) {
  useEffect(() => attachSessionLease(sessionId), [sessionId]);
  return null;
}

/** Only a visible page displaying this native session renews its idle retention. */
function attachSessionLease(sessionId: string): () => void {
  const url = `/api/agent/sessions/${encodeURIComponent(sessionId)}/lease`;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let request: AbortController | undefined;
  let cadence: number | null = 60_000;
  const pause = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    request?.abort();
    request = undefined;
  };
  const renew = () => {
    timer = undefined;
    if (document.visibilityState !== 'visible' || request) return;
    const controller = new AbortController();
    request = controller;
    void apiFetch(url, { method: 'POST', signal: controller.signal }).then(async response => {
      if ([401, 403, 404].includes(response.status)) {
        if (request === controller) cadence = null;
        return;
      }
      if (!response.ok) return;
      const { renewAfterMs } = await response.json();
      if (request === controller) cadence = Number.isSafeInteger(renewAfterMs) && renewAfterMs >= 250 && renewAfterMs <= 60_000
        ? renewAfterMs : null;
    }).catch(() => { /* Keep the last admitted cadence if unavailable. */ }).finally(() => {
      if (request !== controller) return;
      request = undefined;
      if (cadence !== null) timer = setTimeout(renew, cadence);
    });
  };
  const refresh = () => { pause(); renew(); };
  document.addEventListener('visibilitychange', refresh);
  renew();
  return () => { document.removeEventListener('visibilitychange', refresh); pause(); };
}
