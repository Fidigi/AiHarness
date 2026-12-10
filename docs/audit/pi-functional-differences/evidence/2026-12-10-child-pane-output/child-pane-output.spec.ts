import { test, expect } from './fixtures/test-budget';
import { installMockApi, mockSession } from './fixtures/mock-api';

for (const [locale, width, theme] of [
  ['en', 1440, 'light'], ['fr', 1440, 'dark'], ['fr', 320, 'light'], ['en', 390, 'dark'],
] as const) test.describe(`${locale}-${width}-${theme}`, () => {
  const mobile = width < 960, fr = locale === 'fr';
  test.use({ viewport: { width, height: mobile ? 844 : 900 }, hasTouch: mobile, isMobile: mobile, colorScheme: theme });
  test('shows complete canonical output without opening files or dropping attachments', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(locale => {
      localStorage.setItem('ai-harness-locale', locale);
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    }, locale);
    const parent = mockSession('family', 'Worktree review', [{ role: 'user', content: 'Review the worktree.' }]);
    const child = { ...mockSession('saved-review', 'Independent workspace review', [
      { role: 'tool', content: 'Saved output.' }, { role: 'tool', content: 'Legacy preview.' },
    ]), parentId: parent.id, metadata: { subagent: true } };
    const api = await installMockApi(page, { sessions: [parent, child] });
    const messages = [
      { ...child.messages[0], name: 'review', blocks: [
        { type: 'tool_result', content: 'Saved output.', truncated: true, fullContent: `${mobile ? 'Saved output.' : '\u001b[36mSaved output.\u001b[0m'}\nworkspace-note.txt:14\nEnd of complete output.` },
        { type: 'image', url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jfEQAAAAASUVORK5CYII=', name: 'Tool attachment' },
      ] },
      { ...child.messages[1], blocks: [{ type: 'tool_result', content: 'Not the saved preview.', truncated: true, fullContent: 'Do not render this mismatched result.' }] },
    ];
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
    const block = log.locator('.tool-block');
    await expect(block).toHaveCount(1);
    await expect(log.getByAltText('Tool attachment')).toBeVisible();
    await expect(log).toContainText('Legacy preview.');
    await expect(log).not.toContainText('Do not render this mismatched result.');
    await expect(block).not.toContainText('End of complete output.');
    const expand = block.getByRole('button', { name: fr ? 'Afficher la sortie complète' : 'Show complete output', exact: true });
    if (mobile) {
      expect((await expand.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await expand.tap();
    } else await expand.press('Enter');
    await expect(block).toContainText('End of complete output.');
    await expect(block.getByRole('link')).toHaveCount(0);
    await expect(block.getByRole('button', { name: /workspace-note/ })).toHaveCount(0);
    const copy = block.getByRole('button', { name: fr ? 'Copier' : 'Copy', exact: true });
    await copy.press('Enter');
    await expect(copy).toBeFocused();
    await expect(block.getByRole('status')).toHaveText(fr ? 'Impossible de copier la sortie.' : 'Could not copy the output.');
    await expect(draft).toHaveValue(fr ? 'Brouillon du parent' : 'Parent draft');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `/tmp/child-output-${locale}-${width}-${theme}.png`, animations: 'disabled' });
    expect(api.requests.some(request => request.method !== 'GET' && /\/runs(?:\/|$)/.test(request.path))).toBe(false);
  });
});
