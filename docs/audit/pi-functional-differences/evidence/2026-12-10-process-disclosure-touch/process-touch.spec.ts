// Intercepted display only; content-transfer assertions live in chat.spec.ts.
import { test, expect } from './fixtures/test-budget';
import { installMockApi, mockSession } from './fixtures/mock-api';

for (const mobile of [false, true]) for (const theme of ['light', 'dark'] as const) test.describe(`${mobile ? 'mobile' : 'desktop'}-${theme}`, () => {
  const profile = `${mobile ? 'mobile' : 'desktop'}-${theme}`, fr = mobile === (theme === 'light');
  test.use({ viewport: mobile ? { width: fr ? 320 : 390, height: 844 } : { width: 1440, height: 900 }, hasTouch: mobile, isMobile: mobile, colorScheme: theme });
  test('review named output actions with an unavailable clipboard', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(({ theme, fr }) => {
      localStorage.setItem('ai-harness-locale', fr ? 'fr' : 'en');
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, sidebarVisible: false, theme }));
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    }, { theme, fr });
    const title = fr ? 'Vérifier la sortie' : 'Review output';
    const session = mockSession('output-review', title, [{ role: 'user', content: fr ? 'Vérifier les résultats.' : 'Review the results.' }]);
    session.messages.push({ id: 'output', role: 'assistant', timestamp: '2025-01-01T12:00:00Z', content: fr ? 'Les vérifications sont terminées.' : 'All checks are complete.', blocks: [
      { type: 'reasoning', text: fr ? 'Vérifier le résultat avant de répondre.' : 'Review the result before answering.' },
      { type: 'tool_call', id: 'check-call', name: 'inspect', input: { check: 'status' } },
      { type: 'tool_result', toolCallId: 'check-call', name: 'inspect', content: '\u001b[32mCheck 1 · OK\u001b[0m\nCheck 2 · OK', fullContent: 'Check 1 · OK\nCheck 2 · OK\nCheck 3 · OK', truncated: true },
    ] });
    await installMockApi(page, { sessions: [session] }); await page.goto('/chat/output-review?cwd=%2Fworkspace');
    const result = page.locator('.agent-process details').filter({ hasText: fr ? 'Résultat d’outil: inspect' : 'Tool result: inspect' });
    await expect(result).toHaveJSProperty('open', false);
    await page.screenshot({ path: `/tmp/process-${profile}-closed.png`, animations: 'disabled' });
    const summary = result.locator('summary');
    if (mobile) await summary.tap(); else await summary.press('Enter');
    await expect(result).toHaveJSProperty('open', true);
    const toolbar = result.getByRole('toolbar', { name: fr ? 'Actions du bloc de processus' : 'Process block actions' });
    const copy = toolbar.getByRole('button', { name: fr ? 'Copier' : 'Copy', exact: true });
    const download = toolbar.getByRole('button', { name: fr ? 'Télécharger' : 'Download', exact: true });
    const expand = toolbar.getByRole('button', { name: fr ? 'Afficher la sortie complète' : 'Show complete output', exact: true });
    await expect(download).toBeVisible(); await expect(expand).toHaveAttribute('aria-expanded', 'false');
    await copy.focus(); await page.keyboard.press('Enter');
    await expect(result.getByRole('status')).toHaveText(fr ? 'Impossible de copier la sortie.' : 'Could not copy the output.');
    await expect(copy).toBeFocused();
    if (mobile) for (const control of [copy, download, expand]) {
      const box = await control.boundingBox(); expect(box!.width).toBeGreaterThanOrEqual(44); expect(box!.height).toBeGreaterThanOrEqual(44);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `/tmp/process-${profile}.png`, animations: 'disabled' });
    const summaries = page.locator('.agent-process details > summary');
    await expect(summaries).toHaveCount(3);
    if (mobile) for (const control of await summaries.all()) {
      const box = (await control.boundingBox())!;
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    }
    await summary.press('Space'); await expect(summary).toBeFocused();
    await expect(result).toHaveJSProperty('open', false);
  });
});
