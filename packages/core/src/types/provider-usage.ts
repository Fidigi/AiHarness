export const PROVIDER_USAGE_IDS = [
  'openai-codex', 'deepseek', 'openrouter', 'moonshotai', 'moonshotai-cn', 'minimax', 'minimax-cn',
  'vercel-ai-gateway', 'opencode-go', 'kimi-coding',
] as const;
export type ProviderUsageId = typeof PROVIDER_USAGE_IDS[number];
export interface ProviderUsageConnection { provider: ProviderUsageId; connection: string; label: string }
export type AccountUsageCurrency = 'USD' | 'CNY';
export type AccountUsageMetric =
  | { key: 'availability'; value: boolean }
  | { key: 'credits'; value: number | 'unlimited' }
  | { key: 'parallel'; value: number }
  | { key: 'balance' | 'granted' | 'topped-up' | 'cash' | 'voucher' | 'credit' | 'spent' | 'daily' | 'weekly' | 'monthly'; value: string; currency: AccountUsageCurrency };
export interface AccountUsageWindow {
  kind: 'primary' | 'secondary' | 'rolling' | 'weekly' | 'monthly' | 'overall' | 'limit' | 'key-limit';
  /** Bounded supplier-array position, not a supplier-controlled name. */
  group?: number;
  unit: 'percent' | 'count' | 'currency';
  currency?: AccountUsageCurrency;
  used?: number;
  remaining?: number;
  limit?: number;
  unlimited?: true;
  period?: 'daily' | 'weekly' | 'monthly';
  minutes?: number;
  /** Renewal time in Unix milliseconds when supplied. */
  resetsAt?: number;
}
export interface AccountUsageReport {
  /** Time at which the response was accepted by the server (Unix milliseconds). */
  capturedAt: number;
  metrics: AccountUsageMetric[];
  windows: AccountUsageWindow[];
}
export type ProviderUsageResult = { provider: ProviderUsageId } & (
  | { status: 'ready'; report: AccountUsageReport }
  | { status: 'unavailable' | 'error' }
);
