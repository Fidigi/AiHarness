import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from './fixtures/test-budget';
import type { ModelCatalog, ResourceEnableChange, SkillCatalog } from '@ai-harness/core';
import { installMockApi } from './fixtures/mock-api';
import { closeSettings, selectCatalogueModel, selectInstalledSkill, selectPluginPackage, selectSettingsCategory } from './fixtures/settings-navigation';

async function resources(page: Page, options: { loseSkillResponse?: boolean; delayModelResponse?: (sequence: number) => Promise<void> } = {}) {
  let models: ModelCatalog = { updatedAt: '2025-01-01T12:00:00.000Z', enabledScope: 'global', enabledSource: 'global', providers:
    ['openai', 'azure'].map(provider => ({ provider, configured: true, models: ['visible-on', 'visible-off', 'hidden'].map(id => ({
      key: `${provider}:${id}`, provider, id, name: id, available: true, enabled: id !== 'visible-off', source: 'published',
      capabilities: { reasoning: false, imageInput: false, toolCalls: true },
    })) })) };
  let skills: SkillCatalog = { updatedAt: models.updatedAt, cwd: '/workspace', projectId: 'workspace-e2e', projectTrusted: true,
    enabledScope: 'default', enabledSource: 'skill metadata', errorCount: 0, skills:
      ['visible-on', 'visible-off', 'visible-bad', 'hidden'].map(name => ({ key: `package:${name}`, name, description: `Review ${name}`,
        scope: 'package', source: 'quality-kit', filePath: `packages/quality-kit/skills/${name}/SKILL.md`, trusted: true,
        defaultModelInvocable: name.endsWith('on') || name === 'hidden', modelInvocable: name.endsWith('on') || name === 'hidden' })) };
  const requests: { resource: string; body: { changes: ResourceEnableChange[]; cwd?: string; projectId?: string } }[] = [];
  const transport = await installMockApi(page, { modelCatalog: models, skillCatalog: skills });
  for (const resource of ['models', 'skills']) {
    await page.route(`**/api/${resource}/enabled/batch`, async route => {
      const body = route.request().postDataJSON() as typeof requests[number]['body'];
      requests.push({ resource, body });
      const outcomes = body.changes.map(change => ({ ...change, status: change.key.endsWith('visible-bad') ? 'failed' : 'changed',
        ...(change.key.endsWith('visible-bad') ? { code: 'INVALID_SKILL_DOCUMENT' } : {}) }));
      const changes = new Map(outcomes.filter(outcome => outcome.status !== 'failed').map(outcome => [outcome.key, outcome.enabled]));
      if (resource === 'models') models = { ...models, enabledScope: 'project', enabledSource: body.projectId!, providers: models.providers.map(group => ({
        ...group, models: group.models.map(model => ({ ...model, enabled: changes.get(model.key) ?? model.enabled })),
      })) };
      else skills = { ...skills, skills: skills.skills.map(skill => ({ ...skill, modelInvocable: changes.get(skill.key) ?? skill.modelInvocable,
        defaultModelInvocable: changes.get(skill.key) ?? skill.defaultModelInvocable })) };
      if (resource === 'skills' && options.loseSkillResponse) { await route.abort('failed'); return; }
      const response = JSON.stringify({ outcomes, catalog: resource === 'models' ? models : skills });
      if (resource === 'models') await options.delayModelResponse?.(requests.filter(request => request.resource === 'models').length);
      await route.fulfill({ contentType: 'application/json', body: response });
    });
  }
  await page.route('**/api/models?*', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify(models) }));
  await page.route('**/api/skills?*', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify(skills) }));
  return { requests, transport };
}

