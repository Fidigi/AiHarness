// ============================================================
// Settings View Component - Provider Configuration
// ============================================================

import { lazy, Suspense, useEffect, useId, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type Ref } from 'react';
import './modal-backdrop.css';
import '../settings.css';
import LanguageSelector from './LanguageSelector';
import './model-settings.css';
import { createPortal } from 'react-dom';
import { Link, useBlocker, useLocation, useNavigate } from 'react-router-dom';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { generalSettingsPanel, generalSettingsPanels, modelSettingsPanel, modelSettingsPanels, settingsCategories, settingsSectionCategory, type GeneralSettingsPanel, type ModelSettingsPanel, type SettingsCategory } from './settings-categories';
import { useSessionStore } from '../store/session-store';
import { useI18n } from '../hooks/useI18n';
import { SettingsLocaleBoundary } from './SettingsLocaleBoundary';
import type { ModelCatalogEntry, ProviderType } from '@ai-harness/core';
import type { TranslationFunction } from '../i18n/types';
import {
  getAppUpdateStatus,
  logoutWeb,
  setAuthToken,
  setProviderApiKey,
  type AppUpdateStatus,
} from '../services/api';
import { SubagentSettings } from './SubagentSettings';
import { QueueDeliverySettings } from './QueueDeliverySettings';
import { McpSettings } from './McpSettings';
import { readPreferences, usePreferences } from '../store/preferences';
import { loadPaletteStyles, themeRows } from '../store/appearance';
import { isSettingsSection, readSettingsNavigation, writeSettingsNavigation } from '../store/settings-navigation';
import { bindSettingsNavigation } from './settings-navigation';
import { settingsDraftMessage, SettingsDiscardContext, SettingsDraftContext, useSettingsDraft } from './settings-drafts';
import { chordFromEvent, defaultKeybindings, shortcutActions, shortcutLabel } from '../services/keyboard';
import { pushSupported, syncPushSubscription, type NotificationEvent } from '../services/push';
import {
  CustomModelSettings,
  DefaultModelSettings,
  ProviderLifecycleSettings,
  SkillRegistryPanel,
  ToolSettingsPanel,
} from './EcosystemSettings';

import { ResourceBatchReport, ResourceGroupButtons, useResourceBatches } from './ResourceBatchControls';
import { SkillContentPane } from './SkillContentPane';
import { skillSettingsMessage } from './skill-settings-messages';
import { providerCredentialsMessage } from './provider-credentials-messages';
import { modelCatalogMessage } from './model-catalog-messages';
import { Icon, IconGlyph } from './Icon';
import { railGlyphs } from './rail-glyphs';
import TypographySettings, { TypographyReset, typographyMessages } from './TypographySettings';

const ProviderUsageSettings = lazy(() => import('./ProviderUsageSettings'));
const LlamaRouterSettings = lazy(() => import('./LlamaRouterSettings'));
const PluginSettings = lazy(async () => ({
  default: (await import('./PluginSettings')).PluginSettings,
}));

type SaveStatus =
  | { key: string; provider?: ProviderType }
  | { detail: string };

