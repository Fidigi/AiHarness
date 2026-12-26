// Copy to e2e/ in the frozen test image. Display-only fixture; real Git/HTTP proof is separate.
import { test, expect } from './fixtures/test-budget';
import { installMockApi, mockSession } from './fixtures/mock-api';
for (const mobile of [false, true]) for (const theme of ['light', 'dark'] as const) test.describe(`${mobile ? 'mobile' : 'desktop'}-${theme}`, () => {
  const profile = `${mobile ? 'mobile' : 'desktop'}-${theme}`, locale = (mobile === (theme === 'light')) ? 'fr' : 'en';
  test.use({ viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 }, hasTouch: mobile, isMobile: mobile });
  test('review library and family', async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await page.addInitScript(({ theme, locale }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, sidebarVisible: true, theme }));
    }, { theme, locale });
    const parent = mockSession('review', 'Worktree review', [{ role: 'user', content: 'Review the worktree.' },
      { role: 'assistant', content: 'Review the independent checkout before merging.' }]);
    await installMockApi(page, { sessions: [parent], subagentRuns: [{ id: 'checked', parentSessionId: 'review', childSessionId: 'child',
      workspaceId: 'workspace-e2e', profileId: 'explore', profileName: 'Explore', task: 'Review the independent checkout.',
      provider: 'mock', status: 'completed', phase: 'completed', background: true, attention: false, turn: 1, maxTurns: 4,
      startedAt: '2025-01-01T10:00:00Z' }] });
    await page.route('**/api/sessions/review/side-chats', route => route.fulfill({ json: [{ id: 'detour', title: 'Release notes', updatedAt: parent.updatedAt }] }));
    await page.route('**/api/workspaces/session-library?*', route => route.fulfill({ json: { checkouts: [
      { cwd: '/workspace', projectName: 'Review project', projectId: 'fixture-group', branch: 'main', missing: false, sessions: [] },
      { cwd: '/linked', projectName: 'Review project', projectId: 'fixture-group', branch: 'feature/review', missing: false,
        sessions: [{ id: 'other', familyId: 'other', title: 'Independent review', running: true }] },
    ] } }));
    await page.goto('/chat/review?cwd=%2Fworkspace');
    if (mobile) await page.locator('.mobile-menu').click();
    const group = page.locator('.library-project').filter({ hasText: 'Review project' });
    await expect(group.getByRole('link', { name: /Independent review/ })).toHaveAttribute('href', '/chat/other?cwd=%2Flinked');
    await expect(group.locator('.library-checkout > header small')).toHaveText(['main', 'feature/review']);
    await page.screenshot({ path: `/tmp/library-${profile}.png`, animations: 'disabled' });
    if (mobile) await page.keyboard.press('Escape');
    const toggle = page.locator('.subagent-toggle'); await expect(toggle.locator('.subagent-toggle-count')).toHaveText('1'); await toggle.click();
    const panel = page.getByRole('complementary', { name: locale === 'fr' ? 'Famille de conversations' : 'Conversation family', exact: true });
    await expect(panel.getByRole('link', { name: 'Release notes' })).toHaveAttribute('href', '/chat/review?cwd=%2Fworkspace&side=detour');
    await expect(panel.locator('.subagent-run')).toContainText('Explore');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `/tmp/family-${profile}.png`, animations: 'disabled' });
  });
});