for (const locale of ['en', 'fr'] as const) test.describe(`compact Settings resource actions ${locale}`, () => {
  const fr = locale === 'fr';
  test.use({ viewport: { width: 320, height: 844 }, isMobile: true, hasTouch: true });
  test('discloses only the selected actions without submitting or losing scope', async ({ page }, testInfo) => {
    await page.addInitScript(({ locale, fr }) => {
      localStorage.setItem('ai-harness-locale', locale);
      localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, theme: fr ? 'dark' : 'light' }));
    }, { locale, fr });
    const api = await resources(page);
    const enable = fr ? 'Activer les éléments affichés' : 'Enable displayed';
    const more = (target: string) => fr ? `Plus d’actions pour ${target}` : `More actions for ${target}`;
    await page.goto('/settings#model');
    const model = page.locator('#model');
    await model.locator('.model-catalog > summary').click();
    await model.getByRole('searchbox').fill('visible');
    await selectCatalogueModel(page, 'OpenAI', 'visible-on');
    const group = model.locator('fieldset[data-provider="openai"]');
    const trigger = group.getByRole('button', { name: more('OpenAI'), exact: true });
    const enableModel = group.getByRole('button', { name: enable, exact: true });
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await expect(enableModel).toHaveCount(0);
    const box = (await trigger.boundingBox())!;
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    await trigger.press('Enter');
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await expect(enableModel).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(enableModel).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
    await expect(enableModel).toHaveCount(0);
    expect(api.requests).toEqual([]);
    await expect(page).toHaveURL(/#model$/u);
    await trigger.press('Enter');
    await enableModel.press('Enter');
    await expect.poll(() => api.requests).toEqual([{ resource: 'models', body: {
      changes: [{ key: 'openai:visible-off', enabled: true }], projectId: 'workspace-e2e',
    } }]);
    await expect(model.getByRole('list', { name: fr ? 'Résultats du lot' : 'Batch outcomes' })).toContainText('visible-off');
    await selectInstalledSkill(page, 'visible-on');
    const skills = page.locator('#skills');
    const skillActions = skills.getByRole('button', { name: more('quality-kit'), exact: true });
    await skillActions.press('Enter');
    await expect(skills.getByRole('button', { name: enable, exact: true })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('compact-skill-actions.png'), animations: 'disabled', caret: 'hide' });
    await selectPluginPackage(page, 'global', '@aiharness/review-kit');
    const card = page.locator('#plugins').getByRole('article', { name: '@aiharness/review-kit', exact: true });
    const pluginActions = card.getByRole('button', { name: more('@aiharness/review-kit'), exact: true });
    const remove = card.getByRole('button', { name: fr ? 'Supprimer' : 'Remove', exact: true });
    await expect(card.getByRole('checkbox')).toBeVisible();
    await expect(remove).toHaveCount(0);
    await pluginActions.press('Enter');
    await expect(remove).toBeVisible();
    const cancelled = page.waitForEvent('dialog').then(async dialog => {
      expect(dialog.type()).toBe('confirm');
      expect(dialog.message()).toContain('@aiharness/review-kit');
      await dialog.dismiss();
    });
    await remove.press('Enter');
    await cancelled;
    await expect(card).toBeVisible();
    await remove.press('Escape');
    await expect(pluginActions).toBeFocused();
    await expect(remove).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath('compact-plugin-actions.png'), animations: 'disabled', caret: 'hide' });
    await selectInstalledSkill(page, 'visible-on');
    await expect(skillActions).toHaveAttribute('aria-expanded', 'false');
    expect(api.requests).toHaveLength(1);
    expect(api.transport.requests.filter(request => request.method !== 'GET' && request.path.startsWith('/api/plugins'))).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
});

