import { expect, test, type Page } from './fixtures/test-budget';
import { installMockApi, mockSession } from './fixtures/mock-api';
import { closeSettings } from './fixtures/settings-navigation';
import { expectComposerScopeClearance } from './fixtures/composer-sources';

function providerSection(page: Page) {
  return page.getByRole('heading', { name: 'AI Provider' }).locator('..');
}

test.describe('Phone composer', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test('keeps the first role and last actions visible at the bottom of a short phone transcript', async ({ page }) => {
    const session = mockSession('phone-history', 'Worktree review', [
      { role: 'user', content: 'Review the implementation in this checkout. Summarize the changes and suggest an independent follow-up.' },
      { role: 'assistant', content: '## Worktree review\n\nThe implementation is ready for an independent review.\n\n- Keep each checkout isolated.\n- Open a side conversation for a focused question.\n\n```ts\nexport const reviewed = true;\nexport const ready = true;\n```\n\nSee [README.md](README.md) for the review checklist.' },
    ]);
    await installMockApi(page, { sessions: [session] });
    await page.goto('/chat/phone-history');
    const log = page.getByRole('log', { name: 'Conversation messages' });
    await expect(log.locator('.code-container')).toBeVisible();
    await log.evaluate(element => { element.scrollTop = element.scrollHeight; });
    await expect(log.locator('.message.user .message-role')).toBeInViewport({ ratio: 1 });
    await expect(log.locator('.message.assistant .message-meta')).toBeInViewport({ ratio: 1 });
  });

  test('uses quiet secondary controls without shrinking touch targets or moving Stop', async ({ page }) => {
    const api = await installMockApi(page, { sessions: [mockSession('phone-composer', 'Phone composer')], holdAgentRun: true });
    await page.goto('/chat/phone-composer');
    const input = page.getByRole('textbox', { name: 'Message composer', exact: true });
    await expect(input).toBeVisible();
    const form = page.locator('.chat-view > form');
    const center = async () => {
      const box = (await form.boundingBox())!;
      return box.y + box.height / 2;
    };
    await expect.poll(center).toBeGreaterThan(360);
    await expect.poll(center).toBeLessThan(525);
    const secondary = [
      page.getByRole('button', { name: 'Toggle navigation', exact: true }),
      page.getByRole('button', { name: 'Workspace explorer', exact: true }),
      page.getByRole('button', { name: 'Open workspace terminal', exact: true }),
      form.locator('button.attach-button'),
      page.getByRole('combobox', { name: 'Select the model', exact: true }),
    ];
    for (const control of secondary) {
      await expect(control).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
      const { width, height } = (await control.boundingBox())!;
      expect(Math.min(width, height)).toBeGreaterThanOrEqual(44);
      await control.click({ trial: true });
    }
    const more = page.getByRole('button', { name: 'More controls', exact: true });
    await more.press('Enter');
    await expect(page.getByLabel('Thinking level')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(more).toBeFocused();
    await input.fill('Run from this conversation');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    const stop = page.locator('.chat-toolbar').getByRole('button', { name: 'Stop model', exact: true });
    await expect(stop).toBeInViewport({ ratio: 1 });
    await expect.poll(center).toBeGreaterThan(700);
    await input.fill('/review');
    const suggestions = page.getByRole('listbox', { name: 'Commands, prompts, and skills' });
    await expect(suggestions).toBeVisible();
    await stop.click({ trial: true });
    await input.press('Escape');
    await expect(suggestions).toHaveCount(0);
    await expect(input).toHaveValue('/review');
    await expect(stop).toBeVisible();
    const stops = () => api.requests.filter(request => request.method === 'POST' && /\/runs\/[^/]+\/stop$/.test(request.path));
    expect(stops()).toHaveLength(0);
    await stop.click();
    await expect.poll(stops).toHaveLength(1);
  });
});

