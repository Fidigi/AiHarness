import { readFile } from 'node:fs/promises';
import { expect, test, type Page, type APIRequestContext } from '@playwright/test';
async function subscribedSession(page: Page, request: APIRequestContext, locale = 'en', theme = 'light') {
  const fr = locale === 'fr';
  await page.addInitScript(({ locale, theme }) => {
    localStorage.setItem('ai-harness-locale', locale);
    localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, theme, sidebarVisible: true, filesOpen: false, sound: false }));
  }, { locale, theme });
  const { cwd } = JSON.parse(await readFile('.session-title-production.json', 'utf8')) as { cwd: string };
  const warmTitle = 'Bootstrap ' + test.info().testId;
  const initialTitle = 'Original ' + test.info().testId;
  const create = async (title: string) => {
    const reply = await request.post('http://127.0.0.1:3099/api/sessions', { data: { cwd, title } });
    expect(reply.status()).toBe(201); return await reply.json() as { id: string };
  };
  const warm = await create(warmTitle), session = await create(initialTitle);
  // Cold bootstrap may legitimately retire a pre-workspace stream. A rendered
  // real Sidebar row proves canonical workspace/session hydration has committed.
  const href = (id: string) => '/chat/' + id + '?cwd=' + encodeURIComponent(cwd);
  const rowLink = (id: string) => page.locator(`.sidebar a.session-main[href="${href(id)}"]`);
  await page.goto(href(warm.id));
  const row = rowLink(session.id);
  const narrow = page.viewportSize()!.width <= 959;
  const navigation = page.getByRole('button', { name: fr ? 'Afficher ou masquer la navigation' : 'Toggle navigation', exact: true });
  if (narrow) {
    await expect(navigation).toBeVisible();
    if (await navigation.getAttribute('aria-expanded') === 'false') await navigation.click();
  }
  await expect(row).toBeVisible();
  await expect(row).toContainText(initialTitle);
  let connections = 0;
  page.on('request', request => { if (request.url().includes('/sessions/' + session.id + '/events')) connections++; });
  const connected = page.waitForResponse(response => response.status() === 200 && response.url().includes('/sessions/' + session.id + '/events'));
  await row.click(); await connected;
  await expect(page).toHaveURL(new RegExp('/chat/' + session.id));
  if (narrow && await navigation.getAttribute('aria-expanded') === 'true') await navigation.click();
  const composer = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
  await expect(composer).toBeVisible();
  expect(connections).toBe(1);
  return { session, warm, warmTitle, rowLink, composer, connections: () => connections };
}
for (const [locale, theme, width, height] of [['en', 'dark', 1440, 900], ['fr', 'light', 390, 844]] as const) test(
  `real metadata producer retitles without retiring the live SSE subscription (${locale})`, async ({ page, request }, info) => {
  await page.setViewportSize({ width, height });
  const { session, composer, connections } = await subscribedSession(page, request, locale, theme);
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  const address = page.url(), draft = 'Keep draft — été';
  const dispatched: string[] = [];
  page.on('request', request => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/agent/runs') dispatched.push(request.url());
  });
  await composer.fill(draft);
  await composer.press('ArrowLeft');
  const selectionStart = await composer.evaluate(element => (element as HTMLTextAreaElement).selectionStart);
  const reply = await request.post('http://127.0.0.1:3099/api/agent/sessions/' + session.id + '/commands/metadata_retitle', { data: {} });
  expect(reply.status()).toBe(200);
  // No fabricated frames, stream holds, sleeps or fixture gate: this is the
  // original real command/context, metadata writer and compaction producer.
  await expect(page.locator('.chat-toolbar').getByText('Real canonical metadata title', { exact: true })).toBeVisible();
  await expect(page.getByText('REAL METADATA PRODUCER NOTICE', { exact: true })).toBeVisible();
  await expect(composer).toBeFocused();
  await expect(composer).toHaveValue(draft);
  expect(await composer.evaluate(element => (element as HTMLTextAreaElement).selectionStart)).toBe(selectionStart);
  expect(page.url()).toBe(address);
  expect(connections()).toBe(1);
  expect(dispatched).toEqual([]);
  await page.screenshot({ path: info.outputPath('metadata-draft.png'), animations: 'disabled', caret: 'hide' });
  await info.attach('metadata-subscription.json', { body: JSON.stringify({ session, connections: connections(), address }), contentType: 'application/json' });
});
test('real session navigation still retires the old subscription', async ({ page, request }) => {
  const { session, warm, warmTitle, rowLink, connections } = await subscribedSession(page, request);
  const retired = page.waitForEvent('requestfailed', { predicate: request => request.url().includes('/sessions/' + session.id + '/events') });
  const warmRow = rowLink(warm.id);
  await expect(warmRow).toContainText(warmTitle);
  await warmRow.click();
  await retired;
  await expect(page).toHaveURL(new RegExp('/chat/' + warm.id));
  await expect(page.getByRole('textbox', { name: 'Message composer', exact: true })).toBeVisible();
  expect(connections()).toBe(1);
});
