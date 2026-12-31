import { useEffect, useState } from 'react';

/** Report success only when the browser accepts the exact supplied text. */
export function useTranscriptCopy() {
  const [copyStatus, setCopyStatus] = useState<'copied' | 'failed'>();
  useEffect(() => {
    if (copyStatus !== 'copied') return;
    const timer = window.setTimeout(() => setCopyStatus(undefined), 1_500);
    return () => clearTimeout(timer);
  }, [copyStatus]);
  const copy = async (text: string) => {
    try { await navigator.clipboard.writeText(text); setCopyStatus('copied'); }
    catch { setCopyStatus('failed'); }
  };
  return { copy, copyStatus };
}
