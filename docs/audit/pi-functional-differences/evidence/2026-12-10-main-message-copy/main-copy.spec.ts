import { expect, test } from './fixtures/test-budget';
import { installMockApi, mockSession } from './fixtures/mock-api';

for (const [locale, width, theme] of [
  ['en', 1440, 'light'], ['fr', 1440, 'dark'], ['fr', 320, 'light'], ['en', 390, 'dark'],
] as const) test.describe(`${locale}-${width}-${theme}`, () => {
  const mobile = width < 960, fr = locale === 'fr';
  test.use({ viewport: { width, height: mobile ? 844 : 900 }, hasTouch: mobile, isMobile: mobile, colorScheme: theme });
  test('reports the exact message copy outcome without renaming or moving focus', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const request = fr ? 'Vérifier cette proposition.' : 'Review this proposal.';
    const reply = fr ? '## Vérification\n\nLes tests ciblés passent.' : '## Review\n\nThe focused tests pass.';
    const copied = fr ? 'Message copié.' : 'Message copied.';
    const failed = fr ? 'Impossible de copier ce message.' : 'Could not copy this message.';
    const session = mockSession('review', fr ? 'Vérification' : 'Review', [
      { role: 'user', content: request }, { role: 'assistant', content: reply },
    ]);
    const api = await installMockApi(page, { sessions: [session] });
    await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, theme }));
      let attempt = 0;
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        writeText: async (value: string) => {
          if (++attempt === 1) throw new DOMException('Denied by fixture', 'NotAllowedError');
          Reflect.set(window, 'copiedMessage', value);
        },
      } });
    }, { locale, theme });
    await page.goto('/chat/review?cwd=%2Fworkspace');
    const user = page.locator('.message.user');
    const answer = page.locator('.message.assistant');
    await expect(answer.getByRole('heading', { name: fr ? 'Vérification' : 'Review', exact: true })).toBeVisible();
    await expect(user.locator('time')).toBeVisible();
    const shot = `/tmp/main-copy-${locale}-${width}-${theme}`;
    await page.screenshot({ path: `${shot}.png`, animations: 'disabled' });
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
    const copy = user.getByRole('button', { name: fr ? 'Copier' : 'Copy', exact: true });
    await copy.press('Enter');
    expect(await page.evaluate(() => Reflect.get(window, 'copiedMessage'))).toBeUndefined();
    await page.screenshot({ path: `${shot}-refused.png`, animations: 'disabled' });
    await expect(user.getByRole('status')).toHaveText(failed);
    await expect(copy).toBeFocused();
    await copy.press('Enter');
    await expect(user.getByRole('status')).toHaveText(copied); await expect(copy).toBeFocused();
    expect(await page.evaluate(() => Reflect.get(window, 'copiedMessage'))).toBe(request);
    await page.screenshot({ path: `${shot}-copied.png`, animations: 'disabled' });
    const answerCopy = answer.getByRole('button', { name: fr ? 'Copier' : 'Copy', exact: true });
    if (mobile) await answerCopy.tap(); else await answerCopy.press('Enter');
    await expect(answer.getByRole('status')).toHaveText(copied);
    expect(await page.evaluate(() => Reflect.get(window, 'copiedMessage'))).toBe(reply);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(api.requests.some(r => r.method !== 'GET' && /\/(runs|fork|clone|history)$/.test(r.path))).toBe(false);
  });
});