function SettingsView({ entryRelease, entryEpoch, categoryEntry, category, generalPanel, modelPanel, providerDocument, resourceHeader }: {
  resourceHeader: HTMLDivElement | null;
  category: SettingsCategory;
  generalPanel: GeneralSettingsPanel | 'all';
  modelPanel: ModelSettingsPanel;
  providerDocument: boolean;
  entryRelease: { readonly current: (() => void) | null };
  entryEpoch: string;
  categoryEntry: boolean;
}) {
  const providers = useSessionStore(state => state.providers);
  const setProvider = useSessionStore(state => state.setProvider);
  const updateApiKey = useSessionStore(state => state.updateApiKey);
  const setModel = useSessionStore(state => state.setModel);
  const hydrateModelCatalog = useSessionStore(state => state.hydrateModelCatalog);
  const batches = useResourceBatches();
  const skills = useSessionStore(state => state.skills);
  const hydrateSkillCatalog = useSessionStore(state => state.hydrateSkillCatalog);
  const sessionCount = useSessionStore(state => state.sessions.length);
  const workspaceId = useSessionStore(state => state.workspace?.id);
  const workspaceCwd = useSessionStore(state => state.workspace?.cwd);
  const activeSessionId = useSessionStore(state => state.activeSessionId);
  const [providerNames, setProviderNames] = useState<Record<string, string>>({});
  const [providerReload, setProviderReload] = useState(0);
  const [providerInvalidation, setProviderInvalidation] = useState(0);
  const providerFormDiscard = useRef<((discard: () => void) => void) | null>(null);
  const providerChangeOrigin = { workspace: useSessionStore.getState().workspace, activeSessionId, active: providers.active };
  const { t, locale } = useI18n();
  const [authToken, updateAuthToken] = useState('');
  const authTokenBaseline = useRef('');
  const [authApplied, setAuthApplied] = useState(false);
  const [saveStatus, setSaveStatus] = useState<Partial<Record<string, SaveStatus>>>({});
  const [pendingApiKeys, setPendingApiKeys] = useState<Record<string, number>>({});
  const [updateStatus, setUpdateStatus] = useState<AppUpdateStatus>();
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const updateInFlight = useRef(false);
  const [modelFilter, setModelFilter] = useState('');
  const [modelPosition, setModelPosition] = useState(() => readSettingsNavigation(workspaceCwd).positions.model);
  const [modelOverview, setModelOverview] = useState(!modelPosition?.selection);
  const [modelMobile, setModelMobile] = useState(() => window.matchMedia('(max-width: 959px)').matches);
  const modelNavigation = useRef<HTMLElement>(null);
  const modelDetailPane = useRef<HTMLDivElement>(null);
  const modelBack = useRef<HTMLButtonElement>(null);
  const modelFocus = useRef<'navigation' | 'detail' | null>(null);
  const modelDetailPrefix = useId();
  const [skillFilter, setSkillFilter] = useState('');
  const [selectedSkill, setSelectedSkill] = useState<string>();
  const skillInvoker = useRef<HTMLButtonElement | null>(null);
  const [skillPosition, setSkillPosition] = useState(() => {
    const position = readSettingsNavigation(workspaceCwd).positions.skills;
    return position?.group === 'registry' ? undefined : position;
  });
  const [skillOverview, setSkillOverview] = useState(!skillPosition?.selection);
  const [skillMobile, setSkillMobile] = useState(() => window.matchMedia('(max-width: 959px)').matches);
  const skillNavigation = useRef<HTMLElement>(null);
  const skillDetailPane = useRef<HTMLDivElement>(null);
  const skillBack = useRef<HTMLButtonElement>(null);
  const skillFocus = useRef<'navigation' | 'detail' | null>(null);
  const skillDetailPrefix = useId();
  const [pushStatus, setPushStatus] = useState<{ text: string; error?: boolean }>();
  const [localPermissionRefused, setLocalPermissionRefused] = useState(false);
  const [notificationPending, setNotificationPending] = useState<'local' | 'push'>();
  const [preferences, setPreferences] = usePreferences();
  const showGeneral = (panel: GeneralSettingsPanel) => category === 'general' && (generalPanel === 'all' || generalPanel === panel);
  useLayoutEffect(() => {
    if (category === 'general' && (generalPanel === 'appearance' || generalPanel === 'all')) loadPaletteStyles();
  }, [category, generalPanel]);
  const [credentialSelection, setCredentialSelection] = useState(() => {
    const position = readSettingsNavigation(workspaceCwd).positions.providers;
    return position?.group === 'builtin' ? position.selection : undefined;
  });
  const [credentialOverview, setCredentialOverview] = useState(!credentialSelection);
  const [credentialMobile, setCredentialMobile] = useState(() => window.matchMedia('(max-width: 959px)').matches);
  const credentialNavigation = useRef<HTMLElement>(null);
  const credentialDetail = useRef<HTMLDivElement>(null);
  const credentialBack = useRef<HTMLButtonElement>(null);
  const credentialFocus = useRef<'navigation' | 'detail' | null>(null);
  const credentialPrefix = useId();
  const { search } = useLocation();
  const credentialProviders = Object.keys(providers.available).filter(type => [
    'openai', 'anthropic', 'google', 'azure', 'bedrock', 'vertex', 'local', 'mock',
  ].includes(type));
  const providerChoices = providerDocument
    ? [...new Set([...credentialProviders, ...Object.keys(providers.available), ...(providers.catalog?.providers.map(group => group.provider) ?? [])])]
    : credentialProviders;
  const selectedCredential = credentialSelection
    ? providerChoices.find(type => type === credentialSelection) : providerChoices[0];
  const [providerModelFilter, setProviderModelFilter] = useState('');
  const providerQuery = providerModelFilter.trim().toLocaleLowerCase();
  const providerModels = providers.catalog?.providers.find(group => group.provider === selectedCredential)?.models.filter(model =>
    !providerQuery || model.name.toLocaleLowerCase().includes(providerQuery) || model.id.toLocaleLowerCase().includes(providerQuery)) ?? [];
  const credentialStatus = (type: ProviderType) => type === 'mock' ? 'notRequired'
    : providers.available[type]?.apiKey ? 'configured' : 'missing';

  useEffect(() => {
    const query = window.matchMedia('(max-width: 959px)');
    const resize = () => {
      if (query.matches && credentialDetail.current?.contains(document.activeElement)) setCredentialOverview(false);
      setCredentialMobile(query.matches);
    };
    query.addEventListener('change', resize);
    return () => query.removeEventListener('change', resize);
  }, []);
  useLayoutEffect(() => {
    if (category !== 'models' || modelPanel !== 'providers' || !credentialFocus.current) return;
    const target = credentialFocus.current; credentialFocus.current = null;
    if (target === 'navigation') {
      const current = credentialNavigation.current?.querySelector<HTMLElement>('[aria-current="true"]:not(:disabled)');
      (current ?? credentialNavigation.current)?.focus();
    } else if (credentialMobile && !credentialOverview) credentialBack.current?.focus();
  }, [category, modelPanel, credentialMobile, credentialOverview, selectedCredential]);
  const selectCredential = (selection: string) => {
    if (selection !== selectedCredential) setProviderModelFilter('');
    setCredentialSelection(selection); setCredentialOverview(false);
    credentialFocus.current = credentialMobile ? 'detail' : null;
    const current = readSettingsNavigation(workspaceCwd);
    writeSettingsNavigation(workspaceCwd, {
      ...current, section: 'providers', positions: { ...current.positions, providers: { group: 'builtin', selection } },
    });
  };

  const activeCatalog = providers.catalog?.providers.find(group => group.provider === providers.active);
  const configuredModel = providers.available[providers.active]?.model || '';
  const catalogModelOptions = activeCatalog
    ? activeCatalog.models.filter(model => model.enabled && model.available).map(model => ({ value: model.id, label: model.name }))
    : getModelOptions(providers.active, t);
  const modelOptions = configuredModel && !catalogModelOptions.some(model => model.value === configuredModel)
    ? [{ value: configuredModel, label: configuredModel }, ...catalogModelOptions]
    : catalogModelOptions;
  const normalizedModelFilter = modelFilter.trim().toLocaleLowerCase();
  const visibleModelGroups = providers.catalog?.providers.map(group => ({
    ...group,
    models: group.models.filter(model => !normalizedModelFilter
      || group.provider.toLocaleLowerCase().includes(normalizedModelFilter)
      || model.id.toLocaleLowerCase().includes(normalizedModelFilter)
      || model.name.toLocaleLowerCase().includes(normalizedModelFilter)),
  })).filter(group => group.models.length > 0) ?? [];
  const modelChoices = visibleModelGroups.flatMap(group => group.models.map(model => ({ model, group: group.provider })));
  const modelMatches = modelChoices.filter(choice => choice.group === modelPosition?.group && choice.model.key === modelPosition?.selection);
  const selectedModelMetadata = modelPosition?.selection
    ? modelMatches.length === 1 ? modelMatches[0] : undefined
    : modelPosition?.group ? modelChoices.find(choice => choice.group === modelPosition.group) : modelChoices[0];
  useEffect(() => {
    const query = window.matchMedia('(max-width: 959px)');
    const resize = () => {
      if (query.matches && modelDetailPane.current?.contains(document.activeElement)) setModelOverview(false);
      setModelMobile(query.matches);
    };
    query.addEventListener('change', resize);
    return () => query.removeEventListener('change', resize);
  }, []);
  useLayoutEffect(() => {
    if (category !== 'models' || modelPanel !== 'model' || !modelFocus.current) return;
    const target = modelFocus.current; modelFocus.current = null;
    if (target === 'navigation') {
      const current = modelNavigation.current?.querySelector<HTMLElement>('[aria-current="true"]:not(:disabled)');
      (current ?? modelNavigation.current)?.focus();
    } else if (modelMobile && !modelOverview) modelBack.current?.focus();
  }, [category, modelPanel, modelMobile, modelOverview, selectedModelMetadata]);
  const selectModelMetadata = (group: string, selection: string) => {
    const position = { group, selection };
    setModelPosition(position); setModelOverview(false); modelFocus.current = modelMobile ? 'detail' : null;
    const current = readSettingsNavigation(workspaceCwd);
    writeSettingsNavigation(workspaceCwd, { ...current, section: 'model', positions: { ...current.positions, model: position } });
  };
  const normalizedSkillFilter = skillFilter.trim().toLocaleLowerCase();
  const visibleSkillGroups = (['project', 'global', 'path', 'package'] as const).flatMap(scope => {
    const candidates = (skills.catalog?.skills ?? []).filter(skill => skill.scope === scope && (
      !normalizedSkillFilter
      || skill.name.toLocaleLowerCase().includes(normalizedSkillFilter)
      || skill.description.toLocaleLowerCase().includes(normalizedSkillFilter)
      || skill.source.toLocaleLowerCase().includes(normalizedSkillFilter)
    ));
    const sources = scope === 'package' || scope === 'path' ? [...new Set(candidates.map(skill => skill.source))] : [''];
    return sources.map(source => ({ scope, source, skills: candidates.filter(skill => !source || skill.source === source) }));
  }).filter(group => group.skills.length > 0);

  const skillChoices = visibleSkillGroups.flatMap(group => group.skills.map(skill => ({
    skill, group: JSON.stringify([group.scope, group.source]),
  })));
  const skillMatches = skillChoices.filter(choice => choice.group === skillPosition?.group
    && choice.skill.key === skillPosition?.selection);
  const selectedSkillMetadata = skillPosition?.selection
    ? skillMatches.length === 1 ? skillMatches[0] : undefined
    : skillPosition?.group ? skillChoices.find(choice => choice.group === skillPosition.group) : skillChoices[0];
  const skillDetail = selectedSkillMetadata?.skill;
  const showSkillInstructions = category === 'skills' && (!skillMobile || !skillOverview)
    && skillDetail?.trusted && skillDetail.key === selectedSkill;
  useLayoutEffect(() => {
    if (selectedSkill && (category !== 'skills' || !skillDetail?.trusted)) setSelectedSkill(undefined);
  }, [category, selectedSkill, skillDetail]);

  useEffect(() => {
    const query = window.matchMedia('(max-width: 959px)');
    const resize = () => {
      if (query.matches && skillDetailPane.current?.contains(document.activeElement)) setSkillOverview(false);
      setSkillMobile(query.matches);
    };
    query.addEventListener('change', resize);
    return () => query.removeEventListener('change', resize);
  }, []);
  useLayoutEffect(() => {
    if (category !== 'skills' || !skillFocus.current) return;
    const target = skillFocus.current; skillFocus.current = null;
    if (target === 'navigation') {
      const current = skillNavigation.current?.querySelector<HTMLElement>('[aria-current="true"]:not(:disabled)');
      (current ?? skillNavigation.current)?.focus();
    } else if (skillMobile && !skillOverview) skillBack.current?.focus();
  }, [category, skillMobile, skillOverview, selectedSkillMetadata]);

  const selectSkillMetadata = (group: string, selection: string, trusted: boolean) => {
    const position = { group, selection };
    setSkillPosition(position); setSkillOverview(false);
    setSelectedSkill(trusted ? selection : undefined);
    skillFocus.current = skillMobile ? 'detail' : null;
    const current = readSettingsNavigation(workspaceCwd);
    writeSettingsNavigation(workspaceCwd, {
      ...current, section: 'skills', positions: { ...current.positions, skills: position },
    });
  };

  const checkForUpdate = async (refresh = false) => {
    if (updateInFlight.current) return;
    updateInFlight.current = true;
    setCheckingUpdate(true);
    const result = await getAppUpdateStatus(refresh);
    if (result.success && result.data) setUpdateStatus(result.data);
    else setUpdateStatus(previous => ({
      webVersion: previous?.webVersion ?? 'unknown', agentVersion: previous?.agentVersion ?? 'unknown',
      checkedAt: new Date().toISOString(), available: false,
      error: { code: 'unavailable', message: result.error || t('settings.updateUnavailable') },
    }));
    updateInFlight.current = false;
    setCheckingUpdate(false);
  };

  useEffect(() => {
    // Preserve the accepted startup task order in this business lifetime: entry
    // alignment first, then deferred checking UI. The layout owner stays outside.
    const release = entryRelease.current;
    const timer = window.setTimeout(() => release?.(), 0);
    return () => window.clearTimeout(timer);
  }, [entryRelease, entryEpoch, categoryEntry]);

  useEffect(() => {
    // Defer the remote release check so settings and the rest of the application render first.
    const timer = window.setTimeout(() => void checkForUpdate(), 0);
    return () => window.clearTimeout(timer);
  }, []);

  // Local state for API key input (not committed until saved)
  const [apiKeyInputs, setApikeyInputs] = useState<Record<string, string>>(() => {
    const inputs: Record<string, string> = {};
    Object.entries(providers.available).forEach(([type, config]) => {
      inputs[type] = config.apiKey ? '••••••••' : ''; // Show masked if exists
    });
    return inputs;
  });

  const apiKeyBaseline = useRef(apiKeyInputs);
  const apiKeyState = useRef(apiKeyInputs);
  useLayoutEffect(() => { apiKeyState.current = apiKeyInputs; }, [apiKeyInputs]);
  useSettingsDraft(Object.entries(apiKeyInputs).some(([type, value]) => value !== (apiKeyBaseline.current[type] ?? ''))
    || authToken !== authTokenBaseline.current);

  const handleProviderChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const next = e.target.value as ProviderType;
    const origin = providerChangeOrigin;
    const change = () => {
      const current = useSessionStore.getState();
      if (current.workspace?.id !== origin.workspace?.id || current.workspace?.cwd !== origin.workspace?.cwd
        || current.workspace?.trusted !== origin.workspace?.trusted || current.workspace?.operationTrusted !== origin.workspace?.operationTrusted
        || current.activeSessionId !== origin.activeSessionId || current.providers.active !== origin.active
        || !Object.hasOwn(current.providers.available, next)) return;
      setProvider(next);
    };
    if (next === providers.active || !providerFormDiscard.current) change();
    else providerFormDiscard.current(change);
  };

  const handleApiKeyChange = (type: string, value: string) => {
    setApikeyInputs(prev => ({ ...prev, [type]: value }));
    setSaveStatus(previous => { const next = { ...previous }; delete next[type]; return next; });
  };

  const notificationCategories = (events = preferences.pushEvents): NotificationEvent[] =>
    (Object.entries(events) as Array<[NotificationEvent, boolean]>).filter(([, enabled]) => enabled).map(([event]) => event);

  const localNotificationsSupported = 'Notification' in window;
  const pushAvailable = pushSupported();
  const configureLocalNotifications = async (enabled: boolean) => {
    if (!localNotificationsSupported || notificationPending) return;
    setLocalPermissionRefused(false);
    if (!enabled) { setPreferences({ notifications: false }); return; }
    setNotificationPending('local');
    let permitted = false;
    try {
      const permission = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
      permitted = permission === 'granted';
    } catch { /* permission was not granted */ }
    setPreferences({ notifications: permitted });
    setLocalPermissionRefused(!permitted);
    setNotificationPending(undefined);
  };

  const configurePush = async (enabled: boolean, events = preferences.pushEvents) => {
    if (notificationPending) return;
    setNotificationPending('push');
    setPushStatus(undefined);
    const result = await syncPushSubscription(enabled, notificationCategories(events));
    setPreferences({ pushNotifications: result.subscribed });
    setPushStatus(result.error ? { text: result.error, error: true } : { text: result.subscribed
      ? result.persistent === false ? t('settings.push.volatile') : t('settings.push.active')
      : t('settings.push.inactive') });
    setNotificationPending(undefined);
  };

  const [vertexCredentialMode, setVertexCredentialMode] = useState<'api-key' | 'bearer'>('bearer');
  const saveApiKey = async (type: string) => {
    const key = apiKeyInputs[type];
    if (key && !key.includes('•')) {
      setPendingApiKeys(previous => ({ ...previous, [type]: (previous[type] ?? 0) + 1 }));
      try {
        const result = await setProviderApiKey(type, key, undefined, type === 'vertex' ? vertexCredentialMode : undefined);
        if (result.success) {
          const current = apiKeyState.current[type] === key;
          updateApiKey(type as ProviderType, 'configured');
          apiKeyBaseline.current = { ...apiKeyBaseline.current, [type]: '••••••••' };
          setApikeyInputs(previous => previous[type] === key ? { ...previous, [type]: '••••••••' } : { ...previous });
          if (current) setSaveStatus(previous => ({ ...previous, [type]: {
            key: 'settings.providerConfiguredOnServer', provider: type as ProviderType,
          } }));
        } else {
          setSaveStatus(previous => ({ ...previous, [type]: result.error
            ? { detail: result.error } : { key: 'settings.configurationFailed' } }));
        }
      } finally {
        setPendingApiKeys(previous => ({ ...previous, [type]: previous[type]! - 1 }));
      }
    }
  };

  const modelControl = (model: ModelCatalogEntry, provider: string, scopeId: string, id?: string, hidden?: boolean) =>
    <label key={model.key} id={id} className="model-catalog-row" data-settings-selection={id ? model.key : undefined} hidden={hidden}>
      <input type="checkbox" checked={model.enabled} disabled={providers.catalogLoading} aria-disabled={batches.busy}
        aria-describedby={scopeId}
        aria-label={t('settings.modelCatalog.toggle', { model: model.name, provider: getTypeLabel(provider as ProviderType, t) })}
        onChange={event => { if (!batches.busy) void batches.save('models', [{ key: model.key, enabled: event.target.checked }]); }} />
      <span className="model-catalog-identity"><strong>{model.name}</strong><code>{model.id}</code></span>
      <span className="model-capabilities" aria-label={t('settings.modelCatalog.capabilities')}>
        {model.capabilities.reasoning && <small>{t('settings.modelCatalog.reasoning')}</small>}
        {model.capabilities.imageInput && <small>{t('settings.modelCatalog.images')}</small>}
        {model.capabilities.toolCalls && <small>{t('settings.modelCatalog.tools')}</small>}
        {model.contextWindow && <small>{model.contextWindow.toLocaleString()} ctx</small>}
        {model.maxOutputTokens && <small>{model.maxOutputTokens.toLocaleString()} max</small>}
        {model.pricing?.inputPerMillion !== undefined && <small>${model.pricing.inputPerMillion}/M in</small>}
        {!model.available && <small className="unavailable">{t('settings.modelCatalog.unavailable')}</small>}
      </span>
    </label>;

  const access = <section className="settings-section" id="authentication" hidden={!showGeneral('authentication')}>
        <h3>{t('settings.serverAuthentication')}</h3>
        <p id="access-token-scope">{locale.startsWith('fr')
          ? 'Ce jeton sert uniquement dans cet onglet. L’appliquer ne modifie pas le mot de passe du serveur.'
          : 'This token is used only in this tab. Applying it does not change the server password.'}</p>
        <div className="access-token-row">
          <input
            type="password"
            value={authToken}
            placeholder={t('settings.bearerToken')}
            aria-label={t('settings.bearerToken')}
            aria-describedby="access-token-scope"
            autoComplete="off"
            onChange={event => { updateAuthToken(event.target.value); setAuthApplied(false); }}
          />
          <button onClick={() => {
            setAuthToken(authToken);
            authTokenBaseline.current = authToken;
            setAuthApplied(true);
          }}>
            {t('settings.apply')}
          </button>
        </div>
        {authApplied && <p role="status">{t('settings.tokenApplied')}</p>}
        <footer className="access-session-actions">
          <button className="logout-button" onClick={() => void logoutWeb().finally(() => {
            window.dispatchEvent(new Event('aih-auth-required'));
          })}>{t('settings.logout')}</button>
        </footer>
      </section>;

  const skillBackButton = <button ref={skillBack} type="button" className="skill-context-back"
    aria-label={skillSettingsMessage(locale, 'back')}
    onClick={() => { skillFocus.current = 'navigation'; setSkillOverview(true); setSelectedSkill(undefined); }}>
    <Icon name="chevron-left" /><span>{t('settings.category.skills')}</span>
  </button>;

  const providerHeader = category === 'models' && providerDocument && credentialMobile && !credentialOverview && selectedCredential && resourceHeader;
  const backToProviders = () => { credentialFocus.current = 'navigation'; setCredentialOverview(true); };
  return (
    <>
      {providerHeader && createPortal(<>
        <button ref={credentialBack} type="button" aria-label={providerCredentialsMessage(locale, 'back')} onClick={backToProviders}>
          <Icon name="chevron-left" /><span>{t('settings.category.models')}</span>
        </button><h2>{providerNames[selectedCredential!] || getTypeLabel(selectedCredential as ProviderType, t)}</h2>
      </>, providerHeader)}
      {category === 'skills' && skillMobile && !skillOverview && skillDetail && resourceHeader &&
        createPortal(<>{skillBackButton}<h2>{skillDetail.name}</h2></>, resourceHeader)}
      <div hidden={category !== 'models'}>
      {/* AI Provider Configuration */}
      <section className="settings-section" id="providers" data-provider-document={providerDocument} hidden={modelPanel !== 'providers'}>
        <h3 hidden={Boolean(providerHeader)}>{t(providerDocument ? 'settings.category.models' : 'settings.aiProvider')}</h3>
        {!providerDocument && <select
          value={providers.active}
          aria-label={t('settings.selectProvider')}
          onChange={handleProviderChange}
        >
          {Object.keys(providers.available).map(type => (
            <option key={type} value={type}>
              {providerNames[type] ? `${providerNames[type]} (${type})` : getProviderOptionLabel(type as ProviderType, t)}
            </option>
          ))}
        </select>}

        {/* API Key Configuration */}
        {credentialSelection && !selectedCredential && <p role="status">{providerCredentialsMessage(locale, 'unavailable')}</p>}
        <div className="credential-context">
          <nav ref={credentialNavigation} aria-label={providerCredentialsMessage(locale, 'navigation')} tabIndex={-1}
            hidden={credentialMobile && !credentialOverview && !!selectedCredential}>
            {providerChoices.map(type => <button key={type} type="button" aria-label={(providerDocument && providerNames[type]) || getTypeLabel(type as ProviderType, t)}
              aria-current={selectedCredential === type ? 'true' : undefined}
              aria-expanded={selectedCredential === type && (!credentialMobile || !credentialOverview)}
              aria-controls={credentialProviders.includes(type) ? `${credentialPrefix}-${type}` : selectedCredential === type ? `${credentialPrefix}-models` : undefined} aria-describedby={`${credentialPrefix}-${type}-summary`}
              onClick={() => selectCredential(type)}>
              <strong>{(providerDocument && providerNames[type]) || getTypeLabel(type as ProviderType, t)}</strong>
              <small id={`${credentialPrefix}-${type}-summary`}>{type}{credentialProviders.includes(type) && ` · ${providerCredentialsMessage(locale, credentialStatus(type as ProviderType))}`}</small>
            </button>)}
          </nav>
          <div ref={credentialDetail} className="credential-context-detail" hidden={credentialMobile && (credentialOverview || !selectedCredential)}>
            {!providerHeader && <button ref={credentialBack} type="button" className="credential-context-back" hidden={!credentialMobile}
              onClick={backToProviders}>{providerCredentialsMessage(locale, 'back')}</button>}
        <div className="api-key-section" data-settings-group="builtin">
          {credentialProviders.map(type => {
            const providerType = type as ProviderType;
            const providerLabel = getTypeLabel(providerType, t);
            const status = saveStatus[type];
            const credentialState = credentialStatus(providerType);
            const environmentVariable = type === 'vertex' && vertexCredentialMode === 'api-key' ? 'GOOGLE_CLOUD_API_KEY' : getTypeEnvVar(providerType);
            return (
              <div key={type} id={`${credentialPrefix}-${type}`} className={`api-key-row ${providers.active === type ? 'active' : ''}`}
                data-settings-selection={type} hidden={selectedCredential !== type}>
                <div className="model-setting-heading">
                  <h4>{providerLabel}</h4>
                  <span className={credentialState === 'configured' ? 'status-success' : credentialState === 'missing' ? 'status-warning' : undefined}>
                    {providerCredentialsMessage(locale, credentialState)}
                  </span>
                </div>
                <p id={`${credentialPrefix}-${type}-scope`} className="settings-help">{providerCredentialsMessage(locale, 'scope')}</p>
                {type === 'vertex' && <select aria-label={t('settings.vertexCredentialMode')} value={vertexCredentialMode}
                  onChange={event => setVertexCredentialMode(event.target.value === 'api-key' ? 'api-key' : 'bearer')}>
                  <option value="bearer">{t('settings.vertexBearerCredential')}</option>
                  <option value="api-key">{t('settings.vertexCloudCredential')}</option>
                </select>}
                <div className="api-key-input-group">
                  <input
                    type="password"
                    aria-describedby={`${credentialPrefix}-${type}-scope`}
                    aria-label={t('settings.apiKeyForProvider', { provider: providerLabel })}
                    placeholder={environmentVariable
                      ? t('settings.apiKeyOptional', { variable: environmentVariable })
                      : t('settings.apiKeyOptionalGeneric')}
                    value={apiKeyInputs[type] || ''}
                    onChange={event => handleApiKeyChange(type, event.target.value)}
                  />
                  <button onClick={() => void saveApiKey(type)}>{t('common.save')}</button>
                </div>
                {(pendingApiKeys[type] ?? 0) > 0 && <p role="status" className="settings-help">{providerCredentialsMessage(locale, 'saving')}</p>}
                {status && <p role={'detail' in status || !status.provider ? 'alert' : 'status'}>
                  {'detail' in status ? status.detail : t(status.key, status.provider
                    ? { provider: getTypeLabel(status.provider, t) } : undefined)}
                </p>}
              </div>
            );
          })}
        </div>
          {providerDocument && selectedCredential && <section id={`${credentialPrefix}-models`} className="provider-model-catalog"
            data-settings-group="builtin" data-settings-selection={selectedCredential}>
            <h4>{t('settings.modelCatalog.manage')} · {providerNames[selectedCredential] || getTypeLabel(selectedCredential as ProviderType, t)}</h4>
            <p className="model-catalog-scope" id={`${credentialPrefix}-model-scope`}>
              {modelCatalogMessage(locale, workspaceId ? 'writesProject' : 'writesGlobal')}
            </p>
            <div className="model-catalog-toolbar">
              <label>{t('settings.modelCatalog.filter')}<input type="search" value={providerModelFilter}
                onChange={event => setProviderModelFilter(event.target.value)} /></label>
              <div><button type="button" disabled={providers.catalogLoading || batches.busy} onClick={() => void hydrateModelCatalog(true)}>
                {t('settings.modelCatalog.refresh')}
              </button></div>
            </div>
            {providers.catalogLoading && <p role="status">{t('common.loading')}…</p>}
            {providers.catalogError && <p role="alert" className="status-warning">{providers.catalogError}</p>}
            {providers.catalog && !providers.catalogLoading && !providerModels.length && <p>{t('settings.modelCatalog.empty')}</p>}
            {(batches.busy || batches.reports.models || batches.errors.models) &&
              <ResourceBatchReport busy={batches.busy} outcomes={batches.reports.models} error={batches.errors.models}
                names={new Map(providerModels.map(model => [model.key, model.name]))} />}
            {providerModels.map(model => modelControl(model, selectedCredential, `${credentialPrefix}-model-scope`))}
          </section>}
          </div>
        </div>
        {providerDocument && <nav className="settings-general-index" aria-label={t('settings.modelsNavigation')}>
          {modelSettingsPanels.map(item => <Link key={item.section} to={{ search, hash: `#${item.section}` }}>{t(item.label)}</Link>)}
        </nav>}

        {/* Active provider status */}
        <div className="provider-status" hidden={providerDocument}>
          {providers.active === 'mock' ? (
            <span className="status-info">{t('settings.usingMockProvider')}</span>
          ) : providers.active === 'local' ? (
            <span className="status-success">{t('settings.localProviderConfigured')}</span>
          ) : providers.available[providers.active]?.apiKey ? (
            <span className="status-success">
              {t('settings.providerConfigured', { provider: getTypeLabel(providers.active, t) })}
            </span>
          ) : (
            <span className="status-warning">
              {t('settings.noApiKey', { provider: getTypeLabel(providers.active, t) })}
            </span>
          )}
        </div>
      </section>
      {category === 'models' && modelPanel === 'providers' && !providerDocument && <Suspense fallback={null}>
        <ProviderUsageSettings key={`${entryEpoch}:${providerReload}:${providerInvalidation}`} />
        <LlamaRouterSettings key={`llama:${entryEpoch}`} />
      </Suspense>}

      <div hidden={modelPanel !== 'provider-lifecycle'}>
        <ProviderLifecycleSettings key={`${workspaceId}:${activeSessionId}:${providers.active}:${providerInvalidation}`}
          discardFormRef={providerFormDiscard} presented={category === 'models' && modelPanel === 'provider-lifecycle'}
          onSelectionInvalidated={() => setProviderInvalidation(value => value + 1)}
          onProvidersLoaded={items => setProviderNames(Object.fromEntries(items.map(item => [item.id, item.name])))}
          onCanonicalReload={() => setProviderReload(value => value + 1)} />
      </div>

      {/* Model Selection and server catalogue */}
      <section className="settings-section" id="model" hidden={modelPanel !== 'model'}>
        <h3>{t('settings.model')}</h3>
        <select
          aria-label={t('settings.selectModel')}
          value={configuredModel}
          disabled={!configuredModel || modelOptions.length === 0}
          onChange={event => setModel(providers.active, event.target.value)}
        >
          {modelOptions.map(model => (
            <option key={model.value} value={model.value}>{model.label}</option>
          ))}
        </select>

        <details className="model-catalog">
          <summary>{t('settings.modelCatalog.manage')}</summary>
          <p className="settings-help">{t('settings.modelCatalog.help')}</p>
          <div className="model-catalog-toolbar">
            <label>
              <span>{t('settings.modelCatalog.filter')}</span>
              <input type="search" value={modelFilter} aria-label={t('settings.modelCatalog.filter')}
                onChange={event => setModelFilter(event.target.value)} />
            </label>
            <div>
              <button type="button" disabled={providers.catalogLoading || batches.busy} onClick={() => void hydrateModelCatalog(true)}>
                {t('settings.modelCatalog.refresh')}
              </button>
              <ResourceGroupButtons group={t('settings.modelCatalog.manage')} presented={modelPanel === 'model'}
                rows={visibleModelGroups.flatMap(group => group.models.map(model => ({ key: model.key, enabled: model.enabled })))}
                disabled={!!providers.catalogLoading || batches.busy}
                save={changes => batches.save('models', changes)} />
            </div>
          </div>
          {providers.catalog && <div className="model-catalog-scope" id={`${modelDetailPrefix}-scope`}>
            <p className="model-catalog-meta">
            {t('settings.modelCatalog.scope', { scope: t(`chat.scope.${providers.catalog.enabledScope}`) })}
            {' · '}{t('settings.modelCatalog.updated', { date: new Date(providers.catalog.updatedAt).toLocaleString() })}
            </p>
            <p className="settings-help">{modelCatalogMessage(locale, workspaceId ? 'writesProject' : 'writesGlobal')}</p>
          </div>}
          {providers.catalogLoading && <p role="status">{t('common.loading')}…</p>}
          {providers.catalogError && <p role="alert" className="status-warning">{providers.catalogError}</p>}
          {!providers.catalogLoading && providers.catalog && visibleModelGroups.length === 0 && (
            <p>{t('settings.modelCatalog.empty')}</p>
          )}
          <ResourceBatchReport busy={batches.busy} outcomes={batches.reports.models} error={batches.errors.models}
            names={new Map(providers.catalog?.providers.flatMap(group => group.models.map(model => [model.key, model.name] as const)))} />
          {(modelPosition?.group || modelPosition?.selection) && !selectedModelMetadata && !providers.catalogLoading
            && <p role="status">{modelCatalogMessage(locale, 'unavailable')}</p>}
          <div className="model-catalog-context">
            <nav ref={modelNavigation} aria-label={t('settings.modelCatalog.manage')} tabIndex={-1}
              hidden={modelMobile && !modelOverview && !!selectedModelMetadata}>
              {visibleModelGroups.map((group, groupIndex) => <div key={group.provider} role="group" aria-label={getTypeLabel(group.provider as ProviderType, t)}>
                <h4>{getTypeLabel(group.provider as ProviderType, t)}</h4>
                {group.models.map((model, index) => {
                  const id = `${modelDetailPrefix}-${groupIndex}-${index}`, current = selectedModelMetadata?.group === group.provider && selectedModelMetadata.model === model;
                  return <button key={model.key} type="button" disabled={providers.catalogLoading || batches.busy}
                    aria-current={current ? 'true' : undefined} aria-expanded={current && (!modelMobile || !modelOverview)}
                    aria-controls={id} aria-describedby={`${id}-enablement`} onClick={() => selectModelMetadata(group.provider, model.key)}>
                    <strong>{model.name}</strong><code>{model.id}</code>
                    <span className="model-setting-badge" id={`${id}-enablement`} aria-hidden="true">
                      {modelCatalogMessage(locale, model.enabled ? 'enabled' : 'disabled')}
                    </span>
                  </button>;
                })}
              </div>)}
            </nav>
            <div ref={modelDetailPane} className="model-catalog-detail" hidden={modelMobile && modelOverview}>
              <button ref={modelBack} type="button" className="model-catalog-back" hidden={!modelMobile || modelOverview || !selectedModelMetadata}
                onClick={() => { modelFocus.current = 'navigation'; setModelOverview(true); }}>{modelCatalogMessage(locale, 'back')}</button>
          <div className="model-catalog-groups">
            {visibleModelGroups.map((group, groupIndex) => (
              <fieldset key={group.provider} data-provider={group.provider} data-settings-group={group.provider}
                hidden={selectedModelMetadata?.group !== group.provider}>
                <legend>
                  {getTypeLabel(group.provider as ProviderType, t)}
                  <span className={group.configured ? 'status-success' : 'status-warning'}>
                    {group.configured ? t('settings.modelCatalog.configured') : t('settings.modelCatalog.unavailable')}
                  </span>
                </legend>
                <ResourceGroupButtons group={getTypeLabel(group.provider as ProviderType, t)}
                  presented={modelPanel === 'model' && selectedModelMetadata?.group === group.provider && (!modelMobile || !modelOverview)}
                  rows={group.models.map(model => ({ key: model.key, enabled: model.enabled }))}
                  disabled={!!providers.catalogLoading || batches.busy}
                  save={changes => batches.save('models', changes)} />
                {group.models.map((model, index) => modelControl(model, group.provider, `${modelDetailPrefix}-scope`,
                  `${modelDetailPrefix}-${groupIndex}-${index}`, selectedModelMetadata?.model !== model))}
              </fieldset>
            ))}
          </div>
            </div>
          </div>
        </details>
      </section>

      <div hidden={modelPanel !== 'custom-models'}>
        <CustomModelSettings key={`provider-models:${providerReload}`} presented={category === 'models' && modelPanel === 'custom-models'} />
      </div>
      </div>

      <section className="settings-section" id="skills" hidden={category !== 'skills'}>
        <h3>{t('settings.skills.title')}</h3>
        <p className="settings-help">{t('settings.skills.help')}</p>
        <div className="model-catalog-toolbar">
          <label>
            <span>{t('settings.skills.filter')}</span>
            <input type="search" value={skillFilter} aria-label={t('settings.skills.filter')}
              onChange={event => setSkillFilter(event.target.value)} />
          </label>
          <div>
            <button type="button" disabled={skills.loading || batches.busy} onClick={() => void hydrateSkillCatalog(true)}>
              {t('settings.skills.refresh')}
            </button>
          </div>
        </div>
        {skills.catalog && <p className="model-catalog-meta">
          {t('settings.skills.scope', {
            scope: t(`chat.scope.${skills.catalog.enabledScope}`),
            source: skills.catalog.enabledSource,
          })}
          {' · '}{t('settings.modelCatalog.updated', { date: new Date(skills.catalog.updatedAt).toLocaleString() })}
        </p>}
        {skills.catalog && !skills.catalog.projectTrusted && (
          <p className="status-warning" role="status">{t('settings.skills.untrustedProject')}</p>
        )}
        {skills.catalog && skills.catalog.errorCount > 0 && (
          <p className="status-warning">{t('settings.skills.errors', { count: skills.catalog.errorCount })}</p>
        )}
        {skills.loading && <p role="status">{t('common.loading')}…</p>}
        {skills.error && <p role="alert" className="status-warning">{skills.error}</p>}
        {!skills.loading && skills.catalog && visibleSkillGroups.length === 0 && <p>{t('settings.skills.empty')}</p>}
        <ResourceBatchReport busy={batches.busy} outcomes={batches.reports.skills} error={batches.errors.skills}
          names={new Map(skills.catalog?.skills.map(skill => [skill.key, skill.name] as const))} />
        {!skills.loading && skills.catalog && skillPosition && !selectedSkillMetadata
          && <p role="status">{skillSettingsMessage(locale, 'unavailable')}</p>}
        <div className="skill-context">
          <nav ref={skillNavigation} aria-label={t('settings.skills.title')} tabIndex={-1} hidden={skillMobile && !skillOverview && !!selectedSkillMetadata}>
            {visibleSkillGroups.map((group, groupIndex) => (
              <div key={`${group.scope}:${group.source}`} role="group" data-scope={group.scope} data-source={group.source}
                aria-label={`${t(`settings.skills.scope.${group.scope}`)}${group.source ? ` · ${group.source}` : ''}`}>
                <h4>{t(`settings.skills.scope.${group.scope}`)}{group.source && ` · ${group.source}`}</h4>
                {group.skills.map((skill, index) => {
                  const id = `${skillDetailPrefix}-${groupIndex}-${index}`;
                  const current = selectedSkillMetadata?.skill === skill;
                  return <button key={skill.key} type="button" disabled={skills.loading || batches.busy}
                    aria-label={skill.name} aria-current={current ? 'true' : undefined}
                    aria-expanded={current && (!skillMobile || !skillOverview)} aria-controls={id} aria-describedby={`${id}-summary`}
                    onClick={() => selectSkillMetadata(JSON.stringify([group.scope, group.source]), skill.key, skill.trusted)}>
                    <strong>{skill.name}</strong>
                    <small id={`${id}-summary`}>{skillSettingsMessage(locale, skill.modelInvocable ? 'enabled' : 'disabled')}
                      {!skill.trusted && ` · ${t('settings.skills.untrusted')}`}</small>
                  </button>;
                })}
              </div>
            ))}
          </nav>
          <div ref={skillDetailPane} className="skill-context-detail" hidden={skillMobile && (skillOverview || !selectedSkillMetadata)}>
            {skillMobile && !resourceHeader && skillBackButton}
            <div className="skill-catalog-groups">
              {visibleSkillGroups.map((group, groupIndex) => (
                <fieldset key={`${group.scope}:${group.source}`} data-scope={group.scope} data-source={group.source}
                  hidden={JSON.stringify([group.scope, group.source]) !== selectedSkillMetadata?.group}
                  data-settings-group={JSON.stringify([group.scope, group.source])}>
                  <legend>{t(`settings.skills.scope.${group.scope}`)}{group.source && ` · ${group.source}`}</legend>
                  <ResourceGroupButtons group={group.source || t(`settings.skills.scope.${group.scope}`)}
                    presented={category === 'skills' && selectedSkillMetadata?.group === JSON.stringify([group.scope, group.source]) && (!skillMobile || !skillOverview)}
                    rows={group.skills.map(skill => ({ key: skill.key, enabled: skill.modelInvocable }))}
                    disabled={!!skills.loading || batches.busy} save={changes => batches.save('skills', changes)} />
                  {group.skills.map((skill, index) => (
                    <div key={skill.key} id={`${skillDetailPrefix}-${groupIndex}-${index}`} className="skill-catalog-row"
                      data-settings-selection={skill.key} hidden={selectedSkillMetadata?.skill !== skill}>
                      <h4>{skill.name}</h4>
                      <label>
                        <input type="checkbox" checked={skill.modelInvocable}
                          disabled={skills.loading || batches.busy || !skill.trusted}
                          title={!skill.trusted ? t('settings.skills.requiresTrust') : undefined}
                          aria-label={t('settings.skills.toggle', { skill: skill.name })}
                          onChange={event => void batches.save('skills', [{ key: skill.key, enabled: event.target.checked }])} />
                        <span className="skill-catalog-identity">
                          <span>{skill.description}</span>
                          <code>{skill.filePath}</code>
                        </span>
                        <span className="model-capabilities" aria-label={t('settings.skills.metadata')}>
                          {skill.version && <small>v{skill.version}</small>}
                          <small>{skill.source}</small>
                          {!skill.trusted && <small className="unavailable">{t('settings.skills.untrusted')}</small>}
                        </span>
                      </label>
                      <button ref={selectedSkillMetadata?.skill === skill ? skillInvoker : undefined} type="button" className="skill-instructions-trigger" disabled={skills.loading || batches.busy || !skill.trusted}
                        title={t('settings.skills.openInstructions', { skill: skill.name })}
                        aria-label={t('settings.skills.openInstructions', { skill: skill.name })} aria-expanded={Boolean(showSkillInstructions && skillDetail === skill)}
                        aria-controls={showSkillInstructions && skillDetail === skill ? 'skill-content-detail' : undefined}
                        onClick={() => setSelectedSkill(skill.key)}>{t('settings.skills.openInstructions', { skill: skill.name })}</button>
                    </div>
                  ))}
                </fieldset>
              ))}
            </div>
            {showSkillInstructions && skillDetail && skills.catalog && <SkillContentPane
              key={JSON.stringify([skillDetail.key, skills.catalog.cwd, skills.catalog.projectId, skills.catalog.projectTrusted])}
              skillKey={skillDetail.key} name={skillDetail.name} cwd={skills.catalog.cwd} projectId={skills.catalog.projectId}
              onClose={() => { setSelectedSkill(undefined); if (skillInvoker.current?.isConnected) skillInvoker.current.focus(); }} />}
          </div>
        </div>
        <SkillRegistryPanel presented={category === 'skills'} />
      </section>

      <div hidden={category !== 'tools'}><ToolSettingsPanel presented={category === 'tools'} /></div>

      <div hidden={category !== 'plugins'}><Suspense fallback={(
        <section className="settings-section plugin-settings" id="plugins">
          <h3>{t('settings.plugins.title')}</h3>
          <p role="status">{t('common.loading')}…</p>
        </section>
      )}>
        <PluginSettings key={workspaceId ?? 'default-workspace'} presented={category === 'plugins'} detailHeader={resourceHeader} />
      </Suspense></div>

      <div hidden={category !== 'subagents'}><SubagentSettings presented={category === 'subagents'} detailHeader={resourceHeader} /></div>

      {/* Appearance */}
      <section className="settings-section general-preferences" id="appearance" hidden={!showGeneral('appearance')}>
        <h3>{t('settings.appearance')}</h3>
        <p className="settings-help">{t('settings.browserPreferences')}</p>
        <div className="preference-grid">
          <LanguageSelector />
          <fieldset className="theme-options">
            <legend>{t('settings.theme')}</legend>
            {themeRows.map(row => <div key={row[0]}>
              {row.map(theme => {
                const reference = theme.startsWith('reference-');
                const system = theme.endsWith('system');
                const label = t(`settings.theme.${theme.replace(/^reference-/, '')}`);
                return <label key={theme}>
                  <input type="radio" name="theme" value={theme} checked={preferences.theme === theme}
                    onChange={() => setPreferences({ theme })} />
                  <span data-swatch={system ? undefined : theme}>
                    {system && <span className="theme-pair" aria-hidden="true">
                      <i data-swatch={reference ? 'reference-light' : 'light'} /><i data-swatch={reference ? 'reference-dark' : 'dark'} />
                    </span>}
                    {preferences.theme === theme && <Icon name="check" />}
                    {reference ? label : t('settings.theme.original', { name: label })}
                  </span>
                </label>;
              })}
            </div>)}
          </fieldset>
          <div className="typography-row">
            <label>{t('settings.contentWidth', { width: preferences.contentWidth })}
              <input type="range" min="820" max="2000" step="10" value={preferences.contentWidth}
                onChange={event => setPreferences({ contentWidth: Number(event.target.value) })} />
            </label>
            <TypographyReset label={typographyMessages(locale).resetWidth} reset={() => setPreferences({ contentWidth: 820 })} />
          </div>
          <div className="typography-row">
            <label>{t('settings.fontSize', { size: preferences.fontSize })}
              <input type="range" min="12" max="24" value={preferences.fontSize}
                onChange={event => setPreferences({ fontSize: Number(event.target.value) })} />
            </label>
            <TypographyReset label={typographyMessages(locale).resetBase} reset={() => setPreferences({ fontSize: 14 })} />
          </div>
          <TypographySettings locale={locale} interfaceSize={preferences.fontSize} />
        </div>
      </section>

      <section className="settings-section general-preferences" id="behavior" hidden={!showGeneral('behavior')}>
        <h3>{t('settings.behavior')}</h3>
        <p className="settings-help">{t('settings.browserPreferences')}</p>
        <div className="preference-grid">
          <label className="general-choice-row">{t('settings.sendMode')}
            <select value={preferences.sendMode}
              onChange={event => setPreferences({ sendMode: event.target.value as typeof preferences.sendMode })}>
              <option value="enter">{t('settings.sendMode.enter')}</option>
              <option value="mod-enter">{t('settings.sendMode.modEnter')}</option>
            </select>
          </label>
          <label className="preference-toggle"><input type="checkbox" checked={preferences.reasoningOpen}
            onChange={event => setPreferences({ reasoningOpen: event.target.checked })} /> {t('settings.reasoningOpen')}</label>
          <label className="preference-toggle"><input type="checkbox" checked={preferences.selectionActions}
            onChange={event => setPreferences({ selectionActions: event.target.checked })} /> {t('settings.selectionActions')}</label>
        </div>
        {showGeneral('behavior') && <QueueDeliverySettings />}
      </section>
      <div hidden={!showGeneral('behavior')}><DefaultModelSettings key={`provider-defaults:${providerReload}`} /></div>

      <section className="settings-section general-preferences" id="notifications" hidden={!showGeneral('notifications')}>
        <h3>{t('settings.notificationPreferences')}</h3>
        <div className="preference-grid">
          <label className="preference-toggle"><input type="checkbox" checked={preferences.sound}
            onChange={event => setPreferences({ sound: event.target.checked })} /> {t('settings.sound')}</label>
          <label>{t('settings.soundVolume')}
            <input type="range" min="0" max="1" step="0.05" value={preferences.soundVolume}
              onChange={event => setPreferences({ soundVolume: Number(event.target.value) })} />
          </label>
          <fieldset className="preference-events">
            <legend>{t('settings.soundEvents')}</legend>
            {(['completion', 'attention'] as const).map(kind => <label className="preference-toggle" key={kind}>
              <input type="checkbox" checked={preferences.soundEvents[kind]}
                onChange={event => setPreferences({ soundEvents: { ...preferences.soundEvents, [kind]: event.target.checked } })} />
              {t(`settings.event.${kind}`)}
            </label>)}
          </fieldset>
          <label className="preference-toggle"><input type="checkbox" checked={preferences.notifications}
            disabled={!localNotificationsSupported} aria-disabled={!!notificationPending}
            aria-describedby="local-notification-status"
            onChange={event => void configureLocalNotifications(event.target.checked)} /> {t('settings.notifications')}</label>
          <p id="local-notification-status" className="settings-help" role="status" data-error={localPermissionRefused || undefined}>
            {!localNotificationsSupported ? t('settings.notificationsUnsupported')
              : notificationPending === 'local' ? t('settings.notificationsPending')
              : localPermissionRefused ? t('settings.notificationsRefused') : null}
          </p>
          <fieldset className="preference-events notification-event-settings">
            <legend>{t('settings.notificationEvents')}</legend>
            {(['completion', 'attention'] as const).map(kind => <label className="preference-toggle" key={kind}>
              <input type="checkbox" checked={preferences.notificationEvents[kind]}
                onChange={event => {
                  const next = { ...preferences.notificationEvents, [kind]: event.target.checked };
                  setPreferences({ notificationEvents: next });
                }} />
              {t(`settings.event.${kind}`)}
            </label>)}
          </fieldset>
          <label className="preference-toggle">
            <input className="push-notification-toggle" type="checkbox" checked={preferences.pushNotifications} disabled={!pushAvailable}
              aria-disabled={!!notificationPending} aria-describedby="push-notification-status"
              onChange={event => void configurePush(event.target.checked)} />
            {t('settings.push')}
          </label>
          <p id="push-notification-status" className="settings-help" role="status" data-error={pushStatus?.error || undefined}>
            {!pushAvailable ? t('settings.push.unsupported')
              : notificationPending === 'push' ? t('settings.push.configuring') : pushStatus?.text}
          </p>
          <fieldset className="preference-events push-event-settings" disabled={!!notificationPending}>
            <legend>{t('settings.pushEvents')}</legend>
            {(['completion', 'attention'] as const).map(kind => <label className="preference-toggle" key={kind}>
              <input type="checkbox" checked={preferences.pushEvents[kind]}
                onChange={event => {
                  const next = { ...preferences.pushEvents, [kind]: event.target.checked };
                  setPreferences({ pushEvents: next });
                  if (preferences.pushNotifications) void configurePush(true, next);
                }} />
              {t(`settings.event.${kind}`)}
            </label>)}
          </fieldset>
        </div>
      </section>

      <section className="settings-section general-preferences" id="shortcuts" hidden={!showGeneral('behavior')}>
        <h3>{t('settings.shortcuts')}</h3>
        <p className="settings-help">{t('settings.shortcutsHelp')}</p>
        <div className="shortcut-grid">
          {shortcutActions.map(action => {
            const chord = preferences.keybindings[action];
            const conflict = shortcutActions.some(other => other !== action && preferences.keybindings[other] === chord);
            return <label key={action} className={conflict ? 'conflict' : ''}>
              <span>{t(`shortcuts.${action}`)}</span>
              <input readOnly data-shortcut-capture value={shortcutLabel(chord)} aria-label={t('settings.shortcutFor', { action: t(`shortcuts.${action}`) })}
                aria-describedby={conflict ? `shortcut-conflict-${action}` : undefined}
                onKeyDown={event => {
                  if (event.key === 'Tab' || event.nativeEvent.isComposing) return;
                  event.preventDefault();
                  event.stopPropagation();
                  if (event.key === 'Backspace' || event.key === 'Delete') {
                    setPreferences({ keybindings: { ...preferences.keybindings, [action]: defaultKeybindings[action] } });
                    return;
                  }
                  const next = chordFromEvent(event.nativeEvent);
                  if (next) setPreferences({ keybindings: { ...preferences.keybindings, [action]: next } });
                }} />
              {conflict && <small id={`shortcut-conflict-${action}`}>{t('settings.shortcutConflict')}</small>}
            </label>;
          })}
        </div>
        <button onClick={() => setPreferences({ keybindings: { ...defaultKeybindings } })}>{t('settings.shortcutsReset')}</button>
      </section>

      <div hidden={category !== 'mcp'}><McpSettings presented={category === 'mcp'} detailHeader={resourceHeader} /></div>

      {/* About */}
      {access}
      <section className="settings-section general-preferences about" id="about" hidden={!showGeneral('about')}>
        <h3>{t('settings.about')}</h3>
        <p>{t('settings.aboutDescription')}</p>
        <section className="settings-section" id="sessions">
          <h4>{t('settings.sessions')}</h4>
          <p>{t('settings.totalSessions', { count: sessionCount })}</p>
          <small>{t('settings.sessionsLocation')}</small>
        </section>
        <div className="version-status" aria-live="polite">
          <dl>
            <dt>{t('settings.webVersion')}</dt><dd>{updateStatus?.webVersion ?? '…'}</dd>
            <dt>{t('settings.agentVersion')}</dt><dd>{updateStatus?.agentVersion ?? '…'}</dd>
          </dl>
          {checkingUpdate && <p>{t('settings.checkingUpdate')}</p>}
          {!checkingUpdate && updateStatus?.available && updateStatus.release && (
            <div className="update-available">
              <a href={updateStatus.release.url} target="_blank" rel="noopener noreferrer">
                {t('settings.updateAvailable', { version: updateStatus.release.version })}
              </a>
              {updateStatus.release.notes && <details>
                <summary>{t('settings.releaseNotes')}</summary>
                <pre>{updateStatus.release.notes}</pre>
              </details>}
            </div>
          )}
          {!checkingUpdate && updateStatus && !updateStatus.available && !updateStatus.error && (
            <p>{t('settings.upToDate')}</p>
          )}
          {!checkingUpdate && updateStatus?.error && (
            <details className="update-diagnostic">
              <summary>{t('settings.updateUnavailable')}</summary>
              <p><code>{updateStatus.error.code}</code> — {updateStatus.error.message}</p>
            </details>
          )}
          <button type="button" aria-disabled={checkingUpdate} onClick={() => void checkForUpdate(true)}>
            {t('settings.checkAgain')}
          </button>
        </div>
        <div className="about-links">
          <a href="https://github.com/Fidigi/AiHarness#readme" target="_blank" rel="noopener noreferrer">
            <Icon name="file" /> {t('settings.documentation')}
          </a>
          <span>•</span>
          <a href="https://github.com/Fidigi/AiHarness" target="_blank" rel="noopener noreferrer">
            <IconGlyph d={railGlyphs.star} /> {t('settings.starOnGitHub')}
          </a>
        </div>
      </section>
    </>
  );
}

