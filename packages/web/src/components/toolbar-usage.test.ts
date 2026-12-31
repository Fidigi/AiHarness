import { describe, expect, it } from 'vitest';
import { estimatedContext, toolbarUsage } from './toolbar-usage';

const usage = { inputTokens: 1_234, outputTokens: 0, cacheReadTokens: 65, cacheWriteTokens: 8, totalTokens: 120_000, costUsd: 0.000015 };

describe('conversation toolbar measurements', () => {
  it('distinguishes known values, zero and missing cells, retaining exact values for details', () => {
    expect(toolbarUsage(undefined, 'en')).toEqual([]);
    expect(toolbarUsage({ usage: { inputTokens: 0, outputTokens: -1, costUsd: NaN }, contextWindowTokens: 50 }, 'en')).toEqual([]);
    expect(toolbarUsage({ usage }, 'en')).toEqual([
      { kind: 'input', text: '1.2K', exact: '1,234' },
      { kind: 'read', text: '65', exact: '65' },
      { kind: 'write', text: '8', exact: '8' },
      { kind: 'cost', text: '<$0.0001', exact: '$0.000015' },
    ]);
  });

  it('uses the independent estimate, without a synthetic percentage or hiding pressure above capacity', () => {
    expect(estimatedContext({ contextWindowTokens: 100 })).toBeUndefined();
    expect(estimatedContext({ estimatedContextTokens: 30, contextWindowTokens: 0 })).toBeUndefined();
    expect(toolbarUsage({ usage, estimatedContextTokens: 101, contextWindowTokens: 100 }, 'en').at(-1)).toMatchObject({
      kind: 'context', text: '≈101%', exact: '≈101 / 100 (101.0%)', pressure: 'high',
    });
    expect(toolbarUsage({ estimatedContextTokens: 0, contextWindowTokens: 100 }, 'en').at(-1)).toMatchObject({ kind: 'context', text: '≈0%' });
  });
});
