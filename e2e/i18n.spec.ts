import { expect, test } from './fixtures/test-budget';
import { installMockApi } from './fixtures/mock-api';
import { closeSettings, openLanguageSettings, selectGeneralSettings } from './fixtures/settings-navigation';

test.describe('Internationalisation', () => {
  test('détecte le français puis mémorise un choix explicite', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window.navigator, 'languages', {
        configurable: true,
        get: () => ['fr-FR', 'en-US'],
      });
      Object.defineProperty(window.navigator, 'language', {
        configurable: true,
        get: () => 'fr-FR',
      });
    });
    await installMockApi(page);

    await page.goto('/');

    await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
    await expect(page).toHaveTitle('AiHarness - Plateforme unifiée d’agents IA');
    await expect(page.getByRole('heading', { name: 'Bienvenue dans AiHarness' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Nouvelle conversation' })).toBeVisible();

    const localeSelector = await openLanguageSettings(page);
    await expect(localeSelector).toHaveValue('fr');
    await expect(localeSelector.locator('option')).toHaveText(['English', 'Français']);
    await localeSelector.selectOption('en');

    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await closeSettings(page);
    await expect(page.getByRole('heading', { name: 'Welcome to AiHarness' })).toBeVisible();
    await expect.poll(() => page.evaluate(() => localStorage.getItem('ai-harness-locale')))
      .toBe('en');

    await page.reload();
    await expect(page.getByRole('button', { name: 'New chat' })).toBeVisible();
    await expect(await openLanguageSettings(page)).toHaveValue('en');
  });

  test('traduit les réglages et les valeurs interpolées', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('ai-harness-locale', 'fr'));
    await installMockApi(page);

    await page.goto('/settings');

    await expect(page.getByRole('heading', { name: 'Réglages', exact: true })).toBeVisible();
    await selectGeneralSettings(page, 'authentication');
    await expect(page.getByRole('heading', { name: 'Authentification du serveur' })).toBeVisible();
    await selectGeneralSettings(page, 'about');
    await expect(page.getByText('Nombre total de sessions : 0')).toBeVisible();
    await selectGeneralSettings(page, 'behavior');
    await expect(page.getByRole('button', { name: 'Enregistrer' }).first()).toBeVisible();
  });
});
