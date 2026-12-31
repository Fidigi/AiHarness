import { expect, type Locator } from '@playwright/test';

export async function expectComposerScopeClearance(summary: Locator): Promise<void> {
  await expect(summary).toBeFocused();
  const { width, offset, outline, firstRow } = await summary.evaluate(element => {
    const style = getComputedStyle(element);
    const width = parseFloat(style.outlineWidth), offset = parseFloat(style.outlineOffset);
    return { width, offset, outline: element.getBoundingClientRect().bottom + width + offset,
      firstRow: element.nextElementSibling!.getBoundingClientRect().top };
  });
  expect(width).toBe(3);
  expect(offset).toBe(2);
  expect(outline, 'The focus ring must not enter the revealed scope rows').toBeLessThanOrEqual(firstRow);
}