/** Get the translated short label for a provider type. */
function getTypeLabel(type: ProviderType, t: TranslationFunction): string {
  const keys: Partial<Record<ProviderType, string>> = {
    openai: 'provider.label.openai',
    anthropic: 'provider.label.anthropic',
    google: 'provider.label.google',
    azure: 'provider.label.azure',
    bedrock: 'provider.label.bedrock',
    vertex: 'provider.label.vertex',
    local: 'provider.label.local',
    mock: 'provider.label.mock',
    custom: 'provider.label.custom',
  };
  const key = keys[type];
  return key ? t(key) : type;
}

/** Get the translated provider selector label. */
function getProviderOptionLabel(type: ProviderType, t: TranslationFunction): string {
  const keys: Partial<Record<ProviderType, string>> = {
    openai: 'provider.option.openai',
    anthropic: 'provider.option.anthropic',
    google: 'provider.option.google',
    azure: 'provider.option.azure',
    bedrock: 'provider.option.bedrock',
    vertex: 'provider.option.vertex',
    local: 'provider.option.local',
    mock: 'provider.option.mock',
    custom: 'provider.option.custom',
  };
  const key = keys[type];
  return key ? t(key) : type;
}

/** Get environment variable name for provider */
function getTypeEnvVar(type: ProviderType): string {
  const variables: Partial<Record<ProviderType, string>> = {
    openai: 'OPENAI_API_KEY',
    anthropic: 'ANTHROPIC_API_KEY',
    google: 'GEMINI_API_KEY',
    azure: 'AZURE_OPENAI_API_KEY',
    bedrock: 'AWS_ACCESS_KEY_ID:AWS_SECRET_ACCESS_KEY',
    vertex: 'GOOGLE_VERTEX_ACCESS_TOKEN',
    local: '',
    mock: '',
    custom: 'CUSTOM_API_KEY',
  };
  return variables[type] || '';
}

