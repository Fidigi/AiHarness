import { test, expect } from './fixtures/test-budget';
import { installMockApi, mockSession } from './fixtures/mock-api';

for (const [locale, width, theme] of [
  ['en', 1440, 'light'], ['fr', 1440, 'dark'], ['fr', 320, 'light'], ['en', 390, 'dark'],
] as const) test.describe(`${locale}-${width}-${theme}`, () => {
  const mobile = width < 960, fr = locale === 'fr';
  test.use({ viewport: { width, height: mobile ? 844 : 900 }, hasTouch: mobile, isMobile: mobile, colorScheme: theme });
  test('copies only the selected journal message with truthful status', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(locale => {
      localStorage.setItem('ai-harness-locale', locale);
      let stored = '', denied = true;
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        readText: async () => stored,
        writeText: async (value: string) => {
          if (denied) { denied = false; throw new DOMException('Denied', 'NotAllowedError'); }
          stored = value;
        },
      } });
    }, locale);
    const parent = mockSession('family', 'Worktree review', [{ role: 'user', content: 'Review the worktree.' }]);
    const text = '## Review results\n\n- No tracked changes.\n- Branch: `feature/review` — résumé ✅';
    const child = { ...mockSession('saved-review', 'Independent workspace review', [
      { role: 'tool', content: 'Separate tool output' },
      { role: 'assistant', content: text },
    ]), parentId: parent.id, metadata: { subagent: true } };
    const api = await installMockApi(page, { sessions: [parent, child] });
    await page.route('**/api/sessions/saved-review/messages?*', route => {
      const p = new URL(route.request().url()).searchParams;
      expect(p.get('expectedCwd')).toBe('/workspace');
      expect(p.get('expectedParentId')).toBe(parent.id);
      return route.fulfill({ json: { source: { id: child.id, title: child.title, cwd: '/workspace' }, messages: child.messages } });
    });
    await page.goto('/chat/family?cwd=%2Fworkspace');
    const draft = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
    await draft.fill(fr ? 'Brouillon du parent' : 'Parent draft');
    const toggle = page.locator('.subagent-toggle'); await toggle.click();
    await page.getByRole('button', { name: child.title, exact: true }).click();
    const pane = page.locator('.child-history-panel');
    const log = pane.getByRole('log');
    const source = log.locator('article').filter({ has: page.getByRole('heading', { name: 'Review results', exact: true }) });
    const label = fr ? 'Copier le message' : 'Copy message';
    await expect(log.getByRole('button', { name: label, exact: true })).toHaveCount(1);
    const copy = source.getByRole('button', { name: label, exact: true });
    if (mobile) {
      const target = await copy.boundingBox();
      expect(target!.width).toBeGreaterThanOrEqual(44); expect(target!.height).toBeGreaterThanOrEqual(44);
    }
    await copy.press('Enter');
    await expect(source.getByRole('status')).toHaveText(fr ? 'Impossible de copier ce message.' : 'Could not copy this message.');
    await expect(copy).toBeFocused();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('');
    await page.screenshot({ path: `/tmp/child-copy-${locale}-${width}-${theme}.png`, animations: 'disabled' });
    await page.keyboard.press('Enter');
    await expect(source.getByRole('status')).toHaveText(fr ? 'Message copié.' : 'Message copied.');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(text);
    await expect(copy).toBeFocused();
    await expect(draft).toHaveValue(fr ? 'Brouillon du parent' : 'Parent draft');
    await expect(pane.getByRole('textbox')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.keyboard.press('Escape');
    await expect(pane).toHaveCount(0); await expect(toggle).toBeFocused();
    expect(api.requests.some(request => request.method !== 'GET' && /\/runs(?:\/|$)/.test(request.path))).toBe(false);
  });
});
