/** An observed output subset is meaningful only within a known output count. */
export function outputTokenSubset(value: unknown, output: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
    && typeof output === 'number' && Number.isSafeInteger(output) && value <= output ? value : undefined;
}
