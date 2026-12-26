import { test, expect } from './fixtures/test-budget';
import { installMockApi, mockSession } from './fixtures/mock-api';

for (const [locale, width, theme] of [
  ['en', 1440, 'light'], ['fr', 1440, 'dark'], ['fr', 320, 'light'], ['en', 390, 'dark'],
] as const) test.describe(`${locale}-${width}-${theme}`, () => {
  const mobile = width < 960, fr = locale === 'fr';
  test.use({ viewport: { width, height: mobile ? 844 : 900 }, hasTouch: mobile, isMobile: mobile, colorScheme: theme });
  test('distinguishes valid saved terminal progress from a foreign or still running frame', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(locale => {
      localStorage.setItem('ai-harness-locale', locale);
    }, locale);
    const parent = mockSession('family', 'Worktree review', [{ role: 'user', content: 'Review the worktree.' }]);
    const child = { ...mockSession('saved-review', 'Independent workspace review', [
      { role: 'tool', content: 'Saved review output.' },
      { role: 'tool', content: 'Second saved output.' }, { role: 'tool', content: 'Third saved output.' },
    ]), parentId: parent.id, metadata: { subagent: true } };
    const api = await installMockApi(page, { sessions: [parent, child] });
    const messages = child.messages.map((message, index) => ({
      ...message, name: 'review', toolCallId: `call-${index}`,
      metadata: { toolProgress: { version: 1, toolCallId: index === 1 ? 'different-call' : `call-${index}`, toolName: 'review',
        status: index === 2 ? 'running' : 'completed', sequence: 2, durationMs: 180, omittedUpdates: 0, truncated: false,
        content: ['Reviewed three records.', 'Foreign report text', 'Running report text'][index], details: { reviewed: 3 } } },
    }));
    await page.route('**/api/sessions/saved-review/messages?*', route => {
      const p = new URL(route.request().url()).searchParams;
      expect(p.get('expectedCwd')).toBe('/workspace'); expect(p.get('expectedParentId')).toBe(parent.id);
      return route.fulfill({ json: { source: { id: child.id, title: child.title, cwd: '/workspace' }, messages } });
    });
    await page.goto('/chat/family?cwd=%2Fworkspace');
    const draft = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
    await draft.fill(fr ? 'Brouillon du parent' : 'Parent draft');
    await page.locator('.subagent-toggle').click();
    await page.getByRole('button', { name: child.title, exact: true }).click();
    const log = page.locator('.child-history-panel').getByRole('log');
    const progress = log.locator('.generic-tool-progress[data-status="completed"]');
    await expect(progress).toHaveCount(1);
    await expect(progress).toContainText('Reviewed three records.');
    await expect(log.locator('.generic-tool-progress')).toHaveCount(1);
    await expect(log).not.toContainText('Foreign report text');
    await expect(log).not.toContainText('Running report text');
    await expect(log).toContainText('Third saved output.');
    const details = progress.locator('summary');
    if (mobile) expect((await details.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await details.press('Enter');
    const reported = progress.locator('details pre');
    await expect(reported).toContainText('"reviewed": 3');
    await reported.scrollIntoViewIfNeeded();
    await expect(reported).toBeInViewport({ ratio: 1 });
    await expect(details).toBeFocused();
    await expect(draft).toHaveValue(fr ? 'Brouillon du parent' : 'Parent draft');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `/tmp/child-progress-${locale}-${width}-${theme}.png`, animations: 'disabled' });
    expect(api.requests.some(request => request.method !== 'GET' && /\/runs(?:\/|$)/.test(request.path))).toBe(false);
  });
});