for (const viewport of [{ name: 'desktop', width: 1280, height: 800 }, { name: 'mobile', width: 390, height: 844 }]) {
  for (const theme of ['light', 'dark'] as const) {
    test(`${viewport.name}-${theme} batch groups save only changed filtered targets with exact outcomes`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.addInitScript(theme => {
        localStorage.setItem('ai-harness-locale', 'en');
        localStorage.setItem('ai-harness-preferences-v4', JSON.stringify({ version: 4, theme }));
      }, theme);
      const api = await resources(page);
      await page.goto('/settings#model');
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      const model = page.locator('#model');
      await model.locator('summary').click();
      await model.getByRole('searchbox').fill('visible');
      const openai = model.locator('fieldset[data-provider="openai"]');
      await selectCatalogueModel(page, 'OpenAI', 'visible-on');
      await openai.getByRole('button', { name: 'Enable displayed', exact: true }).click();
      await expect.poll(() => api.requests).toEqual([{ resource: 'models', body: {
        changes: [{ key: 'openai:visible-off', enabled: true }], projectId: 'workspace-e2e',
      } }]);
      await expect(model.getByRole('list', { name: 'Batch outcomes' })).toContainText('visible-off: changed');
      await expect(openai.getByRole('button', { name: 'Enable displayed', exact: true })).toBeDisabled();
      await openai.getByRole('button', { name: 'Disable displayed', exact: true }).click();
      await expect.poll(() => api.requests[1]?.body).toEqual({ changes: [
        { key: 'openai:visible-on', enabled: false }, { key: 'openai:visible-off', enabled: false },
      ], projectId: 'workspace-e2e' });
      await expect(openai.locator('label').filter({ hasText: 'visible-on' }).getByRole('checkbox')).not.toBeChecked();
      await model.getByRole('searchbox').fill('');
      await selectCatalogueModel(page, 'OpenAI', 'hidden');
      await expect(openai.locator('label').filter({ hasText: 'hidden' }).getByRole('checkbox')).toBeChecked();
      await selectCatalogueModel(page, 'Azure OpenAI', 'visible-on');
      await expect(model.locator('fieldset[data-provider="azure"]').locator('label').filter({ hasText: 'visible-on' }).getByRole('checkbox')).toBeChecked();
      // Individual toggles still save one selector via the same real batch contract.
      await selectCatalogueModel(page, 'OpenAI', 'visible-on');
      await openai.locator('label').filter({ hasText: 'visible-on' }).getByRole('checkbox').click();
      await expect.poll(() => api.requests[2]?.body.changes).toEqual([{ key: 'openai:visible-on', enabled: true }]);
      await expect(openai.locator('label').filter({ hasText: 'visible-on' }).getByRole('checkbox')).toBeChecked();
      await page.evaluate(() => document.fonts.ready);
      await model.getByRole('searchbox').fill('visible');
      await expect(openai).toHaveScreenshot(`models-batches-${viewport.name}-${theme}.png`);
      expect((await new AxeBuilder({ page }).include('#model').analyze()).violations).toEqual([]);

      await selectSettingsCategory(page, 'skills');
      const skill = page.locator('#skills');
      await skill.getByRole('searchbox').fill('visible');
      await selectInstalledSkill(page, 'visible-on');
      await skill.locator('fieldset[data-source="quality-kit"]').getByRole('button', { name: 'Enable displayed', exact: true }).click();
      await expect.poll(() => api.requests[3]).toEqual({ resource: 'skills', body: {
        changes: [{ key: 'package:visible-off', enabled: true }, { key: 'package:visible-bad', enabled: true }], cwd: '/workspace', projectId: 'workspace-e2e',
      } });
      await expect(skill.getByRole('list', { name: 'Batch outcomes' })).toContainText('visible-off: changed');
      await expect(skill.getByRole('list', { name: 'Batch outcomes' })).toContainText('visible-bad: failed — Invalid skill Markdown');
      await selectInstalledSkill(page, 'visible-off');
      await expect(skill.locator('label').filter({ hasText: 'Review visible-off' }).getByRole('checkbox')).toBeChecked();
      await selectInstalledSkill(page, 'visible-bad');
      await expect(skill.locator('label').filter({ hasText: 'Review visible-bad' }).getByRole('checkbox')).not.toBeChecked();
      await skill.getByRole('searchbox').fill('');
      await selectInstalledSkill(page, 'hidden');
      await expect(skill.locator('label').filter({ hasText: 'Review hidden' }).getByRole('checkbox')).toBeChecked();
      await skill.getByRole('searchbox').fill('visible');
      await selectInstalledSkill(page, 'visible-off');
      await expect(skill.locator('fieldset[data-source="quality-kit"]')).toHaveScreenshot(`skills-batches-${viewport.name}-${theme}.png`);
      await expect(skill.locator('.resource-batch-report')).toHaveScreenshot(`outcomes-batches-${viewport.name}-${theme}.png`);
      expect((await new AxeBuilder({ page }).include('#skills').analyze()).violations).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.reload();
      await expect(page.locator('#skills label').filter({ hasText: 'Review visible-off' }).getByRole('checkbox')).toBeChecked();
      expect(api.requests).toHaveLength(4);
    });
  }
}

