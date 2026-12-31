// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { I18nProvider } from '../hooks/useI18n';
import { useSessionStore } from '../store/session-store';
import SettingsView from './SettingsView';
import { loadSettingsLocales } from './settings-locale-loader';

it('separates installed skill reads, scoped tool writes and unsaved provider credentials across Settings categories', async () => {
  const cwd = '/workspace', projectId = 'synthetic', updatedAt = '2025-01-01T00:00:00.000Z';
  const workspace = { id: projectId, cwd, displayPath: cwd, name: 'Workspace', trusted: false };
  const tools = ['read', 'write'].map(name => ({ name, description: name, extensionId: 'builtin', enabled: true, available: true }));
  const skills = (['project', 'global'] as const).map(scope => ({ key: `${scope}:notes`, scope, name: `${scope}-notes`,
    description: 'Notes', source: scope, filePath: 'notes/SKILL.md', trusted: scope === 'global',
    modelInvocable: scope === 'global', defaultModelInvocable: true }));
  useSessionStore.setState({ workspace, skills: { catalog: { cwd, projectId, updatedAt, skills,
    enabledScope: 'default', enabledSource: 'skill metadata', errorCount: 0, projectTrusted: false } } });
  const providers = [{ type: 'mock', configured: true }, { type: 'openai', configured: false }];
  const inventory: Record<string, unknown> = {
    '/api/providers': providers,
    '/api/models': { updatedAt, enabledScope: 'default', enabledSource: 'built-in',
      providers: providers.map(({ type, configured }) => ({ provider: type, configured, models: [] })) },
    '/api/provider-registry/auth': [], '/api/provider-registry/custom': [], '/api/provider-registry/models': [],
    '/api/configuration/scope': { values: {} }, '/api/configuration/effective': { values: {}, provenance: {} },
    '/api/skills/registry': { updatedAt, entries: [] }, '/api/app-update': { available: false, checkedAt: updatedAt },
    '/api/subagents/settings': { cwd, projectId, updatedAt, scope: 'global', engineEnabled: true, profiles: [], maxConcurrency: 4 },
    '/api/plugins': { cwd, projectId, updatedAt, packages: [], standaloneExtensions: [], diagnostics: [],
      totals: { extensions: 0, skills: 0, prompts: 0, themes: 0 }, projectTrusted: false },
    '/api/mcp': { files: [], servers: [], project: { cwd, contentTrusted: false, requiresTrust: true } },
  };
  const reads: Record<string, string>[] = [], writes: unknown[] = [], unexpected: string[] = [];
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    const { pathname, searchParams } = new URL(input, 'http://localhost');
    const method = init?.method ?? 'GET';
    if (method !== 'GET') writes.push([method, pathname, JSON.parse(String(init?.body))]);
    if (pathname === '/api/skills/content') {
      reads.push(Object.fromEntries(searchParams));
      return Response.json({ key: searchParams.get('key'), relativePath: 'SKILL.md', markdown: 'Synthetic instructions' });
    }
    if (pathname === '/api/tools') {
      const scope = searchParams.has('projectId') ? 'project' : 'global';
      return Response.json({ scope, source: scope, preset: 'default', powershellEnabled: false, tools: tools.map(tool =>
        ({ ...tool, enabled: method === 'GET' || tool.name === 'read' })) });
    }
    if (Object.hasOwn(inventory, pathname)) return Response.json(inventory[pathname]);
    unexpected.push(`${method} ${pathname}`);
    return Response.json({ error: 'Unexpected request' }, { status: 501 });
  });
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const fonts = { ui: '', mono: '', uiWeight: 400, monoWeight: 400 };
  vi.stubGlobal('aihTypography', { getSnapshot: () => fonts, subscribe: () => () => {} });
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal('CSS', { supports: () => true, escape: (value: string) => value });
  const scrolling = ['scrollTo', 'scrollIntoView'].map(name => {
    const descriptor = Object.getOwnPropertyDescriptor(Element.prototype, name);
    Object.defineProperty(Element.prototype, name, { configurable: true, value: vi.fn() });
    return { name, descriptor };
  });
  const close = vi.fn();
  const router = createMemoryRouter([{ path: '/settings', element: <I18nProvider>
    <SettingsView onClose={close} onEscape={action => action()} onModalChange={() => {}} suspended={false} leaveRef={null} />
  </I18nProvider> }], { initialEntries: ['/settings#skills'] });
  const root = createRoot(document.createElement('main'));
  const click = async (selector: string) => act(async () => document.querySelector<HTMLElement>(selector)!.click());
  try {
    await loadSettingsLocales();
    await act(async () => root.render(<RouterProvider router={router} />));
    await click('.skill-context nav [aria-label="project-notes"]');
    expect(document.querySelector('.skill-catalog-row:not([hidden]) input:disabled')).not.toBeNull();
    expect(reads).toEqual([]);
    await click('.skill-context nav [aria-label="global-notes"]');
    expect(reads).toEqual([{ key: 'global:notes', cwd, projectId }]);
    await click('[data-category="tools"]');
    await click('#tools nav [aria-label="write"]');
    expect(writes).toEqual([]);
    await click('#tools [data-settings-selection="write"] input');
    expect(writes).toEqual([['PATCH', '/api/tools', { cwd, projectId, enabledTools: ['read'], toolPreset: 'default', powershellEnabled: false }]]);
    await click('[data-category="skills"]');
    expect(document.querySelector('.skill-context nav [aria-current="true"]')?.getAttribute('aria-label')).toBe('global-notes');
    expect(document.querySelector('#skill-content-detail')).toBeNull();
    expect(reads).toHaveLength(1);
    await click('[data-category="models"]');
    expect(router.state.location.hash).toBe('#models');
    const key = document.querySelector<HTMLInputElement>('.credential-context [data-settings-selection="openai"] input')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(key, 'synthetic-draft');
      key.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click('[data-category="general"]');
    await click('.settings-dialog-header button');
    expect(close).not.toHaveBeenCalled();
    await click('[role="alertdialog"] [data-autofocus]');
    await click('[data-category="models"]');
    expect(key.value).toBe('synthetic-draft');
    await click('.settings-dialog-header button');
    await click('[role="alertdialog"] button:last-child');
    expect(close).toHaveBeenCalledOnce();
    expect(writes).toHaveLength(1);
    expect(unexpected).toEqual([]);
  } finally {
    await act(async () => root.unmount());
    router.dispose();
    for (const { name, descriptor } of scrolling) {
      if (descriptor) Object.defineProperty(Element.prototype, name, descriptor);
      else Reflect.deleteProperty(Element.prototype, name);
    }
    vi.unstubAllGlobals();
    useSessionStore.setState(useSessionStore.getInitialState(), true);
    localStorage.clear();
  }
});
