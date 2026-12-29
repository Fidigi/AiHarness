import { expect, test } from './fixtures/test-budget';
import { installMockApi, mockSession } from './fixtures/mock-api';

const billed = (id: string, title: string) => {
  const session = mockSession(id, title, [{ role: 'assistant', content: 'Synthetic review' }]);
  session.usage = { inputTokens: 1_234, outputTokens: 56, cacheReadTokens: 800, cacheWriteTokens: 11, totalTokens: 2_090, costUsd: 0.012345 };
  session.providerConfig = { type: 'mock', contextWindowTokens: 8_000 };
  session.metadata = { estimatedContextTokens: 7_600 };
  return session;
};

test('shares exact inline usage and Information without showing a retired session or inventing values', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const source = billed('paid-toolbar', 'Paid review'), delayed = billed('retired-toolbar', 'Delayed review');
  const free = mockSession('free-toolbar', 'Free review', [{ role: 'assistant', content: 'Only output is known.' }]);
  free.usage = { inputTokens: 0, outputTokens: 42, costUsd: 0, totalTokens: 42 };
  const api = await installMockApi(page, { sessions: [source, delayed, free] });
  const wait = Promise.withResolvers<void>(), finish = Promise.withResolvers<void>();
  await page.route('**/api/sessions/retired-toolbar/info', async route => { wait.resolve(); await finish.promise; await route.fallback().catch(() => undefined); });
  await page.goto('/chat/paid-toolbar?cwd=%2Fworkspace');
  const toolbar = page.locator('.chat-toolbar');
  const infoButton = toolbar.getByRole('button', { name: 'Information', exact: true });
  await expect(infoButton.locator('[data-metric=context]')).toHaveAttribute('data-pressure', 'high');
  const shell = (await toolbar.boundingBox())!;
  const column = (await page.locator('main.main-content').boundingBox())!;
  const transcript = (await page.getByRole('log').boundingBox())!;
  expect(shell.x).toBeCloseTo(column.x, 0);
  expect(shell.width).toBeCloseTo(column.width, 0);
  expect(transcript.width).toBeLessThan(shell.width);
  expect(transcript.x + transcript.width / 2).toBeCloseTo(shell.x + shell.width / 2, 0);
  await expect(infoButton).toHaveAccessibleDescription(/Input tokens: 1,234.*Cache write tokens: 11.*\$0\.012345.*≈7,600 \/ 8,000 \(95\.0%\)/);
  await page.setViewportSize({ width: 844, height: 630 });
  await expect(toolbar.getByRole('button', { name: 'Workspace explorer', exact: true })).toBeInViewport({ ratio: 1 });
  expect(await toolbar.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.setViewportSize({ width: 1440, height: 900 });
  await infoButton.press('Enter');
  const info = page.getByRole('complementary', { name: 'Information', exact: true });
  await expect(info).toContainText('≈7600 / 8000 (95.0%)');
  await expect(info).toContainText('$0.012345');
  expect(api.requests.filter(r => r.path === '/api/sessions/paid-toolbar/info')).toHaveLength(1);
  await info.getByRole('button', { name: 'Close', exact: true }).press('Enter');
  await expect(infoButton).toBeFocused();
  try {
    await page.locator('.sidebar-nav').getByRole('link', { name: /Delayed review/ }).click();
    await wait.promise;
    await expect(infoButton.locator('.session-toolbar-metrics')).toHaveCount(0);
    await page.locator('.sidebar-nav').getByRole('link', { name: /Free review/ }).click();
    await expect(infoButton).toHaveAccessibleDescription('Output tokens: 42');
  } finally { finish.resolve(); }
  await infoButton.press('Enter');
  await expect(info).toContainText('free-toolbar.jsonl');
  await expect(infoButton).toHaveAccessibleDescription('Output tokens: 42');
  await expect(infoButton.locator('[data-metric=input], [data-metric=context], [data-metric=cost]')).toHaveCount(0);
});

