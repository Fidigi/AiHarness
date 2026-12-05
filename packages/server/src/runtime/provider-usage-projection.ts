import type { AccountUsageCurrency, AccountUsageMetric, AccountUsageReport, AccountUsageWindow, ProviderUsageId } from '@ai-harness/core';

type Row = Record<string, unknown>;
type Money = Extract<AccountUsageMetric, { currency: AccountUsageCurrency }>['key'];
const LIMIT = 16;
const record = (value: unknown): Row | undefined => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Row : undefined;
const rows = (value: unknown): unknown[] => Array.isArray(value) ? value.slice(0, LIMIT) : [];
const decimal = (value: unknown): string | undefined => {
  const text = typeof value === 'number' ? String(value) : value;
  return typeof text === 'string' && text.length <= 64 && /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/u.test(text) ? text : undefined;
};
const numeric = (value: unknown): number | undefined => {
  const text = decimal(value);
  const number = text === undefined ? NaN : Number(text);
  return Number.isFinite(number) && number >= 0 && number <= Number.MAX_SAFE_INTEGER ? number : undefined;
};
const count = (value: unknown): number | undefined => {
  const number = numeric(value);
  return Number.isSafeInteger(number) ? number : undefined;
};
function milliseconds(value: number | undefined): number | undefined {
  return value !== undefined && value > 0 && value <= 253_402_300_799_999 ? Math.floor(value) : undefined;
}
function epoch(value: unknown): number | undefined {
  const number = numeric(value);
  if (number !== undefined) return milliseconds(number < 1_000_000_000_000 ? number * 1_000 : number);
  return typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?(?:Z|[+-]\d\d:\d\d)$/u.test(value)
    ? milliseconds(Date.parse(value)) : undefined;
}
const duration = (seconds: number | undefined) => seconds && seconds <= 366 * 86_400 ? Math.ceil(seconds / 60) : undefined;
const clamp = (number: number) => Math.min(100, number);