test('does not let a retired Settings save replace a newer same-workspace catalogue', async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  const api = await resources(page, { delayModelResponse: sequence => sequence === 1 ? held : Promise.resolve() });
  await page.goto('/settings#model');
  const models = page.locator('#model');
  await models.locator('summary').click();
  await selectCatalogueModel(page, 'OpenAI', 'visible-on');
  const checkbox = models.locator('fieldset[data-provider="openai"] label').filter({ hasText: 'visible-on' }).getByRole('checkbox');
  try {
    await checkbox.click();
    await expect.poll(() => api.requests.length).toBe(1);
    await closeSettings(page);
    await page.getByRole('button', { name: 'New chat', exact: true }).click();
    await expect(page.locator('.settings-view')).toHaveCount(0);
    await page.getByRole('button', { name: 'Settings', exact: false }).click();
    await expect(models).toBeVisible();
    // A remembered fresh row may already have opened its disclosure.
    const disclosure = models.locator('.model-catalog');
    if (await disclosure.getAttribute('open') === null) await disclosure.locator('summary').click();
    await expect(disclosure).toHaveAttribute('open', '');
    await models.getByRole('button', { name: 'Refresh catalogue', exact: true }).click();
    await expect(checkbox).not.toBeChecked();
    await checkbox.click();
    await expect.poll(() => api.requests.length).toBe(2);
    await expect(checkbox).toBeChecked();
    const settled = page.waitForResponse(response => response.url().includes('/api/models/enabled/batch'));
    release();
    await settled;
    await expect(checkbox).toBeChecked();
    await expect(models.getByRole('list', { name: 'Batch outcomes' })).toContainText('visible-on: changed');
  } finally { release(); }
});

test('reconciles uncertain batch failure without undoing a durable success', async ({ page }) => {
  const api = await resources(page, { loseSkillResponse: true });
  await page.goto('/settings#skills');
  const skills = page.locator('#skills');
  await skills.locator('fieldset').getByRole('button', { name: 'Enable displayed', exact: true }).click();
  await expect(skills.getByRole('alert')).toContainText('Refresh before retrying');
  await selectInstalledSkill(page, 'hidden');
  await expect(skills.locator('label').filter({ hasText: 'Review hidden' }).getByRole('checkbox')).toBeChecked();
  await selectInstalledSkill(page, 'visible-off');
  await expect(skills.locator('label').filter({ hasText: 'Review visible-off' }).getByRole('checkbox')).toBeChecked();
  await selectInstalledSkill(page, 'visible-bad');
  await expect(skills.locator('label').filter({ hasText: 'Review visible-bad' }).getByRole('checkbox')).not.toBeChecked();
  expect(api.requests).toEqual([{ resource: 'skills', body: { changes: [
    { key: 'package:visible-off', enabled: true }, { key: 'package:visible-bad', enabled: true },
  ], cwd: '/workspace', projectId: 'workspace-e2e' } }]);
});