test.describe('Conversation detached agent', () => {
  test('crée la session au premier envoi, suit le flux SSE et restaure l’état final', async ({ page }) => {
    const api = await installMockApi(page);
    await page.goto('/');
    await page.getByRole('button', { name: 'New chat' }).click();

    const input = page.getByPlaceholder(/Type your message/);
    const placement = () => input.evaluate(element => {
      const form = element.closest('form')!.getBoundingClientRect();
      const chat = element.closest('.chat-view')!;
      const top = chat.querySelector('header')!.getBoundingClientRect().bottom;
      const bottom = chat.getBoundingClientRect().bottom;
      return (form.y + form.height / 2 - top) / (bottom - top);
    });
    await expect(page.getByRole('button', { name: 'Send' })).toBeDisabled();
    await expect.poll(placement).toBeCloseTo(.5, 1);
    await input.fill('Hello from Playwright');
    await expect(input).toBeFocused();
    await expect.poll(placement).toBeCloseTo(.5, 1);
    await page.getByRole('button', { name: 'Send' }).click();

    await expect(page).toHaveURL(/\/chat\/e2e-session-1/);
    await expect(page.locator('.message.user')).toContainText('Hello from Playwright');
    await expect(page.locator('.message.assistant')).toContainText('Mock response');
    await expect(page.locator('.message.assistant')).toHaveCount(1);
    await expect(input).toBeEnabled();
    await expect(input).toHaveValue('');
    await expect.poll(placement).toBeGreaterThan(.8);

    const start = api.requests.find(request => request.method === 'POST' && request.path === '/api/agent/runs');
    expect(start?.body).toMatchObject({
      cwd: '/workspace', provider: 'mock', input: 'Hello from Playwright',
      blocks: [{ type: 'text', text: 'Hello from Playwright' }],
      thinking: 'off', toolPreset: 'default',
    });
    expect(api.requests.some(request => request.path === '/api/agent/sessions/e2e-session-1/events')).toBe(true);
    expect(api.requests.some(request => request.path === '/api/chat/stream')).toBe(false);
  });

  test('persiste le mode Ctrl/Cmd+Entrée, conserve les retours à la ligne et envoie sans intercepter l’IME', async ({ page }) => {
    const api = await installMockApi(page);
    await page.goto('/settings#behavior');

    const sendMode = page.getByRole('combobox', { name: 'Send key' });
    await sendMode.selectOption('mod-enter');
    await page.reload();
    await expect(sendMode).toHaveValue('mod-enter');

    await page.goto('/');
    await page.getByRole('button', { name: 'New chat' }).click();
    const input = page.getByPlaceholder(/Type your message/);
    await input.fill('First line');
    await input.press('Enter');
    await expect(input).toHaveValue('First line\n');
    expect(api.requests.some(request => request.path === '/api/agent/runs')).toBe(false);

    await input.fill('IME confirmation stays in the composer');
    await input.dispatchEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 229, bubbles: true });
    await expect(input).toHaveValue('IME confirmation stays in the composer');
    expect(api.requests.some(request => request.path === '/api/agent/runs')).toBe(false);

    await input.press('Control+Enter');
    await expect(page).toHaveURL(/\/chat\/e2e-session-1/);
    await expect(page.locator('.message.user')).toContainText('IME confirmation stays in the composer');
    expect(api.requests.find(request => request.path === '/api/agent/runs')?.body)
      .toMatchObject({ input: 'IME confirmation stays in the composer' });
  });

  test('utilise le fournisseur et les réglages choisis sans renvoyer tout l’historique', async ({ page }) => {
    const api = await installMockApi(page, {
      sessions: [mockSession('streamed-session', 'Conversation SSE', [
        { role: 'user', content: 'Message précédent' },
        { role: 'assistant', content: 'Contexte précédent' },
      ])],
      providers: [{ type: 'mock', configured: true }, { type: 'openai', configured: true }],
      stream: [
        { type: 'message_start' },
        { type: 'text_delta', content: 'Bon' },
        { type: 'text_delta', content: 'jour' },
        { type: 'message_end', content: 'Bonjour' },
      ],
    });
    await page.goto('/settings#providers');
    await providerSection(page).getByLabel('Select the AI Provider', { exact: true }).selectOption('openai');
    await closeSettings(page);
    const conversation = page.getByRole('link', { name: 'Conversation SSE' });
    await expect(conversation).toHaveAttribute('href', '/chat/streamed-session?cwd=%2Fworkspace');
    await conversation.click();
    const modelSaved = page.waitForResponse(response => response.request().method() === 'PATCH'
      && response.url().endsWith('/api/sessions/streamed-session'));
    await page.locator('input[list="model-suggestions"]').fill('gpt-4o');
    await modelSaved;
    await expect(page.locator('input[list="model-suggestions"]')).toHaveValue('gpt-4o');

    await page.getByPlaceholder(/Type your message/).fill('Nouveau message');
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.locator('.message.assistant').last()).toContainText('Bonjour');

    const start = api.requests.find(request => request.method === 'POST' && request.path === '/api/agent/runs');
    expect(start?.body).toMatchObject({
      sessionId: 'streamed-session', provider: 'openai', input: 'Nouveau message', model: 'gpt-4o',
    });
    expect(start?.body).not.toHaveProperty('messages');
  });

  test('saves reasoning during streaming without stopping or queueing a new prompt', async ({ page }) => {
    const api = await installMockApi(page, { sessions: [mockSession('live-thinking', 'Live thinking')], holdAgentRun: true });
    await page.goto('/chat/live-thinking');
    await page.getByPlaceholder(/Type your message/).fill('Keep streaming');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Stop model', exact: true })).toBeVisible();
    const thinking = page.getByLabel('Thinking level');
    await expect(thinking).toBeEnabled();
    await thinking.selectOption('high');
    await expect.poll(() => api.sessions[0]?.thinking).toBe('high');
    await thinking.selectOption('auto');
    await expect.poll(() => api.sessions[0]?.thinking).toBeUndefined();
    expect(api.requests.filter(request => request.method === 'POST' && request.path === '/api/agent/runs')).toHaveLength(1);
    expect(api.requests.some(request => /\/(stop|queue)$/.test(request.path))).toBe(false);
    await expect(page.getByRole('button', { name: 'Stop model', exact: true })).toBeVisible();
  });

  test('rend l’héritage explicite, persiste les surcharges puis restaure la portée projet', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    const session = mockSession('scoped-session', 'Scoped settings');
    delete session.model;
    delete session.thinking;
    delete session.toolPreset;
    delete session.autoCompaction;
    const api = await installMockApi(page, {
      sessions: [session],
      effectiveConfiguration: {
        values: { model: 'project-model', thinking: 'high', toolPreset: 'read-only', autoCompaction: false },
        provenance: {
          model: { value: 'project-model', scope: 'project', source: 'workspace-e2e' },
          thinking: { value: 'high', scope: 'project', source: 'workspace-e2e' },
          toolPreset: { value: 'read-only', scope: 'project', source: 'workspace-e2e' },
          autoCompaction: { value: false, scope: 'project', source: 'workspace-e2e' },
        },
      },
    });
    await page.goto('/chat/scoped-session');

    const model = page.locator('input[list="model-suggestions"]');
    const thinking = page.getByLabel('Thinking level');
    const tools = page.getByLabel('Tool preset');
    const autoCompaction = page.getByLabel('Auto-compaction');
    const scopes = page.getByLabel('Effective conversation setting scopes');
    const more = page.getByRole('button', { name: 'More controls', exact: true });
    const revealControls = async () => {
      // Wait for the settled desktop explorer, not the temporarily narrower loading shell.
      await expect(page.locator('.sidebar-files-slot .workspace-explorer')).toBeVisible();
      await expect(more).toBeVisible();
      await more.press('Enter');
      await expect(more).toHaveAttribute('aria-expanded', 'true');
    };
    await revealControls();
    const disclosure = scopes.locator(':scope > details');
    const sources = disclosure.locator(':scope > summary');
    await expect(sources).toHaveText('Sources and defaults');
    await expect(model).toHaveValue('');
    await expect(model).toHaveAttribute('placeholder', /project-model/);
    await expect(thinking).toHaveValue('auto');
    await expect(tools).toHaveValue('auto');
    await expect(autoCompaction).toHaveValue('auto');
    const modelSource = scopes.getByText('Model: workspace', { exact: true });
    await expect(modelSource).toBeHidden();
    await sources.focus();
    await expect(sources).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(disclosure).toHaveAttribute('open', '');
    await expect(modelSource).toBeVisible();
    await expectComposerScopeClearance(sources);
    await page.screenshot({ path: testInfo.outputPath('workspace-sources.png'), animations: 'disabled', caret: 'hide' });
    await expect(scopes).toContainText('Model: workspace');
    await expect(scopes).toContainText('Auto-compaction: workspace');

    await model.fill('session-model');
    await expect(more).toHaveAttribute('aria-expanded', 'false');
    await revealControls();
    await thinking.selectOption('max');
    await tools.selectOption('full');
    await autoCompaction.selectOption('true');
    await expect.poll(() => api.sessions[0]?.model).toBe('session-model');
    await expect.poll(() => api.sessions[0]?.thinking).toBe('max');
    await expect.poll(() => api.sessions[0]?.toolPreset).toBe('full');
    await expect.poll(() => api.sessions[0]?.autoCompaction).toBe(true);
    await page.reload();
    await revealControls();
    await expect(model).toHaveValue('session-model');
    await expect(thinking).toHaveValue('max');
    await expect(tools).toHaveValue('full');
    await expect(autoCompaction).toHaveValue('true');
    const explicitSource = scopes.getByText('Model: this conversation', { exact: true });
    await expect(explicitSource).toHaveCount(1);
    await expect(disclosure).not.toHaveAttribute('open');
    await sources.press('Enter');
    await expect(explicitSource).toBeVisible();

    await model.fill('');
    await expect(more).toHaveAttribute('aria-expanded', 'false');
    await revealControls();
    await thinking.selectOption('auto');
    await tools.selectOption('auto');
    await autoCompaction.selectOption('auto');
    await expect.poll(() => api.sessions[0]?.model).toBeUndefined();
    await expect.poll(() => api.sessions[0]?.thinking).toBeUndefined();
    await expect.poll(() => api.sessions[0]?.toolPreset).toBeUndefined();
    await expect.poll(() => api.sessions[0]?.autoCompaction).toBeUndefined();

    await page.getByPlaceholder(/Type your message/).fill('Use inherited settings');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(page.locator('.message.assistant')).toContainText('Mock response');
    const start = api.requests.find(request => request.method === 'POST' && request.path === '/api/agent/runs');
    expect(start?.body).toMatchObject({
      model: 'project-model', thinking: 'high', toolPreset: 'read-only', autoCompaction: false,
      settingOverrides: [],
    });
    const patches = api.requests.filter(request => request.method === 'PATCH' && request.path.endsWith('/scoped-session'));
    expect(patches.map(request => request.body)).toEqual(expect.arrayContaining([
      { model: null }, { thinking: null }, { toolPreset: null }, { autoCompaction: null },
    ]));
  });

  test('verrouille et signale les réglages imposés par l’environnement serveur', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    const session = mockSession('locked-session', 'Locked settings');
    delete session.model;
    delete session.thinking;
    const api = await installMockApi(page, {
      sessions: [session],
      effectiveConfiguration: {
        values: { model: 'server-model', thinking: 'xhigh' },
        provenance: {
          model: { value: 'server-model', scope: 'environment', source: 'AI_HARNESS_MODEL' },
          thinking: { value: 'xhigh', scope: 'environment', source: 'AI_HARNESS_THINKING' },
        },
      },
    });
    await page.goto('/chat/locked-session');
    await expect(page.locator('input[list="model-suggestions"]')).toBeDisabled();
    await expect(page.getByLabel('Thinking level')).toBeDisabled();
    const more = page.getByRole('button', { name: 'More controls', exact: true });
    await expect(page.locator('.sidebar-files-slot .workspace-explorer')).toBeVisible();
    await expect(more).toBeVisible();
    await more.press('Enter');
    await expect(more).toHaveAttribute('aria-expanded', 'true');
    const disclosure = page.getByLabel('Effective conversation setting scopes').locator(':scope > details');
    const sources = disclosure.locator(':scope > summary');
    await expect(sources).toHaveText('Sources and defaults');
    await sources.focus();
    await expect(sources).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(disclosure).toHaveAttribute('open', '');
    await expect(disclosure.getByText('Model: server environment (locked)', { exact: true })).toBeVisible();
    await expectComposerScopeClearance(sources);
    await page.screenshot({ path: testInfo.outputPath('locked-sources.png'), animations: 'disabled', caret: 'hide' });
    expect(api.requests.filter(request => request.method === 'PATCH')).toHaveLength(0);
  });

  test('configure la compaction automatique par commande et restaure l’héritage', async ({ page }) => {
    const session = mockSession('auto-command-session', 'Auto compact command');
    delete session.autoCompaction;
    const api = await installMockApi(page, {
      sessions: [session],
      effectiveConfiguration: {
        values: { autoCompaction: false },
        provenance: { autoCompaction: { value: false, scope: 'project', source: 'workspace-e2e' } },
      },
    });
    await page.goto('/chat/auto-command-session');
    const input = page.getByPlaceholder(/Type your message/);
    await input.fill('/auto-compact');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Automatic compaction is Off.' })).toBeVisible();

    await input.fill('/auto-compact on');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(page.getByLabel('Auto-compaction')).toHaveValue('true');
    await expect.poll(() => api.sessions[0]?.autoCompaction).toBe(true);

    await input.fill('/auto-compact auto');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(page.getByLabel('Auto-compaction')).toHaveValue('auto');
    await expect.poll(() => api.sessions[0]?.autoCompaction).toBeUndefined();
    expect(api.requests.filter(request => request.method === 'PATCH' && request.path.endsWith('/auto-command-session'))
      .map(request => request.body)).toEqual([{ autoCompaction: true }, { autoCompaction: null }]);
  });

  test('resynchronise l’historique et les statistiques après une compaction automatique', async ({ page }) => {
    const session = mockSession('automatic-session', 'Automatic compaction', [
      { role: 'user', content: 'Old context that must disappear' },
      { role: 'assistant', content: 'Old answer one' },
      { role: 'user', content: 'Old question two' },
      { role: 'assistant', content: 'Recent answer to preserve' },
    ]);
    session.autoCompaction = true;
    await installMockApi(page, { sessions: [session], automaticCompaction: true });
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    let connected!: () => void;
    const firstConnection = new Promise<void>(resolve => { connected = resolve; });
    let initial = true;
    await page.route('**/api/agent/sessions/automatic-session/events*', async route => {
      if (!initial) { await route.fallback(); return; }
      initial = false;
      // Capture readiness before the prompt, as a live server would. The finite
      // mock stream reconnects afterward with canonical running state before it
      // completes compaction. Generating initial readiness only after Send can
      // instead make catch-up skip an already-completed historical notification.
      const body = `event: connection.ready\ndata: ${JSON.stringify({
        snapshot: { sessionId: session.id, lastSequence: 0 }, reset: false,
      })}\n\n`;
      connected();
      await held;
      await route.fulfill({ contentType: 'text/event-stream', body });
    });
    try {
      await page.goto('/chat/automatic-session');
      await expect(page.getByText('Old context that must disappear')).toBeVisible();
      await firstConnection;
      const started = page.waitForResponse(response => response.request().method() === 'POST'
        && response.url().endsWith('/api/agent/runs'));
      await page.getByPlaceholder(/Type your message/).fill('Trigger automatic compaction');
      await page.getByRole('button', { name: 'Send', exact: true }).click();
      await started;
      release();

      await expect(page.getByRole('status').filter({ hasText: '120 → 40 tokens (80 saved)' })).toBeVisible();
      await expect(page.getByText('Old context that must disappear')).toBeHidden();
      await expect(page.locator('.message.user')).toContainText('Trigger automatic compaction');
      await expect(page.locator('.message.assistant')).toContainText('Mock response');
    } finally {
      release();
    }
  });

  test('affiche une erreur d’agent', async ({ page }) => {
    await installMockApi(page, {
      sessions: [mockSession('error-session', 'Conversation en erreur')],
      stream: [{ type: 'error', content: 'Provider unavailable' }],
    });
    await page.goto('/chat/error-session');
    await page.getByPlaceholder(/Type your message/).fill('Déclencher une erreur');
    await page.getByRole('button', { name: 'Send' }).click();
    const notice = page.getByRole('alert').filter({ hasText: 'Provider unavailable' });
    await expect(notice).toBeVisible();
    const failedState = await page.evaluate(async () => {
      const response = await fetch('/api/agent/sessions/error-session/state?messageLimit=80');
      return await response.json() as { run: { phase: string; error?: string } };
    });
    expect(failedState.run).toMatchObject({ phase: 'failed', error: 'Provider unavailable' });
    await page.getByRole('button', { name: 'Settings' }).click();
    await expect(notice).toBeVisible();
    await notice.hover();
    await notice.getByRole('button', { name: 'Close' }).click();
    await expect(notice).toBeHidden();
  });

  test('affiche retry et outil actifs puis adapte le bouton d’arrêt à la phase', async ({ page }) => {
    const api = await installMockApi(page, {
      sessions: [mockSession('phase-session', 'Agent phases')],
      holdAgentRun: true,
    });
    await page.goto('/chat/phase-session');
    await page.getByPlaceholder(/Type your message/).fill('Run a long task');
    await page.getByRole('button', { name: 'Send', exact: true }).click();

    api.setRunPhase('phase-session', 'streaming', {
      retry: {
        attempt: 1, max: 3, delayMs: 500, message: 'temporary provider outage',
        scheduledAt: '2026-10-01T12:00:00.000Z',
      },
    });
    const retry = page.locator('.retry-status');
    await expect(retry).toContainText('Retry 1 of 3');
    await expect(retry).toContainText('temporary provider outage');
    await expect(page.getByRole('button', { name: 'Stop model' })).toBeVisible();

    api.setRunPhase('phase-session', 'tool', {
      activeTool: {
        id: 'tool-1', name: 'write', input: { path: 'src/generated.ts' },
        startedAt: '2026-10-01T12:00:01.000Z',
      },
    });
    await expect(retry).toBeHidden();
    await expect(page.getByRole('status').filter({ hasText: 'Running tool: write' })).toBeVisible();
    await page.getByRole('button', { name: 'Stop tool' }).click();
    await expect.poll(() => api.requests.some(request => request.method === 'POST' && request.path.endsWith('/stop'))).toBe(true);
    await expect(page.getByRole('button', { name: 'Stop tool' })).toBeHidden();
  });

  test('annule une compaction en cours avec un libellé de phase explicite', async ({ page }) => {
    const api = await installMockApi(page, {
      sessions: [mockSession('compact-session', 'Compaction phase')], holdCompaction: true,
    });
    await page.goto('/chat/compact-session');
    await page.getByPlaceholder(/Type your message/).fill('/compact Preserve pending decisions');
    await page.getByRole('button', { name: 'Send', exact: true }).click();

    const cancel = page.getByRole('button', { name: 'Cancel compaction' });
    await expect(cancel).toBeVisible();
    await expect(cancel).toBeEnabled();
    expect(api.requests.find(request => request.path.endsWith('/compact'))?.body)
      .toMatchObject({ instruction: 'Preserve pending decisions', parkPrompts: true });
    await cancel.click();
    await expect(page.getByRole('status').filter({ hasText: /compaction cancelled/i })).toBeVisible();
    expect(api.requests.filter(request => request.method === 'POST' && request.path.endsWith('/stop')))
      .toEqual([expect.objectContaining({ path: '/api/agent/sessions/compact-session/compact/mock-compact/stop', body: { cwd: '/workspace' } })]);
    await expect(cancel).toBeHidden();
  });

  test('resynchronise aussi l’historique après une compaction manuelle réussie', async ({ page }) => {
    const session = mockSession('manual-compact-session', 'Manual compaction', [
      { role: 'user', content: 'Ancient context removed by manual compaction' },
      { role: 'assistant', content: 'Ancient response' },
      { role: 'user', content: 'Recent question' },
      { role: 'assistant', content: 'Recent response' },
    ]);
    await installMockApi(page, { sessions: [session] });
    await page.goto('/chat/manual-compact-session');
    await page.getByPlaceholder(/Type your message/).fill('/compact Keep the latest decision');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: '120 → 40 tokens (80 saved)' })).toBeVisible();
    await expect(page.getByText('Ancient context removed by manual compaction')).toBeHidden();
    await expect(page.getByText('Recent response')).toBeVisible();
    const checkpoint = await page.evaluate(async () => {
      const response = await fetch('/api/agent/sessions/manual-compact-session/state?messageLimit=80');
      const state = await response.json();
      return { status: response.status, sequence: state.lastSequence, messages: state.session?.messagePage?.total };
    });
    expect(checkpoint).toEqual({ status: 200, sequence: 1, messages: 2 });
  });

  test('conserve le brouillon en cas d’échec au démarrage', async ({ page }) => {
    const api = await installMockApi(page, { createSessionError: true });
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    await page.route('**/api/agent/runs', async route => {
      if (route.request().method() === 'POST') await gate;
      await route.fallback();
    });
    await page.goto('/');
    await page.getByRole('button', { name: 'New chat' }).click();
    const draft = page.getByPlaceholder(/Type your message/);
    const send = page.getByRole('button', { name: 'Send', exact: true });
    const text = '  Brouillon préservé\nDeuxième ligne  ';
    try {
      await draft.fill(text);
      await send.click();
      await expect(page.getByRole('status').filter({ hasText: 'Starting agent…' })).toBeVisible();
      await expect(send).toBeDisabled();
      await expect(draft).toBeDisabled();
      release();
      await expect(draft).toBeEnabled();
      await expect(draft).toHaveValue(text);
      expect(api.requests.filter(request => request.method === 'POST' && request.path === '/api/agent/runs')).toHaveLength(1);
    } finally { release(); }
  });

  test('affiche le prompt et les outils exacts puis les actualise avec le preset', async ({ page }) => {
    const api = await installMockApi(page, {
      sessions: [mockSession('capabilities-session', 'Capabilities')],
      capabilities: {
        systemPrompt: 'Respect the workspace instructions.',
        tools: [
          { name: 'read', description: 'Read a file', parameters: { type: 'object', required: ['path'] }, extensionId: 'builtin:workspace-tools' },
          { name: 'write', description: 'Write a file', parameters: { type: 'object', required: ['path', 'content'] }, extensionId: 'builtin:workspace-tools' },
        ],
      },
    });
    await page.goto('/chat/capabilities-session');
    await page.getByRole('button', { name: 'Context', exact: true }).click();
    const panel = page.locator('.capabilities-panel');
    await expect(panel).toContainText('Respect the workspace instructions.');
    await expect(panel).toContainText('2 active tools');
    await panel.getByText('read', { exact: true }).click();
    await expect(panel.getByText('Read a file')).toBeVisible();
    await expect(panel.locator('pre').last()).toContainText('required');

    await page.getByLabel('Tool preset').selectOption('chat-only');
    await expect(panel).toContainText('0 active tools');
    await page.getByLabel('Tool preset').selectOption('full');
    await expect(panel).toContainText('2 active tools');
    await expect.poll(() => api.requests.filter(request => request.path.endsWith('/capabilities')).length).toBeGreaterThanOrEqual(3);
  });

  test('exécute ! et !! hors du modèle avec sortie, code et politique de contexte', async ({ page }) => {
    const api = await installMockApi(page, {
      sessions: [mockSession('command-session', 'Commands')],
      commandOutput: 'command output',
    });
    await page.goto('/chat/command-session');
    const input = page.getByPlaceholder(/Type your message/);
    await input.fill('!!printf secret');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    const command = page.locator('.command-run');
    await expect(command).toContainText('$ printf secret');
    await expect(command).toContainText('command output');
    await expect(command).toContainText('exit 0');
    await expect(command).toContainText('excluded from model context');

    await input.fill('!printf public');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(command).toContainText('$ printf public');
    await expect(command).toContainText('included in model context');
    const commandRequests = api.requests.filter(request => request.path === '/api/agent/commands');
    expect(commandRequests.map(request => request.body)).toEqual([
      expect.objectContaining({ command: 'printf secret', excludedFromContext: true }),
      expect.objectContaining({ command: 'printf public', excludedFromContext: false }),
    ]);
    expect(api.requests.filter(request => request.path === '/api/agent/runs')).toHaveLength(0);
  });

  test('annule une commande shell encore active', async ({ page }) => {
    const api = await installMockApi(page, {
      sessions: [mockSession('cancel-command-session', 'Cancel command')],
      holdCommands: true,
    });
    await page.goto('/chat/cancel-command-session');
    await page.getByPlaceholder(/Type your message/).fill('!sleep 30');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    const command = page.locator('.command-run');
    await expect(command).toContainText('running');
    await command.getByRole('button', { name: 'Stop command' }).click();
    await expect(command).toContainText('cancelled');
    await expect.poll(() => api.requests.some(request => request.method === 'DELETE' && request.path.startsWith('/api/agent/commands/'))).toBe(true);
  });

  test('pilote un run actif avec les deux files, rappel et vidage', async ({ page }) => {
    const api = await installMockApi(page, {
      sessions: [mockSession('queue-session', 'Queues')],
      holdAgentRun: true,
    });
    await page.goto('/chat/queue-session');
    const input = page.getByPlaceholder(/Type your message/);
    await input.fill('Start a long task');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Queue', exact: true })).toBeVisible();

    await input.fill('Steer instruction');
    await page.getByRole('button', { name: 'Queue', exact: true }).click();
    await expect.poll(() => api.requests.filter(request => request.method === 'POST' && request.path.endsWith('/queue')).length).toBe(1);
    const queues = page.getByRole('region', { name: 'Pending agent messages' });
    await expect(queues).toContainText('Steering: 1');

    await page.getByLabel('Queue mode').selectOption('follow-up');
    await input.fill('Follow-up instruction');
    await page.getByRole('button', { name: 'Queue', exact: true }).click();
    await expect(queues).toContainText('Follow-ups: 1');
    await page.reload();
    await expect(queues).toContainText('Steering: 1');
    await expect(queues).toContainText('Follow-ups: 1');
    await queues.getByRole('button', { name: 'Steer instruction' }).click();
    await expect(input).toHaveValue('Steer instruction');
    await queues.getByRole('button', { name: 'Clear queues' }).click();
    await expect(queues).toBeHidden();
    expect(api.requests.filter(request => request.method === 'POST' && request.path.endsWith('/queue')).map(request => request.body))
      .toEqual([
        expect.objectContaining({ kind: 'steer', content: 'Steer instruction' }),
        expect.objectContaining({ kind: 'follow-up', content: 'Follow-up instruction' }),
      ]);
  });

  test('keeps the newest draft and targeted Stop while a queue write settles', async ({ page }) => {
    await installMockApi(page, { sessions: [mockSession('slow-queue', 'Queue acknowledgement')], holdAgentRun: true });
    let refuse!: () => void, accept!: () => void;
    const refused = new Promise<void>(resolve => { refuse = resolve; });
    const accepted = new Promise<void>(resolve => { accept = resolve; });
    const writes: unknown[] = [];
    await page.route('**/api/agent/runs/*/queue', async route => {
      if (route.request().method() !== 'POST') return route.fallback();
      writes.push(route.request().postDataJSON());
      if (writes.length === 1) {
        await refused;
        await route.fulfill({ status: 409, json: { error: 'Synthetic queue refusal' } });
      } else {
        await accepted;
        await route.fallback();
      }
    });
    const draft = page.getByRole('textbox', { name: 'Message composer', exact: true });
    const queue = page.getByRole('button', { name: 'Queue', exact: true });
    const pending = page.getByRole('region', { name: 'Pending agent messages' });
    const stop = page.getByRole('button', { name: 'Stop model', exact: true });
    try {
      await page.goto('/chat/slow-queue');
      await draft.fill('Run a held review');
      await page.getByRole('button', { name: 'Send', exact: true }).click();
      await expect(stop).toBeVisible();
      await draft.fill('  First queued request  ');
      await queue.click();
      await expect(page.getByRole('status').filter({ hasText: 'Adding to queue…' })).toBeVisible();
      await expect(queue).toBeDisabled();
      await expect(draft).toHaveValue('  First queued request  ');
      await draft.fill('Newer draft — keep on refusal  ');
      await draft.press('Enter');
      await stop.click({ trial: true });
      refuse();
      await expect(page.getByText('Synthetic queue refusal', { exact: true })).toBeVisible();
      await expect(draft).toHaveValue('Newer draft — keep on refusal  ');
      await expect(pending).toBeHidden();
      await page.getByLabel('Queue mode').selectOption('follow-up');
      await draft.fill('  Accepted follow-up  ');
      await queue.click();
      await expect(queue).toBeDisabled();
      await draft.fill('Newer draft — keep on success  ');
      await page.locator('input[type="file"][accept="image/*"]').setInputFiles({
        name: 'next-draft.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"/>'),
      });
      await expect(page.getByRole('img', { name: 'next-draft.svg', exact: true })).toBeVisible();
      accept();
      await expect(pending.getByRole('button', { name: 'Accepted follow-up', exact: true })).toBeVisible();
      await expect(draft).toHaveValue('Newer draft — keep on success  ');
      await expect(page.getByRole('img', { name: 'next-draft.svg', exact: true })).toBeVisible();
      await expect(stop).toBeVisible();
      expect(writes).toEqual([
        expect.objectContaining({ kind: 'steer', content: 'First queued request' }),
        expect.objectContaining({ kind: 'follow-up', content: 'Accepted follow-up', blocks: [{ type: 'text', text: 'Accepted follow-up' }] }),
      ]);
    } finally { refuse(); accept(); }
  });

  test('joint une image, l’aperçoit, puis l’envoie comme bloc multimodal', async ({ page }) => {
    const api = await installMockApi(page, { sessions: [mockSession('image-session', 'Images')] });
    await page.goto('/chat/image-session');
    await page.locator('input[type=file][accept="image/*"]').setInputFiles({
      name: 'pixel.svg',
      mimeType: 'image/svg+xml',
      buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>'),
    });
    await expect(page.getByRole('img', { name: 'pixel.svg' })).toBeVisible();
    await expect(page.getByText('The selected mock model may not support images.')).toBeVisible();
    await page.getByPlaceholder(/Type your message/).fill('Analyse cette image');
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.locator('.message.assistant')).toContainText('Mock response');

    const start = api.requests.find(request => request.method === 'POST' && request.path === '/api/agent/runs');
    expect(start?.body).toMatchObject({
      input: 'Analyse cette image',
      blocks: [
        { type: 'text', text: 'Analyse cette image' },
        { type: 'image', name: 'pixel.svg', mediaType: 'image/svg+xml', url: expect.stringMatching(/^data:image\/svg\+xml;base64,/) },
      ],
    });
  });

  test('accepte collage et glisser-déposer d’images, permet leur retrait et borne leur nombre', async ({ page }) => {
    await installMockApi(page, { sessions: [mockSession('image-input-session', 'Image inputs')] });
    await page.goto('/chat/image-input-session');
    const input = page.getByPlaceholder(/Type your message/);
    const form = page.locator('form.input-container');

    await input.evaluate(element => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([new Uint8Array([137, 80, 78, 71])], 'pasted.png', { type: 'image/png' }));
      element.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: transfer }));
    });
    await expect(page.getByRole('img', { name: 'pasted.png' })).toBeVisible();
    await page.getByRole('button', { name: 'Remove pasted.png' }).click();
    await expect(page.getByRole('img', { name: 'pasted.png' })).toHaveCount(0);

    await form.evaluate(element => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([new Uint8Array([137, 80, 78, 71])], 'dropped.png', { type: 'image/png' }));
      element.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }));
    });
    await expect(page.getByRole('img', { name: 'dropped.png' })).toBeVisible();

    await page.locator('input[type=file][accept="image/*"]').setInputFiles(Array.from({ length: 8 }, (_, index) => ({
      name: `extra-${index}.png`, mimeType: 'image/png', buffer: Buffer.from([137, 80, 78, 71]),
    })));
    await expect(page.getByText('You can attach up to 8 images.')).toBeVisible();
    await expect(page.locator('.attachment-previews figure')).toHaveCount(1);
  });

  test('préremplit la session courante ou un nouveau chat depuis le texte sélectionné', async ({ page }) => {
    await installMockApi(page, {
      sessions: [mockSession('selection-session', 'Selection actions', [
        { role: 'assistant', content: 'Important selected answer' },
      ])],
    });
    await page.goto('/settings#behavior');
    const preference = page.getByRole('checkbox', { name: 'Show actions for selected text', exact: true });
    await preference.uncheck();
    await page.goto('/chat/selection-session');
    const selectAnswer = async () => page.locator('.message.assistant .message-content').evaluate(element => {
      const range = document.createRange();
      range.selectNodeContents(element);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      element.closest('.messages-container')?.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });

    const actions = page.getByRole('toolbar', { name: 'Selected text actions' });
    await selectAnswer();
    await expect(actions).toHaveCount(0);
    await page.goto('/settings#behavior');
    await expect(preference).not.toBeChecked();
    await preference.check();
    await page.goto('/chat/selection-session');
    await selectAnswer();
    await expect(actions).toBeVisible();
    await actions.getByRole('button', { name: 'Ask here' }).click();
    const input = page.getByPlaceholder(/Type your message/);
    await expect(input).toHaveValue('> Important selected answer\n\n');
    await input.fill('');

    await selectAnswer();
    await actions.getByRole('button', { name: 'New chat' }).click();
    await expect(page).toHaveURL(/\/chat\/draft/);
    await expect(input).toHaveValue('> Important selected answer\n\n');
  });

  test('propose les fichiers et dossiers avec @, navigation clavier et chemins cités', async ({ page }) => {
    const api = await installMockApi(page, {
      sessions: [mockSession('mention-session', 'Mentions')],
      indexedFiles: ['src/index.ts', 'docs/user guide.md'],
      indexedDirectories: ['src/', 'docs/'],
      fileIndexTruncated: true,
    });
    await page.goto('/chat/mention-session');
    const input = page.getByPlaceholder(/Type your message/);

    await input.fill('Consulte @guide');
    const palette = page.getByRole('listbox', { name: 'Workspace files and directories' });
    await expect(palette).toContainText('docs/user guide.md');
    await expect.poll(() => api.requests.filter(request => request.path === '/api/files/index').length).toBeGreaterThanOrEqual(2);
    await input.press('Enter');
    await expect(input).toHaveValue('Consulte @"docs/user guide.md" ');

    await input.fill('@src');
    await palette.getByRole('option').first().click();
    await expect(input).toHaveValue('@src/ ');
  });

  for (const [locale, theme, width] of [['en', 'dark', 1440], ['fr', 'light', 1440], ['en', 'dark', 390], ['fr', 'light', 320]] as const) {
    test(`inline suggestions keep selection separate from editor focus in forced colors ${locale}/${width}`, async ({ page }, testInfo) => {
      const fr = locale === 'fr';
      await page.setViewportSize({ width, height: 844 });
      await page.emulateMedia({ colorScheme: theme, forcedColors: 'active' });
      await page.addInitScript(({ locale, theme }) => {
        localStorage.setItem('ai-harness-locale', locale);
        localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, filesOpen: false, sidebarVisible: false, theme }));
      }, { locale, theme });
      const api = await installMockApi(page, {
        sessions: [mockSession('inline-suggestions', 'Suggestion review')],
        paletteItems: [
          { name: 'review', description: 'Read the review notes', source: 'prompt' },
          { name: 'review-more', description: 'Read more notes', source: 'prompt' },
        ],
        indexedFiles: ['docs/review-a.md', 'docs/review-b.md'],
      });
      const address = '/chat/inline-suggestions?cwd=%2Fworkspace';
      await page.goto(address);
      const input = page.getByRole('textbox', { name: fr ? 'Zone de rédaction' : 'Message composer', exact: true });
      for (const [query, name, selection, accepted] of [
        ['/review', fr ? 'Commandes, prompts et skills' : 'Commands, prompts, and skills', '/review-more', '/review-more '],
        ['@review', fr ? 'Fichiers et dossiers du workspace' : 'Workspace files and directories', 'docs/review-b.md', '@docs/review-b.md '],
      ]) {
        const list = page.getByRole('listbox', { name, exact: true });
        await input.fill(query);
        const first = list.getByRole('option').first();
        const second = list.getByRole('option').filter({ hasText: selection });
        await expect(first).toHaveAttribute('aria-selected', 'true');
        await expect(second).toHaveAttribute('aria-selected', 'false');
        await input.press('ArrowDown');
        await expect(second).toHaveAttribute('aria-selected', 'true');
        await expect(second).toBeInViewport({ ratio: 1 });
        await expect(input).toBeFocused();
        await expect(input).toHaveValue(query);
        await page.screenshot({ path: testInfo.outputPath(query.startsWith('@') ? 'file-suggestion.png' : 'slash-suggestion.png'), animations: 'disabled', caret: 'hide' });
        await expect(second).toHaveCSS('border-inline-start-width', '3px');
        await expect(first).toHaveCSS('border-inline-start-width', '0px');
        await input.press('Enter');
        await expect(input).toHaveValue(accepted);
        await expect(input).toBeFocused();
        await expect(list).toHaveCount(0);
      }
      await input.fill('@review');
      await expect(page.getByRole('listbox')).toBeVisible();
      await input.press('Escape');
      await expect(page.getByRole('listbox')).toHaveCount(0);
      await expect(input).toBeFocused();
      await expect(input).toHaveValue('@review');
      await expect(page).toHaveURL(address);
      expect(api.requests.filter(request => request.method === 'POST' && /^\/api\/agent\/(runs|commands)$/.test(request.path))).toEqual([]);
    });
  }

  test('bounds long inline paths, keeps the selected row visible, and edits only the mention at the caret', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    const path = `${'deep-with-a-long-unbroken-directory/'.repeat(5)}review notes`;
    const api = await installMockApi(page, {
      sessions: [mockSession('bounded-menu', 'Bounded suggestions', [{ role: 'assistant', content: 'Keep this conversation.' }])],
      indexedFiles: Array.from({ length: 10 }, (_, index) => `${path}-${index}.md`),
    });
    await page.goto('/chat/bounded-menu');
    const input = page.getByRole('textbox', { name: 'Message composer', exact: true });
    const before = 'Keep this prefix\nConsult @revOLD followed by this suffix.';
    const caret = before.indexOf('OLD');
    await input.fill(before);
    await input.evaluate((element: HTMLTextAreaElement, offset) => element.setSelectionRange(offset, offset), caret + 1);
    await input.press('ArrowLeft');
    await expect.poll(() => input.evaluate((element: HTMLTextAreaElement) => element.selectionStart)).toBe(caret);
    const list = page.getByRole('listbox', { name: 'Workspace files and directories' });
    await expect(list.getByRole('option')).toHaveCount(10);
    const last = list.getByRole('option').last();
    await input.press('ArrowUp');
    await expect(last).toHaveAttribute('aria-selected', 'true');
    await expect(last).toBeInViewport({ ratio: 1 });
    await expect(input).toHaveAttribute('aria-activedescendant', (await last.getAttribute('id'))!);
    await expect(input).toBeFocused();
    const geometry = await last.evaluate(row => {
      const menu = row.closest('.composer-menu')!.getBoundingClientRect();
      const frame = document.querySelector('.composer-frame')!.getBoundingClientRect();
      const toolbar = document.querySelector('.chat-toolbar')!.getBoundingClientRect();
      return { local: document.documentElement.scrollWidth === innerWidth && row.scrollWidth <= row.clientWidth,
        aligned: Math.abs(menu.left - frame.left) <= 1 && Math.abs(menu.right - frame.right) <= 1,
        clear: menu.top >= toolbar.bottom && Math.abs(frame.top - menu.bottom - 8) <= 1,
        target: row.getBoundingClientRect().height };
    });
    expect(geometry).toMatchObject({ local: true, aligned: true, clear: true });
    expect(geometry.target).toBeGreaterThanOrEqual(44);
    await last.click();
    const prefix = `Keep this prefix\nConsult @"${path}-9.md"`;
    await expect(input).toHaveValue(`${prefix} followed by this suffix.`);
    await expect.poll(() => input.evaluate((element: HTMLTextAreaElement) => [element.selectionStart, element.selectionEnd]))
      .toEqual([prefix.length, prefix.length]);
    await expect(input).toBeFocused();
    await expect(list).toHaveCount(0);
    await input.fill('@review');
    await expect(list).toBeVisible();
    await input.dispatchEvent('compositionstart', { data: 'あ' });
    await expect(list).toHaveCount(0);
    await input.dispatchEvent('keydown', { key: 'Enter', isComposing: true, keyCode: 229 });
    await expect(input).toHaveValue('@review');
    await input.dispatchEvent('compositionend', { data: 'あ' });
    await expect(list).toBeVisible();
    await input.press('Escape');
    await expect(list).toHaveCount(0);
    expect(api.requests.filter(request => request.method === 'POST' && /^\/api\/agent\/(runs|commands)$/.test(request.path))).toEqual([]);
  });

  test('reports pending, empty and failed inline reads without applying stale results or dispatching', async ({ page }) => {
    const api = await installMockApi(page, { sessions: [mockSession('menu-requests', 'Inline requests')],
      paletteItems: [{ name: 'review', source: 'extension', description: 'Review a target', completionId: '00000000-0000-4000-8000-000000000001' }] });
    let releaseSlow!: () => void, releaseArgument!: () => void, releasePalette!: () => void;
    let slow = false, slowSettled = false, calls = 0;
    const paletteGate = new Promise<void>(resolve => { releasePalette = resolve; });
    const fileGate = new Promise<void>(resolve => { releaseSlow = resolve; });
    const argumentGate = new Promise<void>(resolve => { releaseArgument = resolve; });
    await page.route('**/api/agent/palette?*', async route => { await paletteGate; await route.fallback(); });
    await page.route('**/api/files/index?*', async route => {
      const query = new URL(route.request().url()).searchParams.get('q');
      if (query === 'slow') { slow = true; await fileGate; }
      if (query === 'failed') { await route.fulfill({ status: 503, json: { error: 'synthetic file failure' } }); return; }
      const files = query === 'slow' ? ['slow-stale.md'] : query === 'fresh' ? ['fresh.md'] : [];
      const payload = { json: { files, directories: [], truncated: !query, total: files.length } };
      if (query === 'slow') {
        await route.fulfill(payload).catch(() => undefined); // The prior fetch may already be aborted.
        slowSettled = true;
      } else await route.fulfill(payload);
    });
    await page.route('**/command-completion/review', async route => {
      if (++calls === 1) { await argumentGate; await route.fulfill({ status: 204 }); }
      else await route.fulfill({ status: 503, json: { error: 'synthetic private response' } });
    });
    try {
      await page.goto('/chat/menu-requests');
      const input = page.getByRole('textbox', { name: 'Message composer', exact: true });
      const menu = page.locator('.composer-menu');
      await input.fill('/unknown');
      await expect(menu.getByRole('status')).toHaveText('Loading commands…');
      await input.press('Enter');
      releasePalette();
      await expect(menu.getByRole('status')).toHaveText('No matching commands.');
      await input.press('Enter');
      await expect(input).toHaveValue('/unknown');
      await input.fill('@slow');
      await expect(menu.getByRole('status')).toHaveText('Searching the full checkout…');
      await expect.poll(() => slow).toBe(true);
      await input.fill('@fresh');
      await expect(menu.getByRole('option')).toContainText('fresh.md');
      releaseSlow();
      await expect.poll(() => slowSettled).toBe(true);
      await expect(menu.getByRole('option')).toHaveCount(1);
      await expect(menu.getByRole('option')).toContainText('fresh.md');
      await input.fill('@failed');
      await expect(menu.getByRole('status')).toHaveText('File search is unavailable.');
      await input.press('Enter');
      await expect(input).toHaveValue('@failed');
      await input.fill('/review typed argument');
      const complete = page.getByRole('button', { name: 'Complete argument', exact: true });
      await expect(complete).toBeVisible();
      expect(calls).toBe(0);
      await complete.click();
      await expect(menu.getByRole('status')).toHaveText('Completing argument…');
      await expect(complete).toBeDisabled();
      await input.press('Enter');
      releaseArgument();
      await expect(menu.getByRole('status')).toHaveText('No completion available.');
      await complete.click();
      await expect(menu.getByRole('status')).toHaveText('Argument completion failed.');
      await expect(input).toHaveValue('/review typed argument');
      await input.press('Escape');
      await expect(menu).toHaveCount(0);
      await expect(input).toBeFocused();
      expect(api.requests.filter(request => request.method === 'POST' && /^\/api\/agent\/(runs|commands)$/.test(request.path))).toEqual([]);
    } finally { releaseSlow(); releaseArgument(); releasePalette(); }
  });

  test('reports code copy refusal honestly and preserves the exact highlighted source', async ({ page }) => {
    const code = 'const reviewed = true;\n\t// trailing spaces  ';
    await page.addInitScript(() => {
      let text = '', refused = true;
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        readText: async () => text,
        writeText: async (value: string) => {
          if (refused) { refused = false; throw new DOMException('Denied', 'NotAllowedError'); }
          text = value;
        },
      } });
    });
    await installMockApi(page, { sessions: [mockSession('code-copy', 'Code copy', [
      { role: 'assistant', content: `\`\`\`ts\n${code}\n\`\`\`` },
    ])] });
    await page.goto('/chat/code-copy');
    const block = page.locator('.code-container');
    const copy = block.getByRole('button', { name: 'Copy', exact: true });
    const status = block.getByRole('status');
    await copy.press('Enter');
    await expect(status).toHaveText('Could not copy the code.');
    await expect(copy).toBeFocused();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('');
    await copy.press('Enter');
    await expect(status).toHaveText('Code copied.');
    await expect(copy).toBeFocused();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(code);
    expect(await block.locator('pre').textContent()).toBe(code);
    await expect(block.locator('.syntax-keyword')).toHaveText(['const', 'true']);
    await expect(block.locator('.syntax-comment')).toHaveText('// trailing spaces');
  });

  test('regroupe raisonnement et outils avec métriques, ANSI et sortie complète', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 844 });
    const touch = await page.context().newCDPSession(page);
    await touch.send('Emulation.setTouchEmulationEnabled', { enabled: true });
    const complete = `\u001b[32m${'complete output '.repeat(700)}\u001b[0m`;
    await page.addInitScript(() => {
      let first = true;
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        writeText: async (value: string) => {
          if (first) { first = false; throw new Error('Clipboard denied by fixture'); }
          Reflect.set(window, '__processCopy', value);
        },
      } });
    });
    const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
    const session = mockSession('process-session', 'Process details');
    session.messages.push({
      id: 'assistant-process', role: 'assistant', content: 'Deployment checked.', timestamp: '2025-01-01T12:00:01.000Z',
      provider: 'mock', model: 'tool-model', durationMs: 1250,
      usage: { inputTokens: 100, outputTokens: 25, totalTokens: 125, costUsd: 0.00125 },
      blocks: [
        { type: 'reasoning', text: 'I will inspect the deployment.' },
        { type: 'tool_call', id: 'call-1', name: 'inspect', input: { target: 'staging' } },
        {
          type: 'tool_result', toolCallId: 'call-1', name: 'inspect', content: 'bounded output',
          fullContent: complete, truncated: true, isError: false,
        },
        { type: 'tool_result', toolCallId: 'legacy', name: 'legacy-inspect', content: 'retained excerpt', truncated: true, isError: true },
        { type: 'text', text: 'Deployment checked.' },
      ],
    });
    await installMockApi(page, { sessions: [session] });
    await page.goto('/chat/process-session');

    const process = page.getByLabel('Agent process');
    await expect(process).toContainText('4 process blocks');
    await expect(process).toContainText('mock/tool-model');
    await expect(process).toContainText('1.25s');
    await expect(process).toContainText('125 tokens');
    await expect(process).toContainText('$0.001250');
    const summaries = process.locator('details > summary');
    await expect(summaries).toHaveCount(4);
    for (const summary of await summaries.all()) {
      const target = (await summary.boundingBox())!;
      expect(Math.min(target.width, target.height)).toBeGreaterThanOrEqual(44);
      await summary.click({ trial: true });
    }
    const result = process.locator('details').filter({ hasText: 'Tool result: inspect' });
    const summary = result.locator('summary');
    await summary.press('Enter');
    await expect(result).toHaveJSProperty('open', true);
    await expect(summary).toBeFocused();
    await expect(result.getByText('truncated')).toBeVisible();
    const copy = result.getByRole('button', { name: 'Copy', exact: true });
    await copy.focus(); await page.keyboard.press('Enter');
    await expect(result.getByRole('status')).toHaveText('Could not copy the output.');
    expect(await page.evaluate(() => Reflect.get(window, '__processCopy'))).toBeUndefined();
    await page.keyboard.press('Enter'); await expect(result.getByRole('status')).toHaveText('Output copied.');
    expect(await page.evaluate(() => Reflect.get(window, '__processCopy'))).toBe(complete);
    expect(errors).toEqual([]);
    const downloading = page.waitForEvent('download');
    await result.getByRole('button', { name: 'Download', exact: true }).click();
    const stream = await (await downloading).createReadStream();
    const chunks: Buffer[] = []; for await (const chunk of stream) chunks.push(chunk);
    expect(Buffer.concat(chunks).toString('utf8')).toBe(complete);
    const expand = result.getByRole('button', { name: 'Show complete output', exact: true });
    await expect(expand).toHaveAttribute('aria-expanded', 'false'); await expand.click();
    await expect(result).toContainText('complete output');
    const collapse = result.getByRole('button', { name: 'Collapse output', exact: true });
    await expect(collapse).toHaveAttribute('aria-expanded', 'true'); await collapse.click();
    await expect(result).not.toContainText('complete output');
    const incomplete = process.locator('details.error');
    await incomplete.locator('summary').press('Enter');
    await expect(incomplete.getByText('retained excerpt', { exact: true })).toBeVisible();
    await expect(incomplete.getByText('truncated', { exact: true })).toBeVisible();
    await expect(incomplete.getByRole('button', { name: 'Show complete output' })).toHaveCount(0);
    await incomplete.getByRole('button', { name: 'Copy', exact: true }).press('Enter');
    await expect.poll(() => page.evaluate(() => Reflect.get(window, '__processCopy'))).toBe('retained excerpt');
  });

  test('identifie les appels MCP par serveur et outil dans le transcript', async ({ page }) => {
    const session = mockSession('mcp-process-session', 'MCP process');
    session.messages.push({
      id: 'assistant-mcp', role: 'assistant', content: '', timestamp: '2025-01-01T12:00:01.000Z',
      blocks: [
        { type: 'tool_call', id: 'mcp-call', name: 'mcp__docs_server__lookup_item__0123456789', input: { query: 'runtime' } },
        { type: 'tool_result', toolCallId: 'mcp-call', name: 'mcp__docs_server__lookup_item__0123456789', content: '{"found":true}', isError: false },
      ],
    });
    await installMockApi(page, { sessions: [session] });
    await page.goto('/chat/mcp-process-session');

    const process = page.getByLabel('Agent process');
    await expect(process).toContainText('Tool call: MCP docs_server / lookup_item');
    await expect(process).toContainText('Tool result: MCP docs_server / lookup_item');
  });

  test('charge palette et widgets d’extension puis résout une interaction déclarative', async ({ page }) => {
    const session = mockSession('extension-session', 'Extension interaction');
    const api = await installMockApi(page, {
      sessions: [session], holdAgentRun: true,
      extensionWidgets: [{ name: 'Build status', placement: 'status', content: '<b>plain text only</b>', extensionId: 'e2e-extension' }],
      extensionInteraction: {
        id: 'interaction-e2e', kind: 'custom', title: 'Approve deployment', message: 'Choose a safe target.',
        output: '\u001b[31mValidation required\u001b[0m', ansi: true, createdAt: '2025-01-01T12:00:00.000Z',
        fields: [
          { name: 'target', label: 'Target', type: 'select', required: true, options: [{ value: 'staging', label: 'Staging' }] },
          { name: 'remember', label: 'Remember', type: 'checkbox' },
        ],
      },
    });
    await page.goto('/chat/extension-session');

    const panels = page.getByLabel('Extension panels');
    await expect(panels).toContainText('Build status');
    await expect(panels).toContainText('<b>plain text only</b>');
    await expect(panels.locator('b')).toHaveCount(0);

    const input = page.getByPlaceholder(/Type your message/);
    await input.fill('/');
    const palette = page.getByRole('listbox', { name: 'Commands, prompts, and skills' });
    await expect(palette).toContainText('review');
    await expect(palette).toContainText('release-notes');
    await expect(palette).toContainText('approve');

    await input.fill('Run deployment approval');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Approve deployment' });
    await expect(dialog).toContainText('Validation required');
    await dialog.getByLabel('Target').selectOption('staging');
    await dialog.getByLabel('Remember').check();
    await dialog.getByRole('button', { name: 'Submit' }).click();
    await expect(dialog).toHaveCount(0);
    await expect.poll(() => api.requests.filter(request => request.path.endsWith('/interactions/interaction-e2e')).at(-1)?.body)
      .toEqual({ cancelled: false, value: { target: 'staging', remember: true } });
  });

  test('préserve le scroll de lecture et permet de revenir en bas', async ({ page }) => {
    const messages = Array.from({ length: 70 }, (_, index) => ({
      role: index % 2 ? 'assistant' as const : 'user' as const,
      content: `Message ${index + 1} — ${'contenu '.repeat(12)}`,
    }));
    await installMockApi(page, { sessions: [mockSession('long-session', 'Long historique', messages)] });
    let holdCompletion = false;
    let releaseCompletion!: () => void;
    const completion = new Promise<void>(resolve => { releaseCompletion = resolve; });
    await page.route('**/api/agent/sessions/long-session/events*', async route => {
      if (holdCompletion) await completion;
      await route.fallback();
    });
    await page.goto('/chat/long-session');
    const container = page.locator('.messages-container');
    await expect.poll(() => container.evaluate(element => element.scrollHeight > element.clientHeight)).toBe(true);
    await container.evaluate(element => {
      element.scrollTop = 0;
      element.dispatchEvent(new Event('scroll'));
    });
    const backToBottom = page.getByRole('button', { name: /Back to bottom/ });
    await expect(backToBottom).toBeVisible();
    await page.getByPlaceholder(/Type your message/).fill('Nouveau message hors écran');
    holdCompletion = true;
    try {
      await page.getByRole('button', { name: 'Send', exact: true }).click();
      await expect.poll(() => page.locator('.message').count()).toBeGreaterThan(70);
      await expect(backToBottom).toContainText(/\([1-9]\d*\)/);
      await expect.poll(() => container.evaluate(element => element.scrollTop)).toBeLessThan(100);
      await backToBottom.click();
      // Deliver the response after scrolling starts, not before the click by chance.
      await expect.poll(() => container.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
    } finally {
      releaseCompletion();
    }
    await expect(page.locator('.message')).toHaveCount(messages.length + 2);
    await expect.poll(() => container.evaluate(element => element.scrollHeight - element.scrollTop - element.clientHeight)).toBeLessThan(96);
  });

  test('suit les agents enfants, signale leur attention et navigue parent/enfant', async ({ page }) => {
    const parent = mockSession('subagent-parent', 'Coordination');
    const child = mockSession('subagent-child', 'Explore: inspect sources', [
      { role: 'assistant', content: 'Inspection complete.' },
    ]);
    child.parentId = parent.id;
    child.metadata = { subagent: true, subagentRunId: 'child-run-complete', subagentProfileId: 'explore' };
    const api = await installMockApi(page, {
      sessions: [parent, child],
      subagentRuns: [
        {
          id: 'child-run-complete', parentSessionId: parent.id, childSessionId: child.id,
          workspaceId: 'workspace-e2e', profileId: 'explore', profileName: 'Explore', task: 'Inspect sources',
          provider: 'mock', model: 'mock-model', status: 'completed', phase: 'completed', background: true,
          attention: true, turn: 2, maxTurns: 8, startedAt: '2025-01-01T12:00:00.000Z',
          completedAt: '2025-01-01T12:00:03.000Z', output: 'Inspection complete.',
        },
        {
          id: 'child-run-active', parentSessionId: parent.id, childSessionId: 'subagent-running-child',
          workspaceId: 'workspace-e2e', profileId: 'general', profileName: 'General purpose', task: 'Run checks',
          provider: 'mock', model: 'mock-model', status: 'running', phase: 'tool', background: true,
          attention: false, turn: 3, maxTurns: 12, startedAt: '2025-01-01T12:00:04.000Z',
        },
      ],
    });
    await page.goto('/');
    const notice = page.locator('.status-notice').filter({ hasText: 'Explore child agent completed.' });
    await expect(notice).toBeVisible();
    const originalNotice = await notice.elementHandle();
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Settings', exact: true }).getByRole('status')
      .filter({ hasText: 'Explore child agent completed.' })).toBeVisible();
    expect(await originalNotice!.evaluate(node => node.isConnected && !!node.closest('.settings-dialog'))).toBe(true);
    await closeSettings(page);
    // The same notice DOM and component lifetime survive both host changes.
    expect(await originalNotice!.evaluate(node => node.isConnected && !node.closest('.settings-dialog'))).toBe(true);
    await page.goto(`/chat/${parent.id}`);

    const toggle = page.getByRole('button', { name: 'Conversation family · Child agents: 2' });
    await expect(toggle.locator('.subagent-toggle-count')).toHaveText('2');
    await expect(toggle.locator('b')).toHaveText('1');
    await toggle.click();
    const panel = page.getByRole('complementary', { name: 'Conversation family' });
    await expect(panel).toContainText('Inspect sources');
    await expect(panel).toContainText('Turn 3/12 · tool');
    const active = panel.locator('.subagent-run').filter({ hasText: 'General purpose' });
    await active.getByRole('button', { name: 'Stop child agent' }).click();
    await expect(active).toHaveClass(/stopped/);
    await expect.poll(() => api.requests.filter(request => request.path === '/api/subagents/runs/child-run-active/stop').length).toBe(1);

    const complete = panel.locator('.subagent-run').filter({ hasText: 'Explore' });
    await complete.getByRole('button', { name: 'Open details' }).click();
    await expect(page).toHaveURL(/\/chat\/subagent-child/);
    await expect(page.getByRole('button', { name: 'Back to parent agent' })).toBeVisible();
    await page.getByRole('button', { name: 'Back to parent agent' }).click();
    await expect(page).toHaveURL(/\/chat\/subagent-parent/);
  });

  test('rend Markdown, tableau, raisonnement, outils et HTML comme texte sûr', async ({ page }) => {
    const session = mockSession('formatted-session', 'Réponse formatée', [{
      role: 'assistant',
      content: '# Titre\n\nUtilisez `npm test` et $x^2$.\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n```ts\nconst safe = "<script>";\n```\n\n```mermaid\nflowchart TD\nA[Start] --> B[Done]\n```\n<script>alert(1)</script>',
    }]);
    session.messages[0]!.model = 'mock-rich-model';
    session.messages[0]!.usage = {
      inputTokens: 1_000, outputTokens: 500, cacheReadTokens: 250, totalTokens: 1_500, costUsd: 0.0123,
    };
    session.messages[0]!.blocks = [
      { type: 'reasoning', text: 'Résumé du raisonnement' },
      { type: 'text', text: session.messages[0]!.content },
      { type: 'tool_call', id: 'tool-1', name: 'write', input: { path: 'src/generated.ts', content: 'export {};' } },
    ];
    await installMockApi(page, {
      sessions: [session],
      workspaceFiles: [{ path: 'src/generated.ts', content: 'export {};', language: 'typescript' }],
    });
    await page.goto('/chat/formatted-session');

    await expect(page.locator('.message-content h1')).toHaveText('Titre');
    await expect(page.locator('code.inline-code')).toHaveText('npm test');
    await expect(page.locator('table')).toContainText('2');
    await expect(page.locator('pre.language-ts code')).toContainText('const safe = "<script>";');
    await expect(page.locator('pre.code-block .syntax-keyword').filter({ hasText: /^const$/ })).toHaveCount(1);
    await expect(page.locator('.katex')).toBeVisible();
    await expect(page.getByLabel('Mermaid diagram').locator('svg')).toBeVisible();
    await expect(page.getByLabel('Mermaid diagram')).toContainText('Start');
    const mermaid = page.locator('.mermaid-block');
    const zoom = mermaid.getByRole('button', { name: 'Zoom' });
    const diagram = mermaid.locator('.mermaid-svg svg');
    const inlineHeight = (await diagram.boundingBox())!.height;
    const source = mermaid.locator('details > summary');
    await source.press('Enter');
    await zoom.click();
    await expect(page.getByRole('dialog', { name: 'Mermaid diagram' })).toBeVisible();
    expect((await diagram.boundingBox())!.height).toBeGreaterThan(inlineHeight);
    await expect(source).toBeHidden();
    await page.keyboard.press('Escape');
    await expect(zoom).toBeFocused();
    await expect(mermaid.locator('details[open] pre')).toContainText('flowchart TD');
    const download = page.waitForEvent('download');
    await mermaid.getByRole('button', { name: 'Download' }).click();
    expect((await download).suggestedFilename()).toBe('diagram.svg');
    await expect(page.locator('.message-content script')).toHaveCount(0);
    await expect(page.locator('.message-content')).not.toContainText('alert(1)');
    await expect(page.locator('details.reasoning-block')).toContainText('Résumé du raisonnement');
    await expect(page.locator('details.tool-block')).toContainText('write');

    const message = page.locator('.message.assistant');
    await expect(message.locator('time')).toHaveAttribute('datetime', '2025-01-01T12:00:00.000Z');
    await expect(message.locator('.message-meta')).toContainText('mock-rich-model');
    await expect(message.locator('.message-meta')).toContainText(/1[,.\s]500 tokens · \$0\.0123/);
    await expect(message.locator('.message-meta span[title]')).toHaveAttribute('title', /1[,.\s]000 input.*500 output.*250 cache read/);
    const copy = message.locator('.message-meta').getByRole('button', { name: 'Copy', exact: true });
    await copy.press('Enter');
    await expect(message.locator('.message-meta').getByRole('status')).toHaveText('Message copied.');
    await expect(copy).toBeFocused();

    await message.getByRole('button', { name: 'src/generated.ts' }).click();
    await expect(page.getByRole('complementary', { name: 'File reader' })).toContainText('generated.ts');
  });
});
