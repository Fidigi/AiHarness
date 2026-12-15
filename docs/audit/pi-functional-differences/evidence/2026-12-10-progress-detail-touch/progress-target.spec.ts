import { test, expect } from './fixtures/test-budget';
import { installMockApi, mockSession } from './fixtures/mock-api';

for (const [locale, width, theme] of [
  ['en', 1440, 'light'], ['fr', 1440, 'dark'], ['fr', 320, 'light'], ['en', 390, 'dark'],
] as const) test.describe(`${locale}-${width}-${theme}`, () => {
  const mobile = width < 960, fr = locale === 'fr';
  test.use({ viewport: { width, height: mobile ? 844 : 900 }, hasTouch: mobile, isMobile: mobile, colorScheme: theme });
  test('keeps self-reported details reachable without turning them into host measurements', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, sidebarVisible: false, theme }));
    }, { locale, theme });
    const session = mockSession('review', 'Worktree review', [
      { role: 'user', content: fr ? 'Vérifier le résultat.' : 'Review the result.' },
      { role: 'tool', content: 'Saved review output.' },
      { role: 'assistant', content: fr ? '## Vérification\n\nLa revue est terminée.' : '## Review\n\nThe review is complete.' },
    ]);
    Object.assign(session.messages[1]!, { name: 'review', toolCallId: 'call-review', metadata: { toolProgress: {
      version: 1, toolCallId: 'call-review', toolName: 'review', status: 'completed', sequence: 2, durationMs: 180,
      omittedUpdates: 0, truncated: false, content: fr ? 'Trois entrées vérifiées.' : 'Reviewed three records.', details: { reviewed: 3 },
    } } });
    const api = await installMockApi(page, { sessions: [session] });
    await page.goto('/chat/review?cwd=%2Fworkspace');
    const progress = page.getByRole('region', { name: fr ? 'Progression de l’outil: review' : 'Tool progress: review', exact: true });
    const details = progress.locator('details');
    const summary = details.locator('summary');
    await expect(progress).toHaveAttribute('data-status', 'completed');
    await expect(details).toHaveJSProperty('open', false);
    const path = `/tmp/progress-target-${locale}-${width}-${theme}`;
    await page.screenshot({ path: `${path}-closed.png`, animations: 'disabled' });
    if (mobile) await summary.tap(); else await summary.press('Enter');
    await expect(details).toHaveJSProperty('open', true);
    await expect(details.locator('pre')).toHaveText('{\n  "reviewed": 3\n}');
    await expect(details).toContainText(fr ? 'utilisation, coût et permissions non vérifiés' : 'not verified usage, cost or permissions');
    await expect(progress.locator('small')).toContainText('0.18s');
    await page.screenshot({ path: `${path}.png`, animations: 'disabled' });
    if (mobile) {
      const target = (await summary.boundingBox())!;
      expect(Math.min(target.width, target.height)).toBeGreaterThanOrEqual(44);
    }
    await summary.press('Space');
    await expect(summary).toBeFocused(); await expect(details).toHaveJSProperty('open', false);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(api.requests.some(request => request.method !== 'GET' && /\/runs(?:\/|$)/.test(request.path))).toBe(false);
  });
});