/** Get model options for a provider. */
function getModelOptions(
  type: ProviderType,
  t: TranslationFunction,
): Array<{ value: string; label: string }> {
  switch (type) {
    case 'openai':
      return [
        { value: 'gpt-4o', label: t('model.recommended') },
        { value: 'gpt-4-turbo', label: 'GPT-4 Turbo' },
        { value: 'gpt-3.5-turbo', label: 'GPT-3.5 Turbo' },
      ];
    case 'anthropic':
      return [
        { value: 'claude-3-opus-20240229', label: t('model.mostCapable') },
        { value: 'claude-3-sonnet-20240229', label: t('model.balanced') },
        { value: 'claude-3-haiku-20240307', label: t('model.fastest') },
      ];
    case 'google':
    case 'vertex':
      return [
        { value: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro' },
        { value: 'gemini-2.0-flash', label: 'Gemini 2.0 Flash' },
      ];
    case 'azure':
      return [{ value: 'gpt-4o', label: t('model.azureDeployment') }];
    case 'bedrock':
      return [{ value: 'anthropic.claude-3-haiku-20240307-v1:0', label: 'Claude 3 Haiku' }];
    case 'local':
      return [{ value: 'local-model', label: t('model.localServer') }];
    default:
      return [{ value: '', label: t('model.default') }];
  }
}

function SettingsNavigationBoundary({ inactive, onClose }: { inactive: boolean; onClose: () => void }) {
  const workspace = useSessionStore(state => state.workspace);
  const root = useRef<HTMLDivElement>(null);
  const entryRelease = useRef<(() => void) | null>(null);
  const categories = useRef<HTMLElement>(null);
  const contextualNavigation = useRef<HTMLElement>(null);
  const generalIndex = useRef<HTMLElement>(null);
  const contextBack = useRef<HTMLButtonElement>(null);
  const [resourceHeader, setResourceHeader] = useState<HTMLDivElement | null>(null);
  const contextFocus = useRef(false);
  const [generalOverview, setGeneralOverview] = useState(false);
  const [detailKey, setDetailKey] = useState<string>();
  const cwd = workspace?.cwd;
  const { hash, pathname, search, state, key } = useLocation();
  const navigate = useNavigate();
  const { t } = useI18n();
  const section = hash.replace(/^#/, '');
  // Peer storage writes may refresh metadata, never this mounted category choice.
  const initial = useMemo(() => readSettingsNavigation(cwd, readPreferences().lastSettingsSection), [cwd, hash]);
  const providerDocument = section === 'models';
  const activeSection = section === 'general' ? 'appearance' : providerDocument ? 'providers' : isSettingsSection(section) ? section : initial.section;
  const category = settingsSectionCategory[activeSection];
  const generalDocument = category === 'general' && (!section || section === 'general' || state === 'settings-general-document');
  const panels = category === 'general' && !generalDocument ? generalSettingsPanels : category === 'models' && !providerDocument ? modelSettingsPanels : [];
  const panel = category === 'models' ? modelSettingsPanel(activeSection) : generalSettingsPanel(activeSection);
  const lastNavigation = useRef({ key, category, panel, generalDocument });
  const categoryEntry = state === 'settings-category';
  const home = state === 'home' && detailKey !== key;
  const categoryList = !!panels.length && (category === 'general' ? generalOverview : categoryEntry && detailKey !== key);
  const backToList = !!panels.length && !categoryList;
  const narrow = () => window.matchMedia('(max-width: 959px)').matches;
  const address = (section: string) => `${pathname}${search}#${section}`;
  const categorySection = (item: typeof settingsCategories[number]) => category === item.id ? activeSection
    : initial.categories?.[item.id] ?? item.section;
  const selectSection = (target: string) => {
    // Give a remembered /settings entry a stable Back target before leaving it.
    if (!isSettingsSection(section) && section !== 'general' && !providerDocument) navigate(address(activeSection), { replace: true });
    navigate(address(target));
  };
  const selectCategory = (item: typeof settingsCategories[number]) => {
    if (item.id === 'general') {
      if (section !== 'general' || home) navigate(address('general'), { state: home && narrow() ? 'settings-resource' : null });
    } else if (item.id === 'models') {
      if (!providerDocument || home) navigate(address('models'), { state: home && narrow() ? 'settings-resource' : null });
    } else if (home && narrow()) {
      navigate(address(categorySection(item)), { state: 'settings-resource' });
    } else if (item.id !== category) selectSection(categorySection(item));
  };
  const back = () => {
    if (backToList) {
      contextFocus.current = true;
      if (category === 'general') setGeneralOverview(true);
      else navigate(address(activeSection), { state: 'settings-category' });
    } else if (state === 'settings-resource') navigate(-1);
    else navigate(`${pathname}${search}`, { state: 'home' });
  };
  const categoryTitle = t(`settings.category.${category}`);
  const narrowTitle = home ? t('settings.title') : categoryList ? categoryTitle
    : t(panels.find(item => item.section === panel)?.label ?? `settings.category.${category}`);
  // Keep navigation/focus ownership across a trust refresh; retire all forms,
  // pending local results and mounted sections before the replacement commits.
  const context = JSON.stringify([workspace?.id, cwd, workspace?.trusted, workspace?.operationTrusted]);
  useLayoutEffect(() => { setGeneralOverview(false); setDetailKey(undefined); }, [context, key]);
  useLayoutEffect(() => {
    if (!generalDocument) return;
    if (!section || section === 'general') root.current?.scrollTo(0, 0);
    else root.current?.querySelector(`#${generalSettingsPanel(activeSection)}`)?.scrollIntoView({ block: 'start' });
  }, [generalDocument, section, activeSection]);
  useLayoutEffect(() => {
    const previous = lastNavigation.current;
    const moved = previous.key !== key || contextFocus.current;
    lastNavigation.current = { key, category, panel, generalDocument };
    contextFocus.current = false;
    if (!moved || inactive || !narrow()) return;
    const nav = contextualNavigation.current;
    const origin = previous.category === category && nav?.querySelector<HTMLElement>(`a[href$="#${previous.panel}"]`);
    const target = home ? categories.current?.querySelector<HTMLElement>(`[data-category="${previous.category}"]`)
      : generalDocument && section === 'general' && previous.generalDocument
        ? generalIndex.current?.querySelector<HTMLElement>(`a[href$="#${previous.panel}"]`) ?? contextBack.current
        : categoryList ? origin || nav?.querySelector<HTMLElement>('[aria-current="page"]') : contextBack.current;
    const focused = document.activeElement;
    // Browser history can reset fragment focus after the React commit.
    const frame = requestAnimationFrame(() => {
      if ((document.activeElement === document.body || document.activeElement === focused)
        && target?.getClientRects().length && !target.closest('[inert]')) target.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [key, home, categoryList, category, panel, inactive, generalDocument, section]);
  useLayoutEffect(() => {
    if (!root.current) return;
    const entryReady = new Promise<void>(resolve => { entryRelease.current = resolve; });
    let local = initial;
    const dispose = bindSettingsNavigation(root.current, local, {
      hash, entryReady,
      save: (section, position) => {
        // A routed list's hash locates the category, not a new detail visit.
        if (categoryEntry && !root.current?.getClientRects().length) return;
        const fresh = readSettingsNavigation(cwd);
        // Registry navigation/toolbar focus is not a new entry selection.
        const nextPosition = section === 'skills' && position.group === 'registry' && !position.selection
          && fresh.positions.skills?.group === 'registry' ? { ...fresh.positions.skills, ...position } : position;
        local = { ...local, section, scopes: fresh.scopes,
          categories: { ...local.categories, ...fresh.categories, [settingsSectionCategory[section]]: section },
          positions: { ...local.positions, ...fresh.positions,
            ...(nextPosition.group || nextPosition.selection ? { [section]: nextPosition } : {}) } };
        writeSettingsNavigation(cwd, local);
      },
    });
    return () => { entryRelease.current = null; dispose(); };
  }, [cwd, hash, initial, categoryEntry]);
  return <div className={`settings-layout${home ? ' settings-at-home' : ''}`} inert={inactive || undefined}>
    <button type="button" className="settings-context-back" ref={contextBack} hidden={home} data-settings-entry-focus onClick={back}
      aria-label={t(backToList ? category === 'models' ? 'settings.modelsBack' : 'settings.generalBack' : 'settings.homeBack')}>
      <Icon name="chevron-left" />
    </button>
    <div className="settings-resource-header" ref={setResourceHeader} />
    <header className="settings-dialog-header">
      <h2><span className="settings-wide-title">{t('settings.title')}</span><span className="settings-narrow-title">{narrowTitle}</span></h2>
      <button type="button" data-settings-entry-focus onClick={onClose} aria-label={t('common.close')}><Icon name="close" /></button>
      <nav className="settings-categories" ref={categories} aria-label={t('settings.categories')}>
        {settingsCategories.map(item => <Link key={item.id} to={address(item.id === 'general' || item.id === 'models' ? item.id : categorySection(item))} data-category={item.id} aria-current={category === item.id ? 'page' : undefined}
          onClick={event => {
            if (!event.defaultPrevented && event.button === 0 && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
              event.preventDefault(); selectCategory(item);
            }
          }}>
          {item.id === 'general' ? <IconGlyph d={railGlyphs.settings} /> : <Icon name={item.icon} />}{t(`settings.category.${item.id}`)}<span className="settings-home-chevron"><Icon name="chevron-right" /></span>
        </Link>)}
      </nav>
    </header>
    <div className={`settings-content${categoryList ? ' settings-content-overview' : ''}`}>
      <nav className="settings-context" ref={contextualNavigation} aria-label={t(category === 'models' ? 'settings.modelsNavigation' : 'settings.generalNavigation')} hidden={!panels.length}>
        {panels.map(item => <Link key={item.section} to={address(item.section)}
          aria-current={panel === item.section ? 'page' : undefined}
          onClick={event => {
            if (!event.defaultPrevented && event.button === 0 && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
              event.preventDefault(); contextFocus.current = categoryList; setGeneralOverview(false);
              selectSection(item.section);
            }
          }}>{t(item.label)}</Link>)}
      </nav>
      <div className="settings-detail">
        <div className={`settings-view${generalDocument ? ' settings-general-document' : ''}`} ref={root} onFocusCapture={() => {
          // Desktop form focus takes precedence if the window narrows again.
          if (home || categoryList) setDetailKey(key);
          if (generalOverview) setGeneralOverview(false);
        }}>
          {generalDocument && <nav ref={generalIndex} className="settings-general-index" aria-label={t('settings.generalNavigation')}>
            {generalSettingsPanels.map(item => <Link key={item.section} to={address(item.section)} state="settings-general-document"
              aria-current={panel === item.section ? 'location' : undefined}>{t(item.label)}</Link>)}
          </nav>}
          <SettingsView key={context} category={category}
          generalPanel={generalDocument ? 'all' : generalSettingsPanel(activeSection)} modelPanel={modelSettingsPanel(activeSection)}
          providerDocument={providerDocument}
          entryRelease={entryRelease} entryEpoch={JSON.stringify([cwd, hash])} categoryEntry={categoryEntry} resourceHeader={home ? null : resourceHeader} /></div>
      </div>
    </div>
  </div>;
}

type SettingsDialogProps = { onClose: () => void; onEscape: (close: () => void) => void; onModalChange: (root: HTMLElement | null) => void; suspended: boolean; leaveRef: Ref<(discard?: () => void) => true> };
function SettingsDialog({ onClose, onEscape, onModalChange, suspended, leaveRef }: SettingsDialogProps) {
  const root = useRef<HTMLElement>(null);
  const confirmation = useRef<HTMLElement>(null);
  const discardReturn = useRef<HTMLElement>(null);
  const drafts = useRef(new Set<symbol>());
  const [pendingDiscard, setPendingDiscard] = useState<{ owner?: symbol; discard: () => void }>();
  const blocker = useBlocker(({ currentLocation, nextLocation, historyAction }) => historyAction === 'POP'
    && currentLocation.pathname !== nextLocation.pathname && drafts.current.size > 0);
  const historyBlocked = blocker.state === 'blocked';
  const confirmClose = Boolean(pendingDiscard) || historyBlocked;
  const discardCommands = useMemo(() => ({
    request: (owner: symbol, discard: () => void, returnTarget?: HTMLElement | null) => {
      discardReturn.current = returnTarget ?? null;
      setPendingDiscard({ owner, discard });
    },
    retire: (owner: symbol) => setPendingDiscard(pending => pending?.owner === owner ? undefined : pending),
  }), []);
  const workspace = useSessionStore(state => state.workspace);
  const context = JSON.stringify([workspace?.id, workspace?.cwd, workspace?.trusted, workspace?.operationTrusted]);
  const { t, locale } = useI18n();
  const navigate = useNavigate();
  const message = (key: Parameters<typeof settingsDraftMessage>[1]) => settingsDraftMessage(locale, key);
  const requestDiscard = (discard?: () => void) => {
    if (!discard) onEscape(() => {});
    const action = discard ?? (() => {
      const current = useSessionStore.getState();
      const id = current.createSession();
      navigate(`/chat/${encodeURIComponent(id)}?cwd=${encodeURIComponent(current.workspace?.cwd ?? '')}`);
    });
    discardReturn.current = null;
    if (drafts.current.size) setPendingDiscard({ discard: () => {
      const current = useSessionStore.getState().workspace;
      if (JSON.stringify([current?.id, current?.cwd, current?.trusted, current?.operationTrusted]) !== context) return;
      action();
    } });
    else action();
    return true as const;
  };
  useImperativeHandle(leaveRef, () => requestDiscard, [requestDiscard]);
  const requestClose = () => requestDiscard(onClose);
  const keepEditing = () => { setPendingDiscard(undefined); if (blocker.state === 'blocked') blocker.reset(); };
  const discard = () => {
    if (blocker.state === 'blocked') {
      const current = useSessionStore.getState().workspace;
      if (JSON.stringify([current?.id, current?.cwd, current?.trusted, current?.operationTrusted]) !== context) { keepEditing(); return; }
      blocker.proceed();
    } else pendingDiscard?.discard();
    setPendingDiscard(undefined);
  };
  useLayoutEffect(() => { discardReturn.current = null; keepEditing(); }, [context]);
  useLayoutEffect(() => {
    if (historyBlocked) { discardReturn.current = null; setPendingDiscard(undefined); }
  }, [historyBlocked]);
  useFocusTrap(!suspended && !confirmClose, root, () => onEscape(requestClose));
  useFocusTrap(!suspended && confirmClose, confirmation, keepEditing, discardReturn);
  useLayoutEffect(() => { onModalChange(root.current); return () => onModalChange(null); }, [onModalChange]);
  useLayoutEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (!drafts.current.size) return;
      event.preventDefault(); event.returnValue = '';
    };
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, []);
  return createPortal(<div className="modal-backdrop settings-backdrop">
    <section className="settings-dialog" ref={root} role="dialog" aria-modal="true" aria-label={t('settings.title')} tabIndex={-1} inert={suspended || undefined}>
      <SettingsDiscardContext.Provider value={discardCommands}>
        <SettingsDraftContext.Provider value={drafts.current}><SettingsNavigationBoundary inactive={confirmClose} onClose={requestClose} /></SettingsDraftContext.Provider>
      </SettingsDiscardContext.Provider>
    {confirmClose && <div className="modal-backdrop settings-discard-backdrop">
      <section ref={confirmation} className="settings-discard-dialog" role="alertdialog" aria-modal="true" tabIndex={-1}
        aria-labelledby="settings-discard-title" aria-describedby="settings-discard-description" inert={suspended || undefined}>
        <h3 id="settings-discard-title">{message('title')}</h3>
        <p id="settings-discard-description">{message('description')}</p>
        <footer>
          <button type="button" data-autofocus onClick={keepEditing}>{message('keep')}</button>
          <button type="button" onClick={discard}>{message('discard')}</button>
        </footer>
      </section>
    </div>}
    </section>
  </div>, document.body);
}

function LocalizedSettingsView(props: SettingsDialogProps) {
  return <SettingsLocaleBoundary onClose={props.onClose}><SettingsDialog {...props} /></SettingsLocaleBoundary>;
}

export default LocalizedSettingsView;
