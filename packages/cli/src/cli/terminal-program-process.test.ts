import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { it } from 'vitest';
import { probeTerminalProgram } from '../../../../tests/functional-parity/terminal-program-probe.js';

const cli = fileURLToPath(new URL('../../dist/index.js', import.meta.url));
it.each(['regular', 'fullscreen'] as const)('reports and replays the emitted native terminal program (%s)', async mode => {
  await probeTerminalProgram(process.execPath, [cli], os.tmpdir(), process.env.PATH ?? '', mode);
}, 60_000);
it('keeps the emitted fallback silent when automatic resume cannot be used', async () => {
  await probeTerminalProgram(process.execPath, [cli], os.tmpdir(), process.env.PATH ?? '', 'regular', true);
}, 60_000);
