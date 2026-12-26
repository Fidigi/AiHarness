import { test, expect } from './fixtures/test-budget';
import { installMockApi, mockSession } from './fixtures/mock-api';

for (const [locale, width, theme] of [
  ['en', 1440, 'light'], ['fr', 1440, 'dark'], ['fr', 390, 'light'], ['en', 390, 'dark'],
] as const) test.describe(`${locale}-${width}-${theme}`, () => {
  const mobile = width === 390;
  test.use({ viewport: { width, height: mobile ? 844 : 900 }, hasTouch: mobile, isMobile: mobile, colorScheme: theme });
  test('reviews literal code and clipboard feedback', async ({ page }) => {
    await page.addInitScript(locale => {
      localStorage.setItem('ai-harness-locale', locale);
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        writeText: async () => { throw new DOMException('Denied', 'NotAllowedError'); },
      } });
    }, locale);
    await installMockApi(page, { sessions: [mockSession('review', 'Worktree review', [
      { role: 'user', content: 'Review the implementation in this checkout. Summarize the changes and suggest an independent follow-up.' },
      { role: 'assistant', content: '## Worktree review\n\nThe implementation is ready for an independent review.\n\n- Keep each checkout isolated.\n- Open a side conversation for a focused question.\n\n```ts\nexport const reviewed = true;\n```\n\nSee [README.md](README.md) for the review checklist.' },
    ])], workspaceFiles: [{ path: 'README.md', content: 'Audit notes' }] });
    await page.goto('/chat/review');
    const block = page.locator('.code-container');
    const fr = locale === 'fr';
    const copy = block.getByRole('button', { name: fr ? 'Copier' : 'Copy', exact: true });
    await expect(copy).toBeInViewport({ ratio: 1 });
    const name = `/tmp/code-${locale}-${width}-${theme}`;
    await page.screenshot({ path: `${name}.png`, animations: 'disabled' });
    if (mobile) {
      const target = await copy.boundingBox();
      expect(target!.width).toBeGreaterThanOrEqual(44); expect(target!.height).toBeGreaterThanOrEqual(44);
    }
    await copy.press('Enter');
    await expect(block.getByRole('status')).toHaveText(fr ? 'Impossible de copier le code.' : 'Could not copy the code.');
    await expect(copy).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `${name}-refusal.png`, animations: 'disabled' });
  });
});
