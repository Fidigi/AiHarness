// Copy to e2e/ in the frozen test image. Display-only; the live lifecycle test owns HTTP evidence.
import { test, expect } from './fixtures/test-budget';
import { installMockApi, mockSession } from './fixtures/mock-api';
for (const mobile of [false, true]) for (const theme of ['light', 'dark'] as const) test.describe(`${mobile ? 'mobile' : 'desktop'}-${theme}`, () => {
  const profile = `${mobile ? 'mobile' : 'desktop'}-${theme}`, locale = (mobile === (theme === 'light')) ? 'fr' : 'en';
  test.use({ viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 }, hasTouch: mobile, isMobile: mobile });
  test('review read-only child pane', async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await page.addInitScript(({ theme, locale }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, sidebarVisible: false, theme }));
    }, { theme, locale });
    const parent = mockSession('review', 'Worktree review', [{ role: 'user', content: 'Review the worktree.' },
      { role: 'assistant', content: 'The independent checkout has been reviewed.' }]);
    const child = mockSession('child', 'Independent verification', [{ role: 'user', content: 'Inspect the checkout without editing files.' },
      { role: 'assistant', content: '### Review results\n\n- No tracked changes.\n- The current branch is `feature/review`.' }]);
    await installMockApi(page, { sessions: [parent], subagentRuns: [{ id: 'checked', parentSessionId: 'review', childSessionId: 'child',
      workspaceId: 'workspace-e2e', profileId: 'explore', profileName: 'Explore', task: 'Review the independent checkout.',
      provider: 'mock', status: 'completed', phase: 'completed', background: true, attention: false, turn: 1, maxTurns: 4,
      startedAt: '2025-01-01T10:00:00Z' }] });
    await page.route('**/api/sessions/child/messages?*', route => {
      const p = new URL(route.request().url()).searchParams;
      expect(p.get('expectedCwd')).toBe('/workspace'); expect(p.get('expectedParentId')).toBe(parent.id);
      return route.fulfill({ json: { source: { id: child.id, title: child.title, cwd: '/workspace' }, messages: child.messages } });
    });
    await page.goto('/chat/review?cwd=%2Fworkspace');
    const toggle = page.locator('.subagent-toggle'); await expect(toggle.locator('.subagent-toggle-count')).toHaveText('1'); await toggle.click();
    await page.getByRole('button', { name: locale === 'fr' ? 'Voir dans le panneau' : 'View in panel', exact: true }).click();
    const pane = page.locator('.child-history-panel'); await expect(pane.getByRole('heading', { name: 'Review results' })).toBeVisible();
    await expect(pane.getByRole('button', { name: locale === 'fr' ? 'Fermer' : 'Close', exact: true })).toBeFocused();
    if (mobile) for (const action of await pane.locator('header a,header button').all()) {
      const box = await action.boundingBox(); expect(box?.width).toBeGreaterThanOrEqual(44); expect(box?.height).toBeGreaterThanOrEqual(44);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `/tmp/child-${profile}.png`, animations: 'disabled' });
    await page.keyboard.press('Escape'); await expect(pane).toHaveCount(0); await expect(toggle).toBeFocused();
  });
});
