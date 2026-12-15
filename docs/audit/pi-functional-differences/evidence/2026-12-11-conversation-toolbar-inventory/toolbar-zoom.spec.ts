import { expect, test } from './desktop';
import { installMockApi, mockSession } from '../../e2e/fixtures/mock-api';

for (const [locale, theme] of [['en', 'dark'], ['fr', 'light']] as const) {
  const fr = locale === 'fr';
  test(`Toolbar ${locale}: native 200% More and Information`, async ({ desktop }) => {
    const { page } = desktop;
    await installMockApi(page, { sessions: [mockSession('toolbar-zoom', 'Toolbar review', [{ role: 'assistant', content: 'Saved review.' }])] });
    await page.addInitScript(({ locale, theme }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, theme }));
    }, { locale, theme });
    await page.goto('/chat/toolbar-zoom?cwd=%2Fworkspace');
    const address = page.url();
    const draft = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
    await draft.fill('Native zoom draft');
    await desktop.activate();
    await desktop.zoom200();
    await desktop.clickContent(draft); // Exit native browser chrome before sending document Tab.
    await expect(draft).toBeFocused();
    const toolbar = page.locator('.chat-toolbar');
    const family = toolbar.getByRole('button', { name: fr ? /^Famille de conversations · / : /^Conversation family · / });
    const moreName = fr ? 'Autres actions de conversation' : 'More conversation actions';
    const more = toolbar.getByRole('button', { name: moreName, exact: true });
    const infoName = fr ? 'Informations' : 'Information';
    const info = toolbar.getByRole('button', { name: infoName, exact: true });
    await family.focus(); // Assisted starting point; subsequent Tab and Return are X11 keystrokes.
    await expect(family).toBeFocused();
    const mark = desktop.mark();
    await desktop.key('Tab');
    await expect(more).toBeFocused();
    await expect(more).toHaveAttribute('aria-expanded', 'false');
    await desktop.spoken(mark, `${moreName} collapsed push button`);
    await desktop.key('Return');
    await expect(more).toHaveAttribute('aria-expanded', 'true');
    for (const name of fr ? ['Chats latéraux', 'Branches', 'Contexte', infoName] : ['Side chats', 'Branches', 'Context', infoName]) {
      const focusMark = desktop.mark();
      await desktop.key('Tab');
      await expect(toolbar.getByRole('button', { name, exact: true })).toBeFocused();
      if (name === infoName) await desktop.spoken(focusMark, `${infoName} collapsed push button`);
    }
    await desktop.capture('toolbar-information-focus-200');
    await desktop.key('Return');
    const panel = page.getByRole('complementary', { name: infoName, exact: true });
    await expect(panel).toBeVisible();
    await expect(info).toBeHidden();
    await expect(more).toBeFocused();
    await desktop.key('Escape');
    await expect(panel).toHaveCount(0);
    await expect(more).toBeFocused();
    await expect(draft).toHaveValue('Native zoom draft');
    await expect(page).toHaveURL(address);
  });
}
