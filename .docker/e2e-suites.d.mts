export const dedicatedSpecs: readonly string[];
export const suites: readonly Readonly<{ name: string; config: string }>[];
export const ciPartitions: readonly Readonly<{ index: number; total: number; suites: readonly string[] }>[];
export const ciBrowserPilotPartitions: readonly Readonly<{ index: number; total: number; suites: readonly string[]; standardShard: string | null }>[];
interface E2eProcessOutcome {
  status: number;
  code?: number | null;
  signal?: string | null;
  spawnErrorCode?: string;
}
export interface E2eReceipt {
  version: number;
  attempt: { invocationId: string; contextValid: boolean; context: { source: string; runId: string; runAttempt: string } | null };
  status: number;
  finished: boolean;
  plannedSuites: string[];
  uninvokedSuites?: string[];
  partition?: { index: number; total: number };
  results: Array<E2eProcessOutcome & { name: string; shard?: string }>;
  phases: Array<Partial<E2eProcessOutcome> & { kind: string; owner: string | null; state: 'running' | 'finished';
    startedAt: string; finishedAt?: string; controllerWaitDurationMs?: number }>;
}
export function runE2e(args: string[],
  run?: (command: string, args: string[], env: Record<string, string>) => Promise<number | E2eProcessOutcome>,
  publish?: (receipt: E2eReceipt) => Promise<unknown>): Promise<E2eReceipt>;