test('shows only reported reply counters and exact cost, and distinguishes an empty saved chat', async ({ page }) => {
  const session = mockSession('reply-accounting', 'Reply accounting', [
    { role: 'assistant', content: 'Only output is recorded.' },
    { role: 'assistant', content: 'A tiny charge is recorded.' },
    { role: 'assistant', content: 'Only cache and a zero cost are recorded.' },
    { role: 'assistant', content: 'No statistics are recorded.' },
  ]);
  session.messages[0]!.usage = { outputTokens: 42 };
  session.messages[1]!.usage = { totalTokens: 100, cacheWriteTokens: 11, costUsd: 0.00000032 };
  session.messages[2]!.usage = { cacheReadTokens: 128, costUsd: 0 };
  const empty = mockSession('empty-accounting', 'Empty saved review', []);
  await installMockApi(page, { sessions: [session, empty] });
  await page.goto('/chat/reply-accounting?cwd=%2Fworkspace');
  const usage = page.getByRole('log').locator('.message-usage');
  await expect(usage).toHaveText(['42 output', '100 tokens · $0.00000032', '128 cache read · $0']);
  await expect(usage.nth(1)).toHaveAttribute('title', '11 cache write');
  await page.locator('.sidebar-nav').getByRole('link', { name: /Empty saved review/ }).click();
  await expect(page.getByText('No messages yet.', { exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Message composer', exact: true })).toBeEnabled();
  await expect(page.getByRole('log').locator('.message-usage')).toHaveCount(0);
});

test('generates the selected conversation title directly from the desktop toolbar', async ({ page }) => {
  const session = mockSession('toolbar-title', 'Untitled review', [{ role: 'user', content: 'Name this review.' }]);
  const api = await installMockApi(page, { sessions: [session] });
  await page.goto('/chat/toolbar-title?cwd=%2Fworkspace');
  const draft = page.getByRole('textbox', { name: 'Message composer', exact: true });
  await draft.fill('Keep this draft');
  const toolbar = page.locator('.chat-toolbar');
  const name = toolbar.getByRole('button', { name: 'Generate title', exact: true });
  await name.press('Enter');
  await expect(toolbar.getByText('Generated conversation title', { exact: true })).toBeVisible();
  await expect(draft).toHaveValue('Keep this draft');
  expect(api.requests.filter(r => r.method === 'POST' && r.path.endsWith('/auto-name')).map(r => r.path))
    .toEqual(['/api/sessions/toolbar-title/auto-name']);
});

test.describe('compact saved-chat usage and More', () => {
  test.use({ viewport: { width: 320, height: 640 }, hasTouch: true, isMobile: true });
  test('closes inline More first, then stops the held run without closing Context', async ({ page }) => {
    const session = billed('toolbar-escape', 'Phone review');
    const api = await installMockApi(page, { sessions: [session], holdAgentRun: true });
    await page.goto('/chat/toolbar-escape?cwd=%2Fworkspace');
    const draft = page.getByRole('textbox', { name: 'Message composer', exact: true });
    await draft.fill('Hold this review');
    await page.getByRole('button', { name: 'Send', exact: true }).tap();
    await expect(page.getByRole('button', { name: 'Stop model', exact: true })).toBeVisible();
    await draft.fill('Keep this draft');
    const toolbar = page.locator('.chat-toolbar');
    const more = toolbar.getByRole('button', { name: 'More conversation actions', exact: true });
    await more.tap();
    await toolbar.getByRole('button', { name: 'Context', exact: true }).tap();
    const panel = page.getByRole('region', { name: 'Context', exact: true });
    await expect(panel).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(more).toBeFocused();
    await expect(more).toHaveAttribute('aria-expanded', 'false');
    expect(api.requests.filter(r => r.path.endsWith('/stop'))).toHaveLength(0);
    await page.keyboard.press('Escape');
    await expect.poll(() => api.requests.filter(r => r.path.endsWith('/stop')).length).toBe(1);
    await expect(panel).toBeVisible();
    await expect(draft).toHaveValue('Keep this draft');
  });

  test('keeps More locally scrollable and Stop and Files reachable with no draft loss', async ({ page }) => {
    const session = billed('phone-usage', 'Phone review');
    const api = await installMockApi(page, { sessions: [session], holdAgentRun: true });
    await page.goto('/chat/phone-usage?cwd=%2Fworkspace');
    const toolbar = page.locator('.chat-toolbar');
    const direct = toolbar.getByRole('button', { name: 'Information', exact: true });
    await expect(direct).toHaveAccessibleDescription(/95\.0%/);
    await direct.tap();
    await expect(page.getByRole('complementary', { name: 'Information', exact: true })).toContainText('phone-usage.jsonl');
    await page.keyboard.press('Escape'); await expect(direct).toBeFocused();
    const draft = page.getByRole('textbox', { name: 'Message composer', exact: true });
    await draft.fill('Hold for inspection');
    await page.getByRole('button', { name: 'Send', exact: true }).tap();
    await draft.fill('Unsent — à conserver');
    const stop = page.getByRole('button', { name: 'Stop model', exact: true });
    const files = toolbar.getByRole('button', { name: 'Workspace explorer', exact: true });
    const more = toolbar.getByRole('button', { name: 'More conversation actions', exact: true });
    await more.press('Enter');
    const band = toolbar.getByRole('navigation', { name: 'Conversation actions' });
    expect(await band.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true);
    const tools = band.getByRole('button', { name: 'Tools', exact: true });
    expect(await tools.innerText()).toBe('');
    const target = (await tools.boundingBox())!;
    expect(target.width).toBeGreaterThanOrEqual(44);
    expect(target.height).toBeGreaterThanOrEqual(44);
    for (const command of await band.getByRole('button').or(band.getByRole('link')).all()) {
      if (await command.isDisabled()) continue;
      await page.keyboard.press('Tab');
      await expect(command).toBeFocused();
      if (await command.getAttribute('aria-label') === 'Tools') break;
    }
    await expect(tools).toBeFocused();
    await expect(tools).toBeInViewport({ ratio: 1 });
    await more.dispatchEvent('pointerover', { pointerType: 'mouse' });
    await expect(tools).toBeFocused();
    await expect(page.locator('.icon-control-hint')).toHaveText('Tools');
    await expect(files).toBeHidden();
    await expect(toolbar.getByRole('button', { name: 'Stop model', exact: true })).toHaveCount(0);
    await expect(stop).toBeInViewport({ ratio: 1 });
    await stop.click({ trial: true });
    const strip = (await toolbar.boundingBox())!, commands = (await band.boundingBox())!;
    expect(commands.y).toBeGreaterThanOrEqual(strip.y);
    expect(commands.y + commands.height).toBeLessThanOrEqual(strip.y + strip.height);
    await tools.press('Enter');
    const panel = page.getByRole('region', { name: 'Tools', exact: true });
    await expect(panel).toBeVisible(); await expect(panel.getByText('System prompt inspection')).toHaveCount(0);
    await expect(more).toHaveAttribute('aria-expanded', 'true');
    await panel.getByRole('button', { name: 'Close', exact: true }).tap(); await expect(tools).toBeFocused();
    await page.keyboard.press('Escape'); await expect(more).toBeFocused();
    for (const control of [stop, files]) { await expect(control).toBeInViewport({ ratio: 1 }); await control.click({ trial: true }); }
    await expect(draft).toHaveValue('Unsent — à conserver');
    expect(api.requests.filter(r => r.method === 'POST' && r.path === '/api/agent/runs')).toHaveLength(1);
    expect(api.requests.some(r => r.path.endsWith('/stop'))).toBe(false);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
});
