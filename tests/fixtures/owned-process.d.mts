import type { ChildProcessByStdio } from 'node:child_process';
import type { Readable, Writable } from 'node:stream';
export interface OwnedResult {
  code: number | null;
  signal: NodeJS.Signals | null;
  retired: true;
  reapedDescendants: number;
  executionMs: number;
  cleanupMs: number;
}
export function spawnOwned(command: string, args: string[], options: {
  cwd: string;
  env: NodeJS.ProcessEnv;
  stdio: 'inherit';
  signal?: AbortSignal;
}): { child: ChildProcessByStdio<null, null, null>; stop(): void; result: Promise<OwnedResult> };
export function spawnOwned<Input extends 'pipe' | 'ignore' = 'pipe'>(command: string, args: string[], options: {
  cwd: string;
  env: NodeJS.ProcessEnv;
  stdio?: readonly [Input, 'pipe', 'pipe'];
  signal?: AbortSignal;
}): { child: ChildProcessByStdio<Input extends 'pipe' ? Writable : null, Readable, Readable>; stop(): void; result: Promise<OwnedResult> };
