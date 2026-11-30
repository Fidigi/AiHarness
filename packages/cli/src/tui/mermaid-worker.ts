import { parentPort, workerData } from 'node:worker_threads';
import { render } from 'lovely-mermaid';

try {
  const art = render(workerData as string);
  const lines = art?.plain;
  parentPort?.postMessage(art && !art.warnings.length && lines && lines.length <= 64
    && lines.every(line => line.length <= 512) ? lines : null);
} catch {
  parentPort?.postMessage(null);
}
