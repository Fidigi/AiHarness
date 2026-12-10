import { test, expect } from './fixtures/test-budget';
import { installMockApi, mockSession } from './fixtures/mock-api';

for (const [locale, width, colorScheme] of [
  ['en', 1440, 'light'], ['fr', 1440, 'dark'], ['en', 320, 'dark'], ['fr', 320, 'light'],
] as const) {
  const profile = `${locale}-${width}-${colorScheme}`;
  test(profile, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 320 ? 844 : 900 });
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await page.addInitScript(value => localStorage.setItem('ai-harness-locale', value), locale);
    await installMockApi(page, { sessions: [mockSession('phone-stop', 'Worktree review')], holdAgentRun: true });
    await page.goto('/chat/phone-stop');
    const fr = locale === 'fr';
    const draft = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
    await draft.fill(fr ? 'Vérifier cette copie de travail' : 'Review this checkout');
    await page.getByRole('button', { name: fr ? 'Envoyer' : 'Send', exact: true }).click();
    await draft.fill(fr ? 'Garder ce brouillon' : 'Keep this draft');
    await expect(page.getByRole('button', { name: fr ? 'Arrêter le modèle' : 'Stop model', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: fr ? /Famille de conversations/ : /Conversation family/ })).toBeVisible();
    await page.screenshot({ path: `/tmp/stop-${profile}.png`, animations: 'disabled' });
  });
}
