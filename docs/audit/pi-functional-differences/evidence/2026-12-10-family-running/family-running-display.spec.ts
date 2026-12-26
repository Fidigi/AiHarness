// Intercepted membership and activity; the native run lifecycle is exercised separately.
import { test, expect } from './fixtures/test-budget';
import { installMockApi, mockSession } from './fixtures/mock-api';

for (const mobile of [false, true]) for (const theme of ['light', 'dark'] as const) test.describe(`${mobile ? 'mobile' : 'desktop'}-${theme}`, () => {
  const profile = `${mobile ? 'mobile' : 'desktop'}-${theme}`, fr = mobile === (theme === 'light');
  test.use({ viewport: mobile ? { width: 390, height: 640 } : { width: 1440, height: 900 }, hasTouch: mobile, isMobile: mobile, colorScheme: theme });
  test('marks only the exact running family member and retires its badge', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(({ fr, theme }) => {
      localStorage.setItem('ai-harness-locale', fr ? 'fr' : 'en');
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, sidebarVisible: false, theme }));
    }, { fr, theme });
    const parent = mockSession('family-parent', fr ? 'Conversation de travail' : 'Working conversation');
    const side = mockSession('side-running', fr ? 'Lecture en cours' : 'Active reading');
    const other = mockSession('side-not-running', fr ? 'Autre lecture' : 'Another reading');
    await installMockApi(page, { sessions: [parent] });
    await page.route('**/api/sessions/family-parent/side-chats', route => route.fulfill({ json: [side, other].map(({ id, title, updatedAt }) => ({ id, title, updatedAt })) }));
    let streaming = true;
    const run = { id: 'matching-run', sessionId: side.id, cwd: parent.cwd, workspaceId: parent.workspaceId, provider: 'mock',
      phase: 'streaming', steerQueue: [], followUpQueue: [], lastSequence: 4 };
    // Same workspace ID is not a substitute for the exact checkout of the family link.
    const foreign = { ...run, id: 'nonmatching-run', sessionId: other.id, cwd: '/different-checkout' };
    await page.route('**/api/agent/running', route => route.fulfill({ json: streaming ? [run, foreign] : [foreign] }));
    await page.route('**/api/agent/runs/matching-run', route => route.fulfill({ json: { ...run, phase: 'stopped', lastSequence: 5 } }));
    await page.goto('/chat/family-parent?cwd=%2Fworkspace');
    const button = page.getByRole('button', { name: new RegExp(`^${fr ? 'Famille de conversations' : 'Conversation family'}`) });
    if (mobile) await button.tap(); else { await button.focus(); await page.keyboard.press('Enter'); }
    const family = page.getByRole('navigation', { name: fr ? 'Conversations de la famille' : 'Family conversations' });
    const badge = (title: string) => family.getByRole('link', { name: new RegExp(`^${title}`) }).getByRole('img', { name: fr ? 'Agent en cours' : 'Agent running' });
    await expect(badge(side.title)).toBeVisible(); await expect(badge(other.title)).toHaveCount(0);
    await expect(family.getByRole('link', { name: other.title, exact: true })).toBeVisible();
    await expect(family.getByRole('link', { name: new RegExp(`^${side.title}`) })).toHaveAttribute('href', '/chat/family-parent?cwd=%2Fworkspace&side=side-running');
    await page.screenshot({ path: `/tmp/family-running-${profile}.png`, animations: 'disabled' });
    streaming = false;
    await expect(badge(side.title)).toHaveCount(0); await expect(badge(other.title)).toHaveCount(0);
  });
});
