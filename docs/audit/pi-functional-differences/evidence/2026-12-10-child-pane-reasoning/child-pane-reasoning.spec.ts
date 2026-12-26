import { test, expect } from './fixtures/test-budget';
import { installMockApi, mockSession } from './fixtures/mock-api';

for (const [locale, width, theme, initiallyOpen] of [
  ['en', 1440, 'light', false], ['fr', 1440, 'dark', true], ['fr', 320, 'light', false], ['en', 390, 'dark', true],
] as const) test.describe(`${locale}-${width}-${theme}`, () => {
  const mobile = width < 960, fr = locale === 'fr';
  test.use({ viewport: { width, height: mobile ? 844 : 900 }, hasTouch: mobile, isMobile: mobile, colorScheme: theme });
  test('shows and copies visible saved reasoning, separately from the reply', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(({ locale, initiallyOpen }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, reasoningOpen: initiallyOpen }));
      let text = '';
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        readText: async () => text, writeText: async (value: string) => { text = value; },
      } });
    }, { locale, initiallyOpen });
    const parent = mockSession('family', 'Worktree review', [{ role: 'user', content: 'Review the worktree.' }]);
    const child = { ...mockSession('saved-review', 'Independent workspace review', [
      { role: 'assistant', content: 'Reviewed three records.' },
    ]), parentId: parent.id, metadata: { subagent: true } };
    const api = await installMockApi(page, { sessions: [parent, child] });
    const visible = 'Saved reasoning — workspace-note.txt:14';
    await page.route('**/api/sessions/saved-review/messages?*', route => {
      const p = new URL(route.request().url()).searchParams;
      expect(p.get('expectedCwd')).toBe('/workspace'); expect(p.get('expectedParentId')).toBe(parent.id);
      return route.fulfill({ json: { source: { id: child.id, title: child.title, cwd: '/workspace' }, messages: [{
        ...child.messages[0], blocks: [
          { type: 'reasoning', text: visible, thinkingSignature: 'OPAQUE_FIXTURE_ONLY' },
          { type: 'reasoning', text: '    ' },
          { type: 'reasoning', text: 'REDACTED_FIXTURE_ONLY', redacted: true },
        ],
      }] } });
    });
    await page.goto('/chat/family?cwd=%2Fworkspace');
    const draft = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
    await draft.fill(fr ? 'Brouillon du parent' : 'Parent draft');
    const toggle = page.locator('.subagent-toggle'); await toggle.click();
    await page.getByRole('button', { name: child.title, exact: true }).click();
    const pane = page.locator('.child-history-panel');
    const reasoning = pane.locator('.reasoning-block');
    await expect(reasoning).toHaveCount(1);
    const summary = reasoning.locator('summary');
    if (mobile) expect((await summary.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    if (!initiallyOpen) {
      await expect(reasoning.locator('pre')).toBeHidden();
      await summary.press('Enter');
    }
    await expect(reasoning.locator('pre')).toBeVisible();
    const copy = reasoning.getByRole('button', { name: fr ? 'Copier' : 'Copy', exact: true });
    await copy.press('Enter');
    await expect(copy).toBeFocused();
    await expect(reasoning.getByRole('status')).toHaveText(fr ? 'Sortie copiée.' : 'Output copied.');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(visible);
    await expect(pane).not.toContainText(/(?:OPAQUE|REDACTED)_FIXTURE_ONLY/);
    await expect(reasoning.getByRole('link')).toHaveCount(0);
    await expect(pane.getByRole('log')).toContainText('Reviewed three records.');
    await expect(draft).toHaveValue(fr ? 'Brouillon du parent' : 'Parent draft');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `/tmp/child-reasoning-${locale}-${width}-${theme}.png`, animations: 'disabled' });
    await page.keyboard.press('Escape');
    await expect(pane).toHaveCount(0); await expect(toggle).toBeFocused();
    expect(api.requests.some(request => request.method !== 'GET' && /\/runs(?:\/|$)/.test(request.path))).toBe(false);
  });
});
