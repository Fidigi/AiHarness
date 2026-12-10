import { expect, test } from './fixtures/test-budget';
import { installMockApi, mockSession } from './fixtures/mock-api';

for (const [locale, width, theme] of [
  ['en', 1440, 'light'], ['fr', 1440, 'dark'], ['fr', 320, 'light'], ['en', 390, 'dark'],
] as const) test.describe(`${locale}-${width}-${theme}`, () => {
  const mobile = width < 960, fr = locale === 'fr';
  test.use({ viewport: { width, height: mobile ? 844 : 900 }, hasTouch: mobile, isMobile: mobile, colorScheme: theme });
  test('keeps named message utilities reachable without disturbing the reading column', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const request = fr ? 'Vérifier cette proposition.' : 'Review this proposal.';
    const reply = fr ? '## Vérification\n\nLes tests ciblés passent.' : '## Review\n\nThe focused tests pass.';
    const session = mockSession('review', fr ? 'Vérification' : 'Review', [
      { role: 'user', content: request }, { role: 'assistant', content: reply },
    ]);
    const api = await installMockApi(page, { sessions: [session] });
    await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, theme }));
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        writeText: async (value: string) => { Reflect.set(window, 'copiedMessage', value); },
      } });
    }, { locale, theme });
    await page.goto('/chat/review?cwd=%2Fworkspace');
    const user = page.locator('.message.user');
    const answer = page.locator('.message.assistant');
    await expect(answer.getByRole('heading', { name: fr ? 'Vérification' : 'Review', exact: true })).toBeVisible();
    await expect(user.locator('time')).toBeVisible();
    const shot = `/tmp/message-touch-${locale}-${width}-${theme}.png`;
    await page.screenshot({ path: shot, animations: 'disabled' });
    for (const control of [
      user.getByRole('button', { name: fr ? 'Copier' : 'Copy', exact: true }),
      user.getByRole('button', { name: fr ? 'Modifier depuis ici' : 'Edit from here', exact: true }),
      user.getByRole('button', { name: fr ? 'Nouveau chat depuis ici' : 'New chat from here', exact: true }),
      answer.getByRole('button', { name: fr ? 'Copier' : 'Copy', exact: true }),
    ]) {
      await expect(control).toBeInViewport({ ratio: 1 }); await control.click({ trial: true });
      if (mobile) {
        const box = (await control.boundingBox())!;
        expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
      }
    }
    const copy = answer.getByRole('button', { name: fr ? 'Copier' : 'Copy', exact: true });
    if (mobile) await copy.tap(); else await copy.press('Enter');
    await expect.poll(() => page.evaluate(() => Reflect.get(window, 'copiedMessage'))).toBe(reply);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(api.requests.some(r => r.method !== 'GET' && /\/(runs|fork|clone|history)$/.test(r.path))).toBe(false);
  });
});
