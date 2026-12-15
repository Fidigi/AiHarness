import { readFile } from 'node:fs/promises';
import { expect, test } from './fixtures/test-budget';
import { installMockApi, mockSession } from './fixtures/mock-api';

for (const [locale, theme, width, height] of [
  ['fr', 'light', 320, 640], ['en', 'dark', 390, 844],
  ['en', 'light', 1440, 900], ['fr', 'dark', 1440, 900],
] as const) test.describe(`saved transcript image ${locale}/${width}`, () => {
  const phone = width < 960, fr = locale === 'fr';
  test.use({ viewport: { width, height }, hasTouch: phone, isMobile: phone });
  test('shows a decoded local fixture image beside a short exact reply', async ({ page }, testInfo) => {
    const source = `data:image/png;base64,${(await readFile('packages/web/public/icons/icon-192.png')).toString('base64')}`;
    await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, theme }));
    }, { locale, theme });
    const text = fr ? 'Voici l’image de vérification.' : 'Here is the review image.';
    const filename = fr ? 'Image de vérification' : 'Review image';
    const session = mockSession('transcript-image', 'Image review', [
      { role: 'user', content: fr ? 'Montre-moi l’image.' : 'Show the image.' }, { role: 'assistant', content: text },
    ]);
    session.messages[1]!.blocks!.push({ type: 'image', url: source, name: filename, mediaType: 'image/png' });
    const api = await installMockApi(page, { sessions: [session] });
    await page.goto('/chat/transcript-image?cwd=%2Fworkspace');
    const reply = page.getByRole('log').locator('article.assistant');
    const image = reply.getByRole('img', { name: filename, exact: true });
    await expect(reply.getByText(text, { exact: true })).toBeVisible();
    await expect(image).toBeInViewport({ ratio: 1 });
    await image.evaluate(node => (node as HTMLImageElement).decode());
    expect(await image.evaluate(node => (node as HTMLImageElement).naturalWidth)).toBe(192);
    await expect(image.locator('..')).toHaveAttribute('href', source);
    await expect(image.locator('..')).toHaveAttribute('target', '_blank');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(api.requests.some(request => request.method !== 'GET' && request.path === '/api/agent/runs')).toBe(false);
    await page.screenshot({ path: testInfo.outputPath('saved-image.png'), animations: 'disabled', caret: 'hide' });
  });
});
