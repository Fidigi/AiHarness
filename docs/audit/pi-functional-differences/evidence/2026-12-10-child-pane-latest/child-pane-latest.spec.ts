import { test, expect } from './fixtures/test-budget';
import { installMockApi, mockSession } from './fixtures/mock-api';

for (const [locale, width, theme] of [
  ['en', 1440, 'light'], ['fr', 1440, 'dark'], ['fr', 320, 'light'], ['en', 390, 'dark'],
] as const) test.describe(`${locale}-${width}-${theme}`, () => {
  const mobile = width < 960, fr = locale === 'fr';
  test.use({ viewport: { width, height: mobile ? 844 : 900 }, hasTouch: mobile, isMobile: mobile, colorScheme: theme });
  test('keeps an explicit route back to latest when an earlier child page refuses', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(locale => localStorage.setItem('ai-harness-locale', locale), locale);
    const parent = mockSession('family', 'Worktree review', [{ role: 'user', content: 'Review the worktree.' }]);
    const child = { ...mockSession('saved-review', 'Independent workspace review', [
      { role: 'assistant', content: 'Latest child reply.' },
    ]), parentId: parent.id, metadata: { subagent: true } };
    const api = await installMockApi(page, { sessions: [parent, child] });
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const reads: (string | null)[] = [];
    await page.route('**/api/sessions/saved-review/messages?*', async route => {
      const p = new URL(route.request().url()).searchParams;
      expect(p.get('expectedCwd')).toBe('/workspace');
      expect(p.get('expectedParentId')).toBe(parent.id);
      reads.push(p.get('before'));
      if (p.has('before')) {
        await gate;
        return route.fulfill({ status: 409, json: { code: 'SESSION_FAMILY_CHANGED', error: 'History scope changed.' } });
      }
      return route.fulfill({ json: { source: { id: child.id, title: child.title, cwd: '/workspace' },
        messages: child.messages, nextBefore: 'previous-child-entry' } });
    });
    await page.goto('/chat/family?cwd=%2Fworkspace');
    const draft = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
    await draft.fill('Parent draft');
    const toggle = page.locator('.subagent-toggle'); await toggle.click();
    await page.getByRole('button', { name: child.title, exact: true }).click();
    const pane = page.locator('.child-history-panel');
    await expect(pane.getByRole('log')).toContainText('Latest child reply.');
    const earlier = pane.getByRole('button', { name: fr ? 'Charger les messages précédents' : 'Load earlier messages', exact: true });
    const latest = pane.getByRole('button', { name: fr ? 'Messages récents' : 'Latest messages', exact: true });
    try {
      await earlier.press('Enter');
      await expect(pane.getByRole('status')).toBeVisible();
      await expect(latest).toBeFocused();
      await expect(pane.getByRole('log')).toHaveCount(0);
      release();
      await expect(pane.getByRole('alert')).toHaveText(fr ? 'Impossible de charger l’historique.' : 'Message history could not be loaded.');
      await expect(pane.getByRole('link')).toHaveCount(0);
      await expect(latest).toBeFocused();
      await expect(latest).toBeInViewport({ ratio: 1 });
      if (mobile) expect((await latest.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      expect(reads).toEqual([null, 'previous-child-entry']);
      await page.screenshot({ path: `/tmp/child-latest-${locale}-${width}-${theme}.png`, animations: 'disabled' });
      await page.keyboard.press('Enter');
      await expect(pane.getByRole('log')).toContainText('Latest child reply.');
      await expect(latest).toBeFocused();
      await expect(latest).toHaveAttribute('aria-disabled', 'true');
      expect(reads).toEqual([null, 'previous-child-entry', null]);
      await expect(draft).toHaveValue('Parent draft');
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.keyboard.press('Escape');
      await expect(pane).toHaveCount(0); await expect(toggle).toBeFocused();
      expect(api.requests.some(request => request.method !== 'GET' && /\/runs(?:\/|$)/.test(request.path))).toBe(false);
    } finally { release(); }
  });
});