export function projectProviderUsage(provider: ProviderUsageId, payload: unknown, capturedAt: number): AccountUsageReport | undefined {
  const root = record(payload);
  if (!root) return undefined;
  const metrics: AccountUsageMetric[] = [], windows: AccountUsageWindow[] = [];
  const money = (currency: AccountUsageCurrency, row: Row, keys: Array<[Money, string]>) => {
    for (const [key, field] of keys) {
      const value = decimal(row[field]);
      if (value !== undefined && !metrics.some(metric => metric.key === key && 'currency' in metric && metric.currency === currency)) {
        metrics.push({ key, value, currency });
      }
    }
  };
  const percent = (kind: AccountUsageWindow['kind'], used: number, options: Pick<AccountUsageWindow, 'resetsAt' | 'minutes' | 'group'>) =>
    windows.push({ kind, unit: 'percent', used: clamp(used), remaining: 100 - clamp(used), limit: 100, ...options });

  switch (provider) {
    case 'deepseek':
      for (const raw of rows(root.balance_infos)) {
        const row = record(raw);
        if (row && (row.currency === 'USD' || row.currency === 'CNY')) money(row.currency, row,
          [['balance', 'total_balance'], ['granted', 'granted_balance'], ['topped-up', 'topped_up_balance']]);
      }
      if (!metrics.length) return undefined;
      if (typeof root.is_available === 'boolean') metrics.push({ key: 'availability', value: root.is_available });
      break;
    case 'openrouter': {
      const row = record(root.data);
      if (!row) return undefined;
      money('USD', row, [['daily', 'usage_daily'], ['weekly', 'usage_weekly'], ['monthly', 'usage_monthly'], ['spent', 'usage']]);
      const limit = numeric(row.limit), remaining = numeric(row.limit_remaining);
      const period = row.limit_reset;
      if (limit !== undefined) windows.push({ kind: 'key-limit', unit: 'currency', currency: 'USD', limit, remaining,
        used: remaining === undefined ? undefined : Math.max(0, limit - remaining),
        ...(period === 'daily' || period === 'weekly' || period === 'monthly' ? { period } : {}) });
      break;
    }
    case 'vercel-ai-gateway':
      money('USD', root, [['balance', 'balance'], ['spent', 'total_used']]);
      break;
    case 'moonshotai': case 'moonshotai-cn': {
      const row = record(root.data);
      if (root.code !== 0 || root.status !== true || !row) return undefined;
      money(provider === 'moonshotai' ? 'USD' : 'CNY', row,
        [['balance', 'available_balance'], ['voucher', 'voucher_balance'], ['cash', 'cash_balance']]);
      break;
    }
    case 'minimax': case 'minimax-cn': {
      const base = record(root.base_resp);
      if (base && base.status_code !== 0) return undefined;
      if (!Array.isArray(root.model_remains)) {
        money(provider === 'minimax' ? 'USD' : 'CNY', root,
          [['balance', 'available_amount'], ['cash', 'cash_balance'], ['voucher', 'voucher_balance'], ['credit', 'credit_balance']]);
        break;
      }
      for (const [group, raw] of rows(root.model_remains).entries()) {
        const row = record(raw);
        if (!row) continue;
        for (const [kind, prefix, startField, endField] of [
          ['rolling', 'current_interval_', 'start_time', 'end_time'], ['weekly', 'current_weekly_', 'weekly_start_time', 'weekly_end_time'],
        ] as const) {
          if (numeric(row[prefix + 'status']) === 3) { windows.push({ kind, group, unit: 'percent', unlimited: true }); continue; }
          const resetsAt = milliseconds(numeric(row[endField])), start = milliseconds(numeric(row[startField]));
          const minutes = resetsAt !== undefined && start !== undefined && resetsAt > start ? duration((resetsAt - start) / 1_000) : undefined;
          const left = numeric(row[prefix + 'remaining_percent']);
          const total = count(row[prefix + 'total_count']), value = count(row[prefix + 'usage_count']);
          if (total && value !== undefined && value <= total && left !== undefined) {
            // The provider has used both remaining-count and used-count conventions. Unambiguous
            // percentage evidence takes precedence; never guess a count from the field name alone.
            const remaining = Math.abs((total - value) / total * 100 - left) < Math.abs(value / total * 100 - left) ? total - value : value;
            windows.push({ kind, group, unit: 'count', limit: total, remaining, used: total - remaining, resetsAt, minutes });
          } else if (left !== undefined) percent(kind, 100 - clamp(left), { group, resetsAt, minutes });
        }
      }
      break;
    }
    case 'openai-codex': {
      const rate = (value: unknown, group?: number) => {
        const row = record(value);
        for (const kind of ['primary', 'secondary'] as const) {
          const detail = record(row?.[kind + '_window']), used = numeric(detail?.used_percent);
          if (used !== undefined) percent(kind, used, { group, minutes: duration(numeric(detail?.limit_window_seconds)), resetsAt: epoch(detail?.reset_at) });
        }
      };
      rate(root.rate_limit);
      rows(root.additional_rate_limits).forEach((raw, index) => rate(record(raw)?.rate_limit, index));
      const credits = record(root.credits), balance = numeric(credits?.balance);
      if (credits?.unlimited === true) metrics.push({ key: 'credits', value: 'unlimited' });
      else if (balance !== undefined) metrics.push({ key: 'credits', value: balance });
      break;
    }
    case 'opencode-go': {
      const row = record(root.usage) ?? root;
      for (const kind of ['rolling', 'weekly', 'monthly'] as const) {
        const window = record(row[kind]);
        if (!window) continue;
        const used = numeric(window.percent ?? window.usagePercent ?? window.usage_percent);
        if (used !== undefined) percent(kind, used, { resetsAt: epoch(window.resetsAt ?? window.resetAt ?? window.resets_at ?? window.reset_at) });
      }
      break;
    }
    case 'kimi-coding': {
      const quota = (kind: 'overall' | 'limit', value: unknown, group?: number, minutes?: number) => {
        const row = record(value), limit = count(row?.limit), used = count(row?.used);
        const remaining = count(row?.remaining) ?? (limit !== undefined && used !== undefined ? Math.max(0, limit - used) : undefined);
        if (limit !== undefined && remaining !== undefined && remaining <= limit) windows.push({ kind, group,
          unit: 'count', limit, used: used ?? limit - remaining, remaining, minutes, resetsAt: epoch(row?.resetTime) });
      };
      quota('overall', root.usage);
      rows(root.limits).forEach((raw, index) => {
        const row = record(raw), window = record(row?.window), span = numeric(window?.duration);
        const unit = window?.timeUnit;
        const scale = unit === 'TIME_UNIT_SECOND' ? 1 : unit === 'TIME_UNIT_MINUTE' ? 60
          : unit === 'TIME_UNIT_HOUR' ? 3_600 : unit === 'TIME_UNIT_DAY' ? 86_400 : undefined;
        quota('limit', row?.detail, index, duration(span && scale ? span * scale : undefined));
      });
      const parallel = count(record(root.parallel)?.limit);
      if (parallel !== undefined) metrics.push({ key: 'parallel', value: parallel });
      break;
    }
  }
  return metrics.length || windows.length ? { capturedAt, metrics, windows } : undefined;
}
