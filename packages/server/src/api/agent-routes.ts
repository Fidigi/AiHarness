import { Router, type Request, type Response } from 'express';
import {
  createExtensionHostSession,
  createProviderBranchSummarizer,
  processExtensionInput,
  isValidSessionId,
  readSideChat,
  resolveInstructionPrompt,
  SessionBranchCancelledError,
  type InputMessageBlock,
  copyCompactionResponse,
  type AgentEvent,
  type MessageContentBlock,
  type Session,
} from '@ai-harness/core';
import type { RuntimeServices } from '../runtime/services.js';
import type { CommandEvent } from '../runtime/command-runtime.js';
import { resolveAgentRunPolicy } from '../runtime/agent-run-policy.js';
import { resolveEffectiveConfiguration } from '../config/effective-configuration.js';
import { serializeSessionPage, sessionTranscriptNotices, visibleCustomText } from './session-pagination.js';
import { capturePackageCaller, requireCapability } from '../security/request-security.js';
import { SseChannel } from './sse-channel.js';
import { agentEventPolicy } from './agent-event-policy.js';
import { providerAdministration, providerOperation } from '../runtime/provider-administration.js';
import { sessionCopyRequest } from './session-copy-request.js';
import { captureSessionQuotes, previewSessionQuote, sessionQuoteSelections } from './session-quotes.js';
import { compactSession } from '../runtime/manual-compaction.js';
import { ManualCompactionInbox } from '../runtime/manual-compaction-queue.js';

function stringValue(value: unknown, name: string, options: { optional?: boolean; max?: number } = {}): string | undefined {
  if (value === undefined && options.optional) return undefined;
  if (typeof value !== 'string' || !value.trim() || value.length > (options.max ?? 100_000)) {
    throw Object.assign(new Error(`${name} invalide.`), { status: 400 });
  }
  return value.trim();
}

export function userBlocks(value: unknown): MessageContentBlock[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > 10) throw Object.assign(new Error('Blocs de message invalides.'), { status: 400 });
  let encodedBytes = 0;
  const blocks: MessageContentBlock[] = value.map(block => {
    if (!block || typeof block !== 'object' || Array.isArray(block)) {
      throw Object.assign(new Error('Bloc invalide.'), { status: 400 });
    }
    const input = block as Record<string, unknown>;
    if (input.type === 'text' && typeof input.text === 'string'
      && Buffer.byteLength(input.text) <= 100_000) {
      return { type: 'text', text: input.text };
    }
    if (input.type === 'image' && typeof input.url === 'string' && typeof input.mediaType === 'string'
      && /^image\/[A-Za-z0-9.+-]{1,100}$/.test(input.mediaType)) {
      const prefix = `data:${input.mediaType};base64,`;
      if (!input.url.startsWith(prefix)) throw Object.assign(new Error('Image invalide.'), { status: 400 });
      const encoded = input.url.slice(prefix.length);
      encodedBytes += Buffer.byteLength(input.url);
      if (!encoded || encodedBytes > 9_000_000) {
        throw Object.assign(new Error('Images trop volumineuses.'), { status: 413 });
      }
      if (encoded.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(encoded)) {
        throw Object.assign(new Error('Image invalide.'), { status: 400 });
      }
      const decoded = Buffer.from(encoded, 'base64');
      if (decoded.toString('base64') !== encoded || decoded.byteLength > 6_750_000) {
        throw Object.assign(new Error('Image invalide.'), { status: 400 });
      }
      const name = input.name === undefined ? undefined : input.name;
      if (name !== undefined && (typeof name !== 'string' || !name
        || Buffer.byteLength(name) > 500
        || /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f]/u.test(name))) {
        throw Object.assign(new Error('Nom d’image invalide.'), { status: 400 });
      }
      if (input.size !== undefined && (!Number.isSafeInteger(input.size) || (input.size as number) < 0
        || input.size !== decoded.byteLength)) {
        throw Object.assign(new Error('Taille d’image invalide.'), { status: 400 });
      }
      const dimension = (candidate: unknown): number | undefined => candidate === undefined
        ? undefined
        : Number.isSafeInteger(candidate) && (candidate as number) > 0 && (candidate as number) <= 100_000
          ? candidate as number
          : NaN;
      const width = dimension(input.width);
      const height = dimension(input.height);
      if (Number.isNaN(width) || Number.isNaN(height)) {
        throw Object.assign(new Error('Dimensions d’image invalides.'), { status: 400 });
      }
      return {
        type: 'image', mediaType: input.mediaType, url: input.url,
        ...(name ? { name } : {}),
        ...(input.size === undefined ? {} : { size: input.size as number }),
        ...(width === undefined ? {} : { width }),
        ...(height === undefined ? {} : { height }),
      };
    }
    throw Object.assign(new Error('Type de bloc utilisateur non autorisé.'), { status: 400 });
  });
  return blocks;
}

function integerValue(value: unknown, fallback: number, min: number, max: number): number {
  if (value === undefined) return fallback;
  if (typeof value === 'string' && !/^(?:0|[1-9]\d*)$/u.test(value)) {
    throw Object.assign(new Error('Invalid numeric parameter.'), { status: 400 });
  }
  const parsed = typeof value === 'string' ? Number(value) : value;
  if (!Number.isSafeInteger(parsed) || (parsed as number) < min || (parsed as number) > max) {
    throw Object.assign(new Error('Invalid numeric parameter.'), { status: 400 });
  }
  return parsed as number;
}

function initialSessionTitle(input: string): string {
  const normalized = input.replace(/\s+/g, ' ').replace(/^\s*[#>*`_-]+\s*/, '').trim();
  const title = normalized || 'New conversation';
  if (title.length <= 80) return title;
  return `${title.slice(0, 77).trimEnd()}…`;
}

const builtins = [
  ['auto-compact', 'Set automatic compaction: auto, on, or off'],
  ['compact', 'Compact conversation context'],
  ['clone', 'Clone this conversation'],
  ['copy', 'Copy the latest assistant response'],
  ['name', 'Rename this conversation'],
  ['mcp', 'Open MCP configuration, tools and OAuth status'],
  ['reload', 'Reload resources'],
  ['stats', 'Open session statistics'],
].map(([name, description]) => ({ name, description, source: 'builtin' }));
const unsafeArgumentText = /[\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069]/u;

export function createAgentRouter(servicesPromise: Promise<RuntimeServices>, readEpoch?: string): Router {
  const router = Router();
  const compactionInboxes = new WeakMap<Session, ManualCompactionInbox>();
  const operation = (handler: Parameters<typeof providerOperation>[1]) => providerOperation(servicesPromise, handler);

  router.get('/palette', async (request, response, next) => {
    try {
      const services = await servicesPromise;
      const cwd = typeof request.query.cwd === 'string' ? request.query.cwd : undefined;
      const projectId = typeof request.query.projectId === 'string' ? request.query.projectId : undefined;
      const [skillCatalog, pluginCatalog] = await Promise.all([
        services.skillCatalog.getCatalog({ cwd, projectId }).catch(() => undefined),
        services.pluginService.getCatalog({ cwd, projectId }).catch(() => undefined),
      ]);
      const sessionId=typeof request.query.sessionId==='string'?request.query.sessionId:undefined;
      const extensions = (await services.readWorkspaceCommands(cwd,projectId,sessionId)).map(command=>({...command,source:'extension'}));
      const skills = (skillCatalog?.skills ?? []).filter(skill => skill.modelInvocable).map(skill => ({
        name: skill.name,
        description: skill.description,
        source: 'skill',
      }));
      const prompts = (pluginCatalog?.packages ?? []).flatMap(pkg => pkg.resources
        .filter(resource => resource.kind === 'prompt')
        .map(resource => ({ name: resource.name, description: `Prompt from ${pkg.packageName ?? pkg.source}`, source: 'prompt' })));
      const seen = new Set<string>();
      // /mcp has explicit ownership routing; other builtins retain their existing precedence.
      const ownedNames = new Set(extensions.filter(command => command.name === 'mcp').map(command => command.name));
      response.json([...builtins.filter(command => !ownedNames.has(command.name)), ...extensions, ...prompts, ...skills].filter(item => {
        const key = `${item.source}:${item.name}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      }));
    } catch (error) {
      next(error);
    }
  });

  router.get('/palette/:source/:name', async (request, response, next) => {
    try {
      const services = await servicesPromise;
      const cwd = typeof request.query.cwd === 'string' ? request.query.cwd : undefined;
      const projectId = typeof request.query.projectId === 'string' ? request.query.projectId : undefined;
      if (request.params.source === 'skill') {
        const skill = await services.skillCatalog.resolveModelInvocableSkill(request.params.name, { cwd, projectId });
        if (!skill) {
          response.status(404).json({ error: 'Skill not found or not enabled.' });
          return;
        }
        response.json({ content: `Follow the Agent Skill “${skill.name}” below.\n\n${skill.instructions}`, source: skill.filePath });
        return;
      }
      if (request.params.source === 'prompt') {
        const prompt = await services.pluginService.resolvePrompt(request.params.name, { cwd, projectId });
        if (!prompt) {
          response.status(404).json({ error: 'Prompt not found.' });
          return;
        }
        response.json(prompt);
        return;
      }
      response.status(400).json({ error: 'Unsupported palette resource.' });
    } catch (error) { next(error); }
  });

  router.post('/reload', requireCapability('packages'), operation(async (request, response, next) => {
    try {
      const services = await servicesPromise;
      const cwd = stringValue(request.body?.cwd, 'cwd', { optional: true, max: 4_096 });
      const projectId = stringValue(request.body?.projectId, 'projectId', { optional: true, max: 500 });
      const result = await services.reloadResources({ cwd, projectId });
      // The runtime owns interaction retirement: a committed generation revokes
      // it, as does clearing old handlers after a failed workspace replacement.
      response.json(result);
    } catch (error) {
      next(error);
    }
  }));

  router.post('/sessions/:sessionId/interactions/:requestId', async (request, response, next) => {
    try {
      const services = await servicesPromise;
      const encoded = JSON.stringify(request.body?.value ?? null);
      if (encoded.length > 200_000) {
        response.status(413).json({ error: 'Extension interaction response is too large.' });
        return;
      }
      response.json(services.agentRuntime.respondToInteraction(
        request.params.sessionId,
        request.params.requestId,
        { cancelled: request.body?.cancelled === true, value: request.body?.value },
      ));
    } catch (error) {
      next(error);
    }
  });

  router.get('/sessions/:sessionId/components/:componentId/module', async (request, response, next) => {
    try {
      const cwd = stringValue(request.query.cwd, 'cwd', { max: 4_096 });
      const services = await servicesPromise;
      if (!cwd) { response.sendStatus(400); return; }
      const { source, current } = await services.agentRuntime.readWebComponent(request.params.sessionId, request.params.componentId, cwd);
      if (!current() || services.redactText(source) !== source) { response.sendStatus(404); return; }
      response.set('Cache-Control', 'no-store').set('X-Content-Type-Options', 'nosniff').json({ source });
    } catch (error) { next(error); }
  });

  router.post('/sessions/:sessionId/components/:componentId/input', async (request, response, next) => {
    try {
      const body = request.body;
      if (!body || typeof body !== 'object' || Array.isArray(body) || !Number.isSafeInteger(body.revision) || body.revision < 0
        || Object.keys(body).some(key => !['revision', 'data', 'keys', 'cancelled', 'columns', 'rows', 'webMessage'].includes(key))
        || body.cancelled !== undefined && typeof body.cancelled !== 'boolean') throw Object.assign(new Error('Invalid component input.'), { status: 400 });
      const services = await servicesPromise;
      response.json(await services.agentRuntime.inputTerminalComponent(request.params.sessionId, request.params.componentId, body));
    } catch (error) { next(error); }
  });

  router.post('/sessions/:sessionId/command-completion/:name', async (request, response, next) => {
    const caller = sessionCopyRequest(request, response);
    const completed = new AbortController();
    try {
      const { sessionId, name } = request.params;
      const { cwd, completionId, text, cursor } = request.body ?? {};
      if (typeof cwd !== 'string' || typeof completionId !== 'string' || completionId.length !== 36
        || typeof text !== 'string' || Buffer.byteLength(text) > 65_536 || unsafeArgumentText.test(text)
        || !Number.isSafeInteger(cursor) || cursor < 0 || cursor > text.length) {
        response.status(400).json({ error: 'Invalid command completion.' });
        return;
      }
      const services = await servicesPromise;
      const { sessionManager, agentRuntime } = services;
      const session = sessionManager.get(sessionId);
      if (!session || session.cwd !== cwd || readSideChat(session) !== undefined || session.metadata?.subagent === true
        || services.isSessionExtensionDormant?.(session)) { response.status(204).end(); return; }
      const registry = agentRuntime.getSessionExtensionRegistry(sessionId);
      const entry = registry.captureCommand(name);
      const registration = entry?.argumentCompletion;
      const workspace = session.workspaceId;
      const isolated = registry !== services.extensionRegistry;
      const lease = isolated ? agentRuntime.captureSessionExtensionLease(session, registry)
        : entry?.projectCwd ? services.captureExtensionWorkspace(cwd, workspace) : undefined;
      if (!entry || !registration || registration.id !== completionId || services.redactText(text) !== text
        || name !== 'mcp' && builtins.some(command => command.name === name.toLowerCase())
        || entry.projectCwd && entry.projectCwd !== cwd || (isolated || entry.projectCwd) && !lease) {
        response.status(204).end(); return;
      }
      const signal = AbortSignal.any([caller.signal, registration.signal, completed.signal, AbortSignal.timeout(3_000), ...(lease ? [lease] : [])]);
      const sameTree = agentRuntime.captureTreeEpoch(session);
      const current = () => !signal.aborted && sameTree() && sessionManager.get(sessionId) === session
        && session.cwd === cwd && session.workspaceId === workspace && !services.isSessionExtensionDormant?.(session)
        && agentRuntime.getSessionExtensionRegistry(sessionId) === registry && registry.getCommand(name) === entry.command;
      const authorize = async () => current() && await services.workspaceManager.resolve(cwd, {kind:'directory'}) === cwd
        && await services.trustManager.isTrusted(cwd) && current();
      const withdrawn = new Promise<undefined>(resolve => signal.addEventListener('abort', () => resolve(undefined), {once:true}));
      const insertion = await Promise.race([withdrawn, (async () => {
        if (!await authorize() || !current()) return;
        const { complete } = registration;
        const value = await complete(Object.freeze({text,cursor,sessionId,cwd,signal}));
        if (typeof value !== 'string' || !value || Buffer.byteLength(value) > 4096 || unsafeArgumentText.test(value)
          || Buffer.byteLength(text) + Buffer.byteLength(value) > 65_536 || !await authorize()) return;
        const next = text.slice(0,cursor) + value + text.slice(cursor);
        return services.redactText(next) === next ? value : undefined;
      })().catch(() => undefined)]);
      if (!response.destroyed) {
        if (insertion && current()) response.json({ insertion });
        else response.status(204).end();
      }
    } catch (error) { next(error); }
    finally { completed.abort(); caller.dispose(); }
  });

  router.post('/sessions/:sessionId/commands/:name', async (request, response, next) => {
    const controller = new AbortController();
    const disconnected = () => { if (!response.writableEnded) controller.abort(); };
    response.once('close', disconnected);
    const reloadCaller=request.body?.acceptSessionReload===true?capturePackageCaller(request):undefined;
    let projectLease:AbortSignal|undefined, releaseActivity: (() => void) | undefined;
    const retireProjectCommand=()=>controller.abort();
    try {
      const services = await servicesPromise;
      // Bind before session/trust awaits: an old command cannot inherit a later generation.
      const requestInteraction = services.agentRuntime.createExtensionInteractionRequester(request.params.sessionId);
      const requestTerminalComponent = services.agentRuntime.createTerminalComponentRequester(request.params.sessionId, controller.signal);
      const openWebPanel = services.agentRuntime.createWebPanelRequester(request.params.sessionId, controller.signal);
      const intentSource = services.sessionManager.get(request.params.sessionId);
      if (intentSource) {
        if (services.isSessionExtensionDormant?.(intentSource)) {
          response.status(409).json({ code: 'SESSION_EXTENSIONS_INACTIVE', error: 'Send a prompt to resume the session extensions.' }); return;
        }
      }
      const registry = services.agentRuntime.getSessionExtensionRegistry(request.params.sessionId);
      const isolated = registry !== services.extensionRegistry;
      const ownsRegistry = () => services.agentRuntime.getSessionExtensionRegistry(request.params.sessionId) === registry;
      const bindHostControl = services.agentRuntime.captureHostControl(controller.signal, intentSource, true);
      const registration = registry.captureCommand(request.params.name);
      const intentOwner=registration?.command, projectCwd=registration?.projectCwd;
      const sameTree=intentSource && services.agentRuntime.captureTreeEpoch(intentSource);
      const intentCwd = intentSource?.cwd, intentWorkspace = intentSource?.workspaceId;
      if(!isolated && projectCwd && projectCwd===intentCwd){
        projectLease=services.captureExtensionWorkspace(projectCwd,intentWorkspace);
        projectLease?.addEventListener('abort',retireProjectCommand,{once:true});
      }
      const allowCreate=request.body?.acceptViewCreate===true && request.body?.acceptViewSwitch===true;
      const allowTree=request.body?.acceptTreeNavigation===true, allowCompact=request.body?.acceptCommandCompaction===true;
      const reload=reloadCaller && services.reloadSessionExtensions;
      const sourceLeaf=intentSource?.activeLeafId, sourceRun=allowCreate||allowTree||allowCompact||reload?services.agentRuntime.getSessionRun(request.params.sessionId)?.id:undefined;
      const execute = async (): Promise<void> => {
        const session = services.sessionManager.get(request.params.sessionId)
          ?? await services.sessionManager.loadFromStore(request.params.sessionId);
        if (!session) {
          response.status(404).json({ error: 'Session not found' });
          return;
        }
        if (readSideChat(session) !== undefined) { response.status(409).json({ code: 'SIDE_CHAT_UNAVAILABLE', error: 'Side chat cannot execute extension commands.' }); return; }
        const command = intentOwner;
        if (!command) {
          response.status(404).json({ error: 'Extension command not found' });
          return;
        }
        const rawArgs = typeof request.body?.args === 'string' ? request.body.args.slice(0, 100_000) : '';
        const args = services.redactText(rawArgs);
        const effective = resolveEffectiveConfiguration(services, {
          projectId: session.workspaceId, sessionId: session.id, session,
        });
        const providerName = services.redactText(
          effective.values.provider ?? String(session.providerConfig?.type ?? 'mock'),
        );
        const provider=services.resolveProvider(providerName,registry), summaryEnabled=allowTree && request.body?.acceptTreeSummary===true;
        const lease=(summaryEnabled || allowCompact) && provider ? registry.captureProviderLease(provider) : undefined;
        const compactHost=allowCompact && provider && services.createDirectChatHost?.(provider,providerName,session.id);
        const current = () => sameTree?.()===true && !controller.signal.aborted && command === intentOwner && session === intentSource
          && services.sessionManager.get(session.id) === session && session.cwd === intentCwd && session.workspaceId === intentWorkspace
          && ownsRegistry() && registry.getCommand(request.params.name) === command;
        let draftText: string | undefined, title: string | undefined;
        const hostControl = bindHostControl(session.id);
        const cwd=session.cwd,workspaceId=session.workspaceId;
        const canonical = cwd && (isolated || projectLease)
          ? await services.workspaceManager.resolve(cwd,{kind:'directory'}).catch(()=>undefined)
          : undefined;
        const projectTrusted = cwd ? await services.trustManager.isTrusted(cwd) : false;
        if((isolated || projectCwd) && (!projectTrusted || !cwd || canonical!==cwd
          || projectCwd && (projectCwd!==cwd || !isolated && (!projectLease || projectLease.aborted)))){
          if(!response.destroyed)response.status(409).json({error:'Extension command workspace changed.',code:'EXTENSION_COMMAND_CHANGED'});
          return;
        }
        if(controller.signal.aborted)return;
        if(!ownsRegistry() || registry.getCommand(request.params.name)!==command || services.sessionManager.get(session.id)!==session
          || (intentSource && (session!==intentSource || cwd!==intentCwd || workspaceId!==intentWorkspace)) || session.cwd!==cwd || session.workspaceId!==workspaceId){
          response.status(409).json({error:'Extension command context changed.',code:'EXTENSION_COMMAND_CHANGED'});
          return;
        }
        releaseActivity = services.retainSessionActivity?.(session);
        const viewEligible = !!intentCwd && !!hostControl && projectTrusted && current();
        const acceptsIntent = request.body?.acceptDraftText === true && viewEligible;
        const acceptsPaste = request.body?.acceptEditorPaste === true && viewEligible;
        let insert=false;
        const acceptsTitle = request.body?.acceptViewTitle === true && viewEligible;
        // A view switch is a request-local intent, never a Server-wide active session.
        let target: Session | undefined, forkText:string|undefined;
        const safeDraft=(text:string)=>Buffer.byteLength(text)<=65_536 && !/[\x00-\x08\x0b-\x1f\x7f-\x9f]/.test(text);
        let creationAttempted=false, pendingReload:Promise<boolean>|undefined;
        const creationCurrent=()=>current() && session.metadata?.subagent!==true && session.activeLeafId===sourceLeaf
          && services.agentRuntime.getSessionRun(session.id)?.id===sourceRun
          && !session.commands?.some(row=>row.status==='running'||row.status==='queued');
        const targetCurrent = (candidate:Session) => (creationAttempted ? creationCurrent() : current()) && session.metadata?.subagent!==true && candidate.metadata?.subagent!==true
          && candidate!==session && candidate.cwd===intentCwd
          && candidate.workspaceId===intentWorkspace && services.sessionManager.get(candidate.id)===candidate;
        const idle = async (signal:AbortSignal) => {
          const result=await hostControl?.activity?.read({signal});
          return result?.status==='accepted' && result.state.idle && !signal.aborted && current();
        };
        const acceptsView=request.body?.acceptViewSwitch===true, acceptsWait=request.body?.acceptIdleWait===true;
        const viewSession = (acceptsView||acceptsWait||allowTree||allowCompact||reload) && session.metadata?.subagent!==true && projectTrusted && hostControl?.activity && intentCwd && current()
          ? createExtensionHostSession({scope:hostControl.scope,signal:controller.signal,
              authorize:async(_scope,signal)=>current() && (await hostControl.activity!.read({signal})).status==='accepted' && current(),
              ...(acceptsWait?{capturePending:()=>services.agentRuntime.capturePendingAgentWork(session.id)}:{}),
              apply:async(action,_scope,signal,commit)=>{
                if(!await idle(signal)||target||creationAttempted||signal.aborted||!current())return undefined;
                if(action.kind==='reload'){
                  if(!reload || !reloadCaller?.current() || !creationCurrent())return undefined;
                  creationAttempted=true;
                  pendingReload=reload(session,signal,()=>reloadCaller.current()&&creationCurrent(),commit);
                  return await pendingReload?session.id:undefined;
                }
                if(action.kind==='compact'){
                  if(!compactHost || !provider || !lease || !creationCurrent())return undefined;
                  creationAttempted=true;
                  const compactModel=effective.values.model??provider.getConfiguredModel();
                  const selected=()=>{
                    lease();
                    const fresh=resolveEffectiveConfiguration(services,{projectId:session.workspaceId,sessionId:session.id,session});
                    return !signal.aborted && creationCurrent() && services.resolveProvider(providerName,registry)===provider
                      && (fresh.values.model??provider.getConfiguredModel())===compactModel
                      && (fresh.values.provider??session.providerConfig?.type??'mock')===providerName;
                  };
                  const authorize=async()=>selected() && await compactHost.authorize() && selected();
                  await compactSession(services,session,signal,()=>({provider,providerName,model:compactModel,instruction:action.instructions}),{
                    transport:{...compactHost,authorize},authorize,commit:()=>{if(!selected())throw Error('Command compaction unavailable.');commit();},
                  });
                  return session.id;
                }
                if(action.kind==='navigate'){
                  if(!allowTree || !creationCurrent())return undefined;
                  creationAttempted=true;
                  const authorized=async()=>creationCurrent() && await idle(signal) && creationCurrent();
                  if(!action.summarize)return await services.agentRuntime.navigateHostTree(session,action.entryId,signal,authorized,commit)?session.id:undefined;
                  if(!summaryEnabled || !provider || !lease)return undefined;
                  const host=services.createDirectChatHost?.(provider,providerName,session.id);
                  if(!host)return undefined;
                  const selected=()=>{
                    lease();const config=resolveEffectiveConfiguration(services,{projectId:session.workspaceId,sessionId:session.id,session});
                    return creationCurrent() && services.resolveProvider(providerName,registry)===provider && config.values.model===effective.values.model
                      && (config.values.provider??session.providerConfig?.type??'mock')===providerName;
                  };
                  // The physical summary owns the runtime reservation; test scope, not idle against itself.
                  const authorize=async()=>!signal.aborted && selected() && await host.authorize() && !signal.aborted && selected();
                  const summaryModel=effective.values.model??provider.getConfiguredModel();
                  const summary=createProviderBranchSummarizer(provider,summaryModel,async(messages,options)=>{
                    if(!await authorize() || options?.signal?.aborted)throw Error('Branch summary unavailable.');
                    const raw=await registry.chat(provider,services.redactJson(messages),{...options,maxRetries:0},name=>services.resolveProvider(name,registry),{...host,authorize});
                    const response=services.redactJson(copyCompactionResponse(raw));
                    if(response.usage)services.recordUsage(response.provider??providerName,response.model??summaryModel,response.usage);
                    return response;
                  },session.id);
                  if(!await authorize())return undefined;
                  return await services.agentRuntime.navigateHostTree(session,action.entryId,signal,authorize,()=>{
                    if(!selected())throw Error('Branch summary unavailable.');commit();
                  },{...summary,
                    customInstructions:action.instructions && services.redactText(action.instructions),reserveTokens:(services.agentSettings.cwd===intentCwd?services.agentSettings.settings:services.agentSettings.globalSettings).branchSummary?.reserveTokens})?session.id:undefined;
                }
                if(!acceptsView)return undefined;
                if(action.kind==='switch'){
                  const candidate=services.sessionManager.get(action.sessionId);
                  if(!candidate||!targetCurrent(candidate))return undefined;
                  commit();target=candidate;return candidate.id;
                }
                if(!allowCreate || (action.kind!=='new' && action.kind!=='clone' && action.kind!=='fork'))return undefined;
                creationAttempted=true;
                const guard={signal,current:creationCurrent,authorize:async()=>creationCurrent() && await idle(signal) && creationCurrent()};
                if(!creationCurrent())return undefined;
                let candidate:Session|null;
                if(action.kind==='new')candidate=await services.sessionManager.create({cwd:intentCwd,workspaceId:intentWorkspace},guard);
                else if(action.kind==='clone')candidate=await services.sessionManager.cloneSession(session.id,undefined,undefined,{signal},guard);
                else if(!acceptsIntent)return undefined;
                else candidate=await services.sessionManager.forkSessionAtEntry(session.id,action.entryId,undefined,{before:true,signal},{...guard,acceptText:text=>{
                  if(!safeDraft(text))return false;
                  forkText=services.redactText(text);return safeDraft(forkText);
                }});
                if(!candidate || signal.aborted || !targetCurrent(candidate) || !await idle(signal) || !targetCurrent(candidate))return undefined;
                commit();target=candidate;return forkText===undefined?candidate.id:{sessionId:candidate.id,text:forkText};
              }}) : undefined;
        const output = await command.handler(args, {
          sessionManager: services.sessionManager,
          currentSessionId: session.id,
          providerName,
          provider,
          toolPreset: effective.values.toolPreset,
          cwd: session.cwd,
          workspaceId: session.workspaceId,
          projectTrusted,
          notify: (message, level = 'info') => services.agentRuntime.publishSessionEvent(
            session.id, 'notice', { message, level },
          ),
          requestInteraction,
          requestTerminalComponent,
          openWebPanel,
          hostControl:sameTree?.()===false?undefined:viewSession?{...hostControl!,session:viewSession}:hostControl,
        }, acceptsIntent ? text => { if (current()) {draftText = text;insert=false;} } : undefined,
        acceptsTitle ? {setTitle:text=>{if(current())title=text;}} : undefined,
        acceptsPaste ? chunk=>{
          if(!current() || !chunk)return;
          const combined=(draftText??'')+chunk;
          if(!safeDraft(combined))return;
          if(draftText===undefined)insert=true;
          draftText=combined;
        } : undefined);
        if (response.destroyed) return;
        // A self-reload retires the command owner; its cancelled handle is not the host's commit receipt.
        const reloaded=await pendingReload;
        const destination:Session|undefined=target;
        const canSwitch=destination && targetCurrent(destination) && await idle(controller.signal) && targetCurrent(destination);
        const restore=canSwitch && forkText!==undefined ? services.redactText(forkText) : undefined;
        const switchView=canSwitch && (restore===undefined || safeDraft(restore));
        // Never fall back to an earlier draft if a staged switch loses its owner/target.
        const publish = !destination && !creationAttempted && (draftText !== undefined || title !== undefined) && intentCwd && current()
          && await services.workspaceManager.resolve(intentCwd,{kind:'directory'}) === intentCwd
          && await services.trustManager.isTrusted(intentCwd) && current();
        const text = publish && draftText!==undefined ? services.redactText(draftText) : undefined;
        const viewTitle = publish && title!==undefined ? services.redactText(title) : undefined;
        response.json({
          ...(reloaded && !controller.signal.aborted && reloadCaller?.current() && services.sessionManager.get(session.id)===session
            && session.cwd===intentCwd && session.workspaceId===intentWorkspace ? {extensionsReloaded:true} : {}),
          ...(viewTitle && Buffer.byteLength(viewTitle)<=1024 ? {titleIntent:{sessionId:session.id,cwd:intentCwd,text:viewTitle}} : {}),
          ...(switchView ? {viewSwitch:{sessionId:session.id,cwd:intentCwd,targetId:destination.id,...(restore!==undefined?{text:restore}:{})}} : {}),
          ...(!switchView && text !== undefined && Buffer.byteLength(text)<=65_536 ? {draftIntent:{sessionId:session.id,cwd:intentCwd,text,...(insert?{kind:'paste'}:{})}} : {}),
          output: typeof output === 'string' ? services.redactText(output.slice(0, 200_000)) : '',
        });
        };
      const administration = providerAdministration(services);
      if (administration) await administration.withOperation(execute);
      else await execute();
    } catch (error) {
      next(error);
    } finally {
      releaseActivity?.();
      projectLease?.removeEventListener('abort',retireProjectCommand);
      controller.abort(); response.off('close', disconnected);
    }
  });

  router.get('/sessions/:sessionId/extensions', async (request, response, next) => {
    try {
      const services = await servicesPromise;
      const session = services.sessionManager.get(request.params.sessionId)
        ?? await services.sessionManager.loadFromStore(request.params.sessionId);
      if (!session) {
        response.status(404).json({ error: 'Session not found' });
        return;
      }
      const read=services.agentRuntime.captureWidgetRead(session.id),cwd=session.cwd;
      response.json(read && cwd && await services.workspaceManager.resolve(cwd,{kind:'directory'}).catch(()=>undefined)===cwd && await services.trustManager.isTrusted(cwd)?read():[]);
    } catch (error) {
      next(error);
    }
  });

  router.get('/sessions/:sessionId/capabilities', async (request, response, next) => {
    try {
      const services = await servicesPromise;
      const session = services.sessionManager.get(request.params.sessionId)
        ?? await services.sessionManager.loadFromStore(request.params.sessionId);
      if (!session) {
        response.status(404).json({ error: 'Session not found' });
        return;
      }
      const effective = resolveEffectiveConfiguration(services, {
        projectId: session.workspaceId,
        sessionId: session.id,
        session,
      });
      const cwd = session.cwd, leafId = session.activeLeafId, workspaceId = session.workspaceId;
      if (cwd && await services.workspaceManager.resolve(cwd, { kind: 'directory' }).catch(() => undefined) !== cwd) {
        response.status(403).json({ error: 'Workspace unavailable for prompt inspection.' });
        return;
      }
      const projectTrusted = !!cwd && await services.trustManager.isTrusted(cwd);
      const instructions = cwd ? await resolveInstructionPrompt({ cwd, agentDir: services.agentSettings.agentDir,
        agentDirTrusted: true, projectTrusted, systemPromptText: effective.values.systemPrompt }) : undefined;
      if (services.sessionManager.get(session.id) !== session || session.cwd !== cwd
        || session.workspaceId !== workspaceId || session.activeLeafId !== leafId
        || (!!cwd && await services.trustManager.isTrusted(cwd)) !== projectTrusted) {
        response.status(409).json({ error: 'Prompt inspection changed; read again.' });
        return;
      }
      const loadout = services.sessionManager.getSessionLoadout(session.id);
      response.json({
        systemPrompt: services.redactText(effective.values.systemPrompt ?? ''),
        promptInspection: {
          sessionId: session.id,
          observedAt: new Date().toISOString(),
          configured: services.redactText(effective.values.systemPrompt ?? ''),
          resolvedPreview: services.redactText(instructions?.systemPrompt ?? ''),
          ...(loadout ? { historical: { stage: 'post-hook-pre-dispatch', branchLeafId: leafId ?? null,
            provider: services.redactText(loadout.provider), model: loadout.model === null ? null : services.redactText(loadout.model),
            systemPrompt: services.redactText(loadout.systemPrompt) } } : {}),
        },
        toolPreset: effective.values.toolPreset ?? 'default',
        tools: services.agentRuntime.getTools(
          effective.values.toolPreset,
          effective.values.enabledTools,
          undefined,
          session.id,
        ).filter(tool => tool.name !== 'powershell' || effective.values.powershellEnabled === true).map(tool => ({
          name: tool.name,
          description: tool.description,
          parameters: tool.parameters ?? { type: 'object', properties: {} },
          extensionId: tool.extensionId,
        })),
      });
    } catch (error) {
      next(error);
    }
  });

  router.get('/running', async (_request, response, next) => {
    try {
      const { agentRuntime } = await servicesPromise;
      response.json(agentRuntime.listRunning().map(run => ({ ...run, readEpoch })));
    } catch (error) {
      next(error);
    }
  });

  const checkSessionReload=(services:RuntimeServices,id:string)=>{
    if(services.isSessionExtensionReloading?.(id))throw Object.assign(new Error('Session extension reload already in progress.'),
      {status:409,code:'SESSION_EXTENSION_RELOAD_BUSY'});
  };

  router.get('/sessions/:sessionId/history', requireCapability('chat'), operation(async (request, response, next) => {
    try {
      const { sessionManager, redactJson } = await servicesPromise;
      const session = sessionManager.get(request.params.sessionId) ?? await sessionManager.loadFromStore(request.params.sessionId);
      if (!session || readSideChat(session) !== undefined || session.metadata?.subagent === true) {
        response.status(404).json({ error: 'Session history not found.' }); return;
      }
      const query = (stringValue(request.query.q || undefined, 'q', { optional: true, max: 256 }) ?? '').toLowerCase();
      const branchView = request.query.view === 'branches';
      const leaf = session.activeLeafId;
      const entries = await sessionManager.getNavigationEntries(session.id);
      if (branchView && (sessionManager.get(session.id) !== session || session.activeLeafId !== leaf)) {
        response.status(409).json({ code: 'SESSION_BRANCH_CHANGED', error: 'The current branch changed.' }); return;
      }
      const active = new Set<string>();
      let position: 'root' | 'message' | 'other' = leaf ? 'other' : 'root';
      if (branchView && leaf) {
        const byId = new Map(entries.map(row => [row.entry.id, row]));
        const current = byId.get(leaf)?.entry;
        if (current?.type === 'message' && (current.role === 'user' || current.role === 'assistant')) position = 'message';
        for (let cursor: string | undefined = leaf; cursor && !active.has(cursor); cursor = byId.get(cursor)?.parentId) active.add(cursor);
      }
      const rows = [];
      for (const { entry } of entries.reverse()) {
        if (entry.type !== 'message' || entry.role !== 'user' && entry.role !== 'assistant') continue;
        const text = redactJson(entry.content);
        if (query && !text.toLowerCase().includes(query)) continue;
        rows.push({ id: entry.id, role: entry.role, text: text.slice(0, 240),
          ...(branchView && { active: active.has(entry.id) }) });
        if (rows.length === 120) break;
      }
      response.json(branchView ? { rows, position, leaf: leaf ?? null } : rows);
    } catch (error) { next(error); }
  }));

  router.post('/sessions/:sessionId/history', requireCapability('chat'), operation(async (request, response, next) => {
    const lifetime = sessionCopyRequest(request, response);
    try {
      const { sessionManager, agentRuntime, workspaceManager, trustManager, isSessionExtensionReloading } = await servicesPromise;
      const body = request.body;
      const entryId = stringValue(body?.entryId, 'entryId', { max: 256 })!;
      const cwd = stringValue(body?.cwd, 'cwd', { max: 4096 })!;
      const leaf = body?.expectedActiveLeafId === null ? null : stringValue(body?.expectedActiveLeafId, 'expectedActiveLeafId', { max: 256 });
      if (body.beforeUser !== undefined && body.beforeUser !== true) { response.sendStatus(400); return; }
      const session = sessionManager.get(request.params.sessionId) ?? await sessionManager.loadFromStore(request.params.sessionId);
      if (!session || readSideChat(session) !== undefined || session.metadata?.subagent === true) {
        response.status(404).json({ error: 'Session history not found.' }); return;
      }
      const workspace = session.workspaceId, sameTree = agentRuntime.captureTreeEpoch(session);
      const registry = agentRuntime.getSessionExtensionRegistry(session.id);
      const hostControl = agentRuntime.captureHostControl(lifetime.signal, session);
      const current = () => !lifetime.signal.aborted && sameTree() && sessionManager.get(session.id) === session
        && session.cwd === cwd && session.workspaceId === workspace && (session.activeLeafId ?? null) === leaf
        && agentRuntime.getSessionExtensionRegistry(session.id) === registry
        && !isSessionExtensionReloading?.(session.id);
      const fail = () => Object.assign(new Error('The conversation is busy or its branch changed.'), { status: 409, code: 'SESSION_BRANCH_CHANGED' });
      const authorize = async () => current() && await workspaceManager.resolve(cwd, { kind: 'directory' }) === cwd
        && await trustManager.isTrusted(cwd) && current();
      if (!current()) throw fail();
      if (agentRuntime.capturePendingAgentWork(session.id) || session.commands?.some(row => row.status === 'queued' || row.status === 'running')) {
        throw Object.assign(new Error('The conversation is busy.'), { status: 409, code: 'SESSION_BUSY' });
      }
      if (body.beforeUser && !(await sessionManager.getActiveBranchEntries(session.id)).some(entry => entry.id === entryId
        && entry.type === 'message' && entry.role === 'user')) throw fail();
      if (!await authorize()) throw fail();
      if (!hostControl(session.id)) throw fail();
      if (!await agentRuntime.navigateHostTree(session, entryId, lifetime.signal, authorize, () => {
        if (!current()) throw fail();
      }, undefined, body.beforeUser)) throw fail();
      if (!lifetime.signal.aborted) response.json({ session: serializeSessionPage(session, { limit: 80 }),
        treeRevision: agentRuntime.sessionTreeRevision(session) });
    } catch (error) {
      if (lifetime.signal.aborted) return;
      if (error instanceof SessionBranchCancelledError) {
        response.status(409).json({ code: error.code, error: error.message }); return;
      }
      next(error);
    } finally { lifetime.dispose(); }
  }));

  router.get('/session-quotes/:sessionId', requireCapability('sessions'), requireCapability('workspace:read'), operation(async (request, response, next) => {
    try {
      const services = await servicesPromise;
      if (!isValidSessionId(request.params.sessionId)) throw Object.assign(new Error('Invalid conversation ID.'), { status: 400 });
      const cwd = await services.workspaceManager.resolve(stringValue(request.query.cwd, 'cwd', { max: 4096 })!, { kind: 'directory' });
      if (!await services.trustManager.isTrusted(cwd)) throw Object.assign(new Error('Checkout is not trusted.'), { status: 409 });
      const workspace = await services.workspaceManager.describe(cwd, true);
      const sourceCwd = stringValue(request.query.sourceCwd, 'sourceCwd', { optional: true, max: 4096 });
      const quote = await previewSessionQuote(services, request.params.sessionId, cwd, workspace.id, sourceCwd);
      await quote.check();
      response.setHeader('Cache-Control', 'no-store');
      response.json(quote.preview);
    } catch (error) { next(error); }
  }));

  router.post('/runs', operation(async (request: Request, response: Response, next): Promise<void> => {
    let releaseActivity: (() => void) | undefined, releaseCheckout: (() => void) | undefined;
    const lifetime = sessionCopyRequest(request, response);
    const current = (): void => lifetime.signal.throwIfAborted();
    try {
      const services = await servicesPromise;
      current();
      const body = request.body as Record<string, unknown>;
      let input = stringValue(body.input, 'input')!;
      let blocks = userBlocks(body.blocks);
      const selections = sessionQuoteSelections(body.sessionQuotes);
      let session: Session | undefined;
      if (typeof body.sessionId === 'string') {
        session = services.sessionManager.get(body.sessionId)
          ?? await services.sessionManager.loadFromStore(body.sessionId)
          ?? undefined;
        if (!session) {
          response.status(404).json({ error: 'Session not found' });
          return;
        }
      }
      const expectedActiveLeafId = body.expectedActiveLeafId === null ? null
        : stringValue(body.expectedActiveLeafId, 'expectedActiveLeafId', { optional: true, max: 256 });
      const expectedTreeRevision = stringValue(body.expectedTreeRevision, 'expectedTreeRevision', { optional: expectedActiveLeafId === undefined, max: 64 });
      const sameTree = session && expectedActiveLeafId !== undefined ? services.agentRuntime.captureTreeEpoch(session) : undefined;
      const checkBranch = () => {
        if (expectedActiveLeafId === undefined) return;
        if (!session || !sameTree?.() || (session.activeLeafId ?? null) !== expectedActiveLeafId
          || services.agentRuntime.sessionTreeRevision(session) !== expectedTreeRevision) {
          throw Object.assign(new Error('The conversation branch changed before sending.'), { status: 409, code: 'SESSION_BRANCH_CHANGED' });
        }
        if (services.agentRuntime.capturePendingAgentWork(session.id) || session.commands?.some(row => row.status === 'queued' || row.status === 'running')) {
          throw Object.assign(new Error('The conversation is busy.'), { status: 409, code: 'SESSION_BUSY' });
        }
      };
      checkBranch();
      if (session) checkSessionReload(services,session.id);
      const cwdInput = typeof body.cwd === 'string'
        ? body.cwd
        : session?.cwd ?? await services.workspaceManager.getDefaultCwd();
      const cwd = await services.workspaceManager.resolve(cwdInput, { kind: 'directory' });
      if (session?.cwd && session.cwd !== cwd) { response.status(409).json({ error: 'La session appartient à un autre workspace.' }); return; }
      releaseCheckout = services.workspaceManager.retainCheckoutUse(cwd);
      const trusted = await services.trustManager.isTrusted(cwd);
      const workspace = await services.workspaceManager.describe(cwd, trusted);
      if (!trusted) {
        throw Object.assign(new Error('Le workspace doit être approuvé avant de lancer un agent.'), {
          status: 409,
          code: 'PROJECT_TRUST_REQUIRED',
        });
      }
      current();
      const requestedProvider = stringValue(body.provider, 'provider', { optional: true, max: 100 });
      const requestedModel = stringValue(body.model, 'model', { optional: true, max: 500 });
      const requestedThinking = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'].includes(String(body.thinking))
        ? body.thinking as Session['thinking']
        : undefined;
      const requestedToolPreset = ['configured', 'chat-only', 'read-only', 'default', 'full'].includes(String(body.toolPreset))
        ? body.toolPreset as Session['toolPreset']
        : undefined;
      const requestedAutoCompaction = typeof body.autoCompaction === 'boolean' ? body.autoCompaction : undefined;
      const overrideKeys = new Set(
        Array.isArray(body.settingOverrides)
          ? body.settingOverrides.filter((key): key is string => ['model', 'thinking', 'toolPreset', 'autoCompaction'].includes(String(key)))
          : [
              ...(requestedModel !== undefined ? ['model'] : []),
              ...(requestedThinking !== undefined ? ['thinking'] : []),
              ...(requestedToolPreset !== undefined ? ['toolPreset'] : []),
              ...(requestedAutoCompaction !== undefined ? ['autoCompaction'] : []),
            ],
      );
      const explicitOverrideProtocol = Array.isArray(body.settingOverrides);
      if (selections.length && (expectedActiveLeafId !== undefined || session && (readSideChat(session) !== undefined
        || session.metadata?.subagent === true || session.workspaceId !== workspace.id || selections.some(row => row.sessionId === session!.id)))) {
        throw Object.assign(new Error('Use conversation quotes in a separate foreground conversation.'), { status: 409 });
      }
      const quotes = selections.length ? await captureSessionQuotes(services, selections, cwd, workspace.id) : undefined;
      if (quotes && Buffer.byteLength(input + quotes.suffix) > 100_000) {
        throw Object.assign(new Error('Message and conversation quotes exceed the input budget.'), { status: 413 });
      }
      current(); checkBranch();
      if (session) {
        checkSessionReload(services, session.id);
        if (session.cwd === cwd && session.workspaceId === workspace.id) releaseActivity = services.retainSessionActivity?.(session);
        if (services.isSessionExtensionDormant?.(session)) {
          const source = session;
          const live = () => !lifetime.signal.aborted && services.sessionManager.get(source.id) === source
            && source.cwd === cwd && source.workspaceId === workspace.id && (!sameTree || sameTree());
          if (!live() || !await services.resumeSessionExtensions?.(source, lifetime.signal, live)) {
            throw Object.assign(new Error('Session extensions could not be resumed.'), { status: 409, code: 'SESSION_EXTENSIONS_INACTIVE' });
          }
          current(); checkBranch();
        }
      }
      const side = session ? readSideChat(session) : undefined;
      if (side === false) { response.status(409).json({ code: 'SIDE_CHAT_UNAVAILABLE', error: 'Invalid side chat policy.' }); return; }
      if (!session) {
        session = await services.sessionManager.create({
          title: initialSessionTitle(input),
          cwd,
          workspaceId: workspace.id,
          ...(overrideKeys.has('model') ? { model: requestedModel } : {}),
          ...(overrideKeys.has('thinking') ? { thinking: requestedThinking } : {}),
          ...(overrideKeys.has('toolPreset') ? { toolPreset: requestedToolPreset } : {}),
          ...(overrideKeys.has('autoCompaction') ? { autoCompaction: requestedAutoCompaction } : {}),
        });
      } else if (side) {
        if (session.cwd !== cwd || requestedProvider !== undefined || overrideKeys.size > 0 || body.systemPrompt !== undefined) {
          response.status(409).json({ code: 'SIDE_CHAT_UNAVAILABLE', error: 'Side chat start cannot override the saved context.' }); return;
        }
      } else if (explicitOverrideProtocol) {
        session = await services.sessionManager.update(session.id, {
          model: overrideKeys.has('model') ? requestedModel ?? null : null,
          thinking: overrideKeys.has('thinking') ? requestedThinking ?? null : null,
          toolPreset: overrideKeys.has('toolPreset') ? requestedToolPreset ?? null : null,
          autoCompaction: overrideKeys.has('autoCompaction') ? requestedAutoCompaction ?? null : null,
        }) ?? session;
      } else {
        // Legacy clients do not send settingOverrides; preserve their historical
        // behavior by persisting only the setting fields present in the request.
        session = await services.sessionManager.update(session.id, {
          ...(requestedModel !== undefined ? { model: requestedModel } : {}),
          ...(requestedThinking !== undefined ? { thinking: requestedThinking } : {}),
          ...(requestedToolPreset !== undefined ? { toolPreset: requestedToolPreset } : {}),
          ...(requestedAutoCompaction !== undefined ? { autoCompaction: requestedAutoCompaction } : {}),
        }) ?? session;
      }
      current();
      if (session.cwd && session.cwd !== cwd) {
        response.status(409).json({ error: 'La session appartient à un autre workspace.' });
        return;
      }
      checkSessionReload(services,session.id);
      const capturedSession=session,runtime=services.agentRuntime;
      const registry=runtime.getSessionExtensionRegistry(session.id), control=runtime.captureHostControl(lifetime.signal,session)(session.id);
      const sourceWorkspace=session.workspaceId;
      const ownsInput=()=>services.sessionManager.get(capturedSession.id)===capturedSession && capturedSession.workspaceId===sourceWorkspace
        && (!capturedSession.cwd || capturedSession.cwd===cwd) && runtime.getSessionExtensionRegistry(capturedSession.id)===registry;
      const checkInput=()=>{checkBranch();if(!ownsInput())throw Object.assign(new Error('Session changed while admitting input.'),{status:409});};
      checkInput();
      const processed=await processExtensionInput(registry, {
        sessionId:session.id,cwd,source:'server',signal:lifetime.signal,
        input:{content:input,...(blocks?{blocks:blocks as InputMessageBlock[]}:{})},
        context:{sessionManager:services.sessionManager,currentSessionId:session.id,cwd,
          notify:(message,level='info')=>services.agentRuntime.publishSessionEvent(capturedSession.id,'notice',{message,level}),
          ...(control?{hostControl:control}:{})},
      },async()=>ownsInput() && await services.workspaceManager.resolve(cwd,{kind:'directory'})===cwd
        &&await services.trustManager.isTrusted(cwd)===true && ownsInput()).catch(error=>{checkInput();throw error;});
      current();checkInput();
      if(processed.status==='handled'){
        if (quotes) throw Object.assign(new Error('An extension intercepted the message; its conversation quotes were not sent.'), { status: 409 });
        response.status(200).json({handled:true,session:serializeSessionPage(session,{limit:80}),workspace});return;
      }
      input=stringValue(processed.input.content,'input')!;blocks=userBlocks(processed.input.blocks);
      const policy = await resolveAgentRunPolicy(services, session, { cwd, workspaceId: workspace.id, projectTrusted: trusted,
        registry:registry===services.extensionRegistry?undefined:registry,
        provider: requestedProvider, model: requestedModel,
        systemPrompt: stringValue(body.systemPrompt, 'systemPrompt', { optional: true, max: 200_000 }),
        maxRetries: body.maxRetries === undefined ? undefined : integerValue(body.maxRetries, 0, 0, 5),
        maxToolRounds: integerValue(body.maxToolRounds, 8, 1, 32) });
      current();checkInput();checkSessionReload(services,session.id);
      if (quotes) {
        await quotes.check();
        current(); checkInput(); checkSessionReload(services, session.id);
        const quotedInput = input + quotes.suffix;
        if (Buffer.byteLength(quotedInput) > 100_000) throw Object.assign(new Error('Message and conversation quotes exceed the input budget.'), { status: 413 });
        if (blocks?.length) {
          const first = blocks[0];
          blocks = first?.type === 'text' && first.text.trim() === input
            ? [{ type: 'text', text: quotedInput }, ...blocks.slice(1)]
            : [...blocks, { type: 'text', text: quotes.suffix }];
        }
        input = quotedInput;
      }
      const run = await runtime.start({ ...policy, signal: lifetime.signal, sessionId: session.id, cwd, input, blocks, expectedActiveLeafId, expectedTreeRevision });
      // Ownership transfers to the detached runtime at admission. Closing the
      // response or a later SSE subscription must not cancel the accepted run.
      lifetime.dispose();
      response.status(202).json({ run: { ...run, readEpoch }, session: serializeSessionPage(session, { limit: 80 }), workspace });
    } catch (error) {
      next(error);
    } finally {
      releaseActivity?.();
      releaseCheckout?.();
      lifetime.dispose();
    }
  }));

  router.get('/runs/:runId', async (request, response, next) => {
    try {
      const { agentRuntime } = await servicesPromise;
      const run = agentRuntime.getRun(request.params.runId);
      if (!run) {
        response.status(404).json({ error: 'Run not found' });
        return;
      }
      response.json({ ...run, readEpoch });
    } catch (error) {
      next(error);
    }
  });

  router.post('/runs/:runId/stop', async (request, response, next) => {
    try {
      const { agentRuntime } = await servicesPromise;
      const acknowledged = agentRuntime.stop(request.params.runId);
      // Do not let clients resync/unsubscribe before interrupted results and usage
      // have reached the authoritative session journal.
      let timer: ReturnType<typeof setTimeout> | undefined;
      const settled = await Promise.race([
        agentRuntime.wait(request.params.runId),
        new Promise<undefined>(resolve => { timer = setTimeout(() => resolve(undefined), 5_000); timer.unref(); }),
      ]).finally(() => { if (timer) clearTimeout(timer); });
      // A privileged extension may ignore abort. Bound the HTTP wait, but keep
      // the nonterminal snapshot so clients continue listening for real settlement.
      response.status(202).json(settled ?? agentRuntime.getRun(request.params.runId) ?? acknowledged);
    } catch (error) {
      next(error);
    }
  });

  router.post('/runs/:runId/queue', async (request, response, next) => {
    const lifetime=sessionCopyRequest(request,response);
    try {
      const { agentRuntime } = await servicesPromise;
      const kind = request.body?.kind;
      if (kind !== 'steer' && kind !== 'follow-up') {
        response.status(400).json({ error: 'kind doit valoir steer ou follow-up.' });
        return;
      }
      const services=await servicesPromise,run=agentRuntime.getRun(request.params.runId);
      if(!run)throw Object.assign(new Error('Run not found'),{status:404});
      const session=services.sessionManager.get(run.sessionId);
      if(!session)throw Object.assign(new Error('Session not found'),{status:404});
      const cwd=run.cwd;
      const registry=agentRuntime.getSessionExtensionRegistry(session.id),control=agentRuntime.captureHostControl(lifetime.signal,session)(session.id);
      const workspace=session.workspaceId;
      const ownsInput=()=>services.sessionManager.get(session.id)===session && session.cwd===cwd && session.workspaceId===workspace
        && agentRuntime.getSessionExtensionRegistry(session.id)===registry && agentRuntime.getSessionRun(session.id)?.id===run.id;
      const checkInput=()=>{if(!ownsInput())throw Object.assign(new Error('Run changed while admitting input.'),{status:409});};
      const content=stringValue(request.body?.content,'content')!,blocks=userBlocks(request.body?.blocks);
      const processed=await processExtensionInput(registry,{sessionId:session.id,cwd,source:'server',signal:lifetime.signal,delivery:kind==='steer'?'steer':'followUp',
        input:{content,...(blocks?{blocks:blocks as InputMessageBlock[]}:{})},
        context:{sessionManager:services.sessionManager,currentSessionId:session.id,cwd,notify:(message,level='info')=>agentRuntime.publishSessionEvent(session.id,'notice',{message,level}),...(control?{hostControl:control}:{})}},
        async()=>ownsInput()&&await services.workspaceManager.resolve(cwd,{kind:'directory'})===cwd&&await services.trustManager.isTrusted(cwd)===true&&ownsInput())
        .catch(error=>{checkInput();throw error;});
      lifetime.signal.throwIfAborted();checkInput();
      if(processed.status==='handled'){response.status(200).json({...agentRuntime.getRun(run.id),inputHandled:true});return;}
      response.status(202).json(agentRuntime.enqueue(run.id,kind,stringValue(processed.input.content,'content')!,userBlocks(processed.input.blocks)));
    } catch (error) { next(error); }
    finally {lifetime.dispose();}
  });

  router.delete('/runs/:runId/queue', async (request, response, next) => {
    try {
      const { agentRuntime } = await servicesPromise;
      const kind = request.query.kind;
      if (kind !== undefined && kind !== 'steer' && kind !== 'follow-up') {
        response.status(400).json({ error: 'kind invalide.' });
        return;
      }
      response.json(agentRuntime.clearQueue(request.params.runId, kind));
    } catch (error) {
      next(error);
    }
  });

  router.post('/sessions/:sessionId/lease', async (request, response, next) => {
    const lifetime = sessionCopyRequest(request, response);
    try {
      const services = await servicesPromise;
      const id = request.params.sessionId;
      const session = isValidSessionId(id) ? services.sessionManager.get(id) : undefined;
      if (!session || readSideChat(session) !== undefined) {
        response.status(404).json({ error: 'Session not found' });
        return;
      }
      const renewAfterMs = await services.renewSessionRetention?.(session, lifetime.signal) ?? null;
      if (!lifetime.signal.aborted) response.json({ renewAfterMs });
    } catch (error) { next(error); }
    finally { lifetime.dispose(); }
  });

  router.get('/sessions/:sessionId/state', async (request, response, next) => {
    try {
      const services = await servicesPromise;
      const session = services.sessionManager.get(request.params.sessionId)
        ?? await services.sessionManager.loadFromStore(request.params.sessionId);
      if (!session) {
        response.status(404).json({ error: 'Session not found' });
        return;
      }
      const includeCommands = request.query.includeCommands;
      if (includeCommands !== undefined && includeCommands !== 'true' && includeCommands !== 'false') {
        response.status(400).json({ error: 'includeCommands invalide.' });
        return;
      }
      const requested=request.query.visibleCustom==='true',wantWidgets=request.query.widgets==='true';
      const cached=wantWidgets?services.agentRuntime.captureWidgetRead(session.id):undefined;
      const sameTree=(requested || cached) && services.agentRuntime.captureTreeEpoch(session);
      let widgets:ReturnType<NonNullable<typeof cached>>=[];
      await services.configurationStore.load();
      const snapshot = services.agentRuntime.snapshot(session.id);
      const serialized = serializeSessionPage(session, {
        limit: integerValue(request.query.messageLimit, 80, 0, 250),
        includeCommands: includeCommands !== 'false',
      });
      const manager=services.sessionManager,cwd=session.cwd,leaf=session.activeLeafId,workspace=session.workspaceId;
      const activeNavigationLabel = leaf && manager.getNavigationLabel(session.id, leaf);
      let entries:ReturnType<typeof manager.getActiveBranchEntries>|undefined;
      const read=()=>entries??=manager.getActiveBranchEntries(session.id);
      const notices=await sessionTranscriptNotices(manager,session,serialized.messages.map(row=>row.id),services.configurationStore,read);
      let items:ReturnType<typeof visibleCustomText>=[];
      if(sameTree && sameTree() && cwd){
        try{
          const branch=requested?await read():[];
          if((cached || branch.some(row=>row.type==='custom_message'&&row.display===true)) && await services.workspaceManager.resolve(cwd,{kind:'directory'})===cwd && await services.trustManager.isTrusted(cwd)
            && sameTree() && manager.get(session.id)===session && session.cwd===cwd && session.workspaceId===workspace){
            widgets=cached?.()??[];
            if(session.activeLeafId===leaf && branch.at(-1)?.id===leaf)items=visibleCustomText(branch,row=>services.redactText(services.agentRuntime.customDisplayText(session,row)??row.content));
          }
        }catch{ /* A missing or untrusted ancestry has no display projection. */ }
      }
      response.json({...snapshot,manualCompaction:compactionInboxes.get(session)?.snapshot(),...(snapshot.run ? {run:{...snapshot.run,readEpoch}} : {}),
        session:{...serialized,messagePage:{...serialized.messagePage,readEpoch},...notices,...(activeNavigationLabel ? {activeNavigationLabel} : {})},
        ...(wantWidgets?{widgets}:{}),...(requested?{visibleCustom:{cwd,items}}:{})});
    } catch (error) {
      next(error);
    }
  });

  router.post('/sessions/:sessionId/compact', operation(async (request, response, next) => {
    const lifetime = sessionCopyRequest(request, response);
    const sessionId = request.params.sessionId;
    let inbox: ManualCompactionInbox | undefined;
    let providerName: string | undefined;
    try {
      const services = await servicesPromise;
      if(lifetime.signal.aborted)throw new DOMException('Compaction cancelled','AbortError');
      const manager=services.sessionManager;
      const session=manager.get(sessionId)??await manager.loadFromStore(sessionId);
      if(!session){response.status(404).json({error:'Session not found'});return;}
      if (readSideChat(session) !== undefined) { response.status(409).json({ code: 'SIDE_CHAT_UNAVAILABLE', error: 'Side chat compaction is disabled.' }); return; }
      if(services.sessionManager!==manager)throw new Error('Compaction context or policy changed.');
      if (request.body?.parkPrompts === true) {
        const candidate = new ManualCompactionInbox(services, session, stringValue(request.body.cwd, 'cwd', { max: 4096 })!);
        await candidate.authorize(request.body.cwd);
        lifetime.signal.throwIfAborted();
        if (compactionInboxes.get(session)?.snapshot() || services.agentRuntime.capturePendingAgentWork(session.id)) {
          throw Object.assign(new Error('La session est occupée.'), { status: 409, code: 'SESSION_BUSY' });
        }
        inbox = candidate;
        compactionInboxes.set(session, inbox);
        inbox.publish();
      }
      let result: Awaited<ReturnType<typeof compactSession>>;
      try {
        result=await compactSession(services,session,inbox?.controller.signal ?? lifetime.signal,()=>{
          const effective=resolveEffectiveConfiguration(services,{projectId:session.workspaceId,sessionId,session});
          const selected: string=typeof request.body?.provider==='string'?request.body.provider:effective.values.provider??session.providerConfig?.type??'mock';
          providerName=selected;
          const provider=services.resolveProvider(selected,services.agentRuntime.getSessionExtensionRegistry(session.id));
          if(!provider)throw Object.assign(new Error(`Provider inconnu : ${selected}`),{status:400});
          return {provider,providerName:selected,model:typeof request.body?.model==='string'?request.body.model:effective.values.model,
            instruction:typeof request.body?.instruction==='string'?request.body.instruction.slice(0,10_000):undefined};
        });
      } finally {
        await inbox?.deliver(providerName, (content, blocks) => ({ content: stringValue(content, 'input')!, blocks: userBlocks(blocks) }));
      }
      if(!response.destroyed&&!response.writableEnded)response.json({session:serializeSessionPage(session,{limit:80}),...result});
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Compaction failed';
      if (!response.destroyed && !response.writableEnded) {
        if (inbox?.controller.signal.aborted) { response.status(409).json({ code: 'COMPACTION_CANCELLED' }); return; }
        next(error instanceof Error && ['Compaction cancelled', 'Compaction context or policy changed.'].includes(message)
          ? Object.assign(error, { status: 409 }) : error);
      }
    } finally { lifetime.dispose(); }
  }));

  router.post('/sessions/:sessionId/compact/:compactionId/:action', operation(async (request, response, next) => {
    try {
      const { sessionManager } = await servicesPromise;
      const session = sessionManager.get(request.params.sessionId);
      const inbox = session && compactionInboxes.get(session);
      if (!inbox || inbox.id !== request.params.compactionId) {
        response.status(409).json({ error: 'Compaction queue is no longer available.' }); return;
      }
      await inbox.authorize(request.body?.cwd);
      if (request.params.action === 'stop') inbox.stop();
      else if (request.params.action === 'park') inbox.park(stringValue(request.body.content, 'content')!, userBlocks(request.body.blocks));
      else if (request.params.action === 'recall') {
        response.setHeader('Cache-Control', 'no-store');
        response.json(inbox.recall(stringValue(request.body.messageId, 'messageId', { max: 64 })!)); return;
      } else { response.sendStatus(404); return; }
      response.status(202).json({ accepted: true });
    } catch (error) { next(error); }
  }));

  router.post('/commands', requireCapability('terminal'), operation(async (request, response, next) => {
    try {
      const services = await servicesPromise;
      const sessionId = stringValue(request.body?.sessionId, 'sessionId', { max: 200 })!;
      const command = stringValue(request.body?.command, 'command', { max: 20_000 })!;
      const session = services.sessionManager.get(sessionId) ?? await services.sessionManager.loadFromStore(sessionId);
      if (!session) {
        response.status(404).json({ error: 'Session not found' });
        return;
      }
      if (readSideChat(session) !== undefined) { response.status(409).json({ code: 'SIDE_CHAT_UNAVAILABLE', error: 'Side chat shell is available only within its tool policy.' }); return; }
      const cwd = await services.workspaceManager.resolve(request.body?.cwd ?? session.cwd, { kind: 'directory' });
      if (session.cwd && session.cwd !== cwd) {
        response.status(409).json({ error: 'La session appartient à un autre workspace.' });
        return;
      }
      if (!await services.trustManager.isTrusted(cwd)) {
        response.status(409).json({ error: 'Workspace non approuvé.', code: 'PROJECT_TRUST_REQUIRED' });
        return;
      }
      checkSessionReload(services,sessionId);
      const started = services.commandRuntime.start({
        sessionId,
        command,
        cwd,
        excludedFromContext: request.body?.excludedFromContext === true,
      });
      response.status(202).json(started);
      // Shell work can create reference files after the 202/disconnect. Keep
      // the operation leased until its REAL durable settlement, not HTTP finish.
      if (providerAdministration(services)?.isActivatedForExclusiveHost) await services.commandRuntime.wait(started.id);
    } catch (error) {
      next(error);
    }
  }));

  router.get('/commands/:commandId', requireCapability('terminal'), async (request, response) => {
    const services = await servicesPromise;
    const command = services.commandRuntime.get(request.params.commandId);
    if (!command) {
      response.status(404).json({ error: 'Command not found' });
      return;
    }
    response.json(command);
  });

  router.delete('/commands/:commandId', requireCapability('terminal'), async (request, response) => {
    const services = await servicesPromise;
    const command = services.commandRuntime.cancel(request.params.commandId);
    if (!command) {
      response.status(404).json({ error: 'Command not found' });
      return;
    }
    response.status(202).json(command);
  });

  router.get('/commands/:commandId/events', requireCapability('terminal'), async (request, response) => {
    const services = await servicesPromise;
    const snapshot = services.commandRuntime.get(request.params.commandId);
    if (!snapshot) {
      response.status(404).json({ error: 'Command not found' });
      return;
    }
    let after: number;
    try { after = integerValue(request.query.after ?? request.headers['last-event-id'], 0, 0, Number.MAX_SAFE_INTEGER); }
    catch {
      response.status(400).json({ error: 'Invalid numeric parameter.' });
      return;
    }
    response.status(200);
    response.setHeader('Content-Type', 'text/event-stream');
    response.setHeader('Cache-Control', 'no-cache, no-transform');
    response.setHeader('Connection', 'keep-alive');
    response.flushHeaders?.();
    const channel = new SseChannel(response, services.createTextRedactor());
    let sent = after;
    let replaying = true;
    const pending: CommandEvent[] = [];
    const emit = (event: CommandEvent): void => {
      if (event.sequence <= sent) return;
      if (replaying) {
        pending.push(event);
        return;
      }
      sent = event.sequence;
      channel.send(event.type, services.redactJson(event), event.sequence);
    };
    const unsubscribe = services.commandRuntime.subscribe(request.params.commandId, emit);
    channel.send('connection.ready', services.redactJson({ snapshot }));
    for (const event of services.commandRuntime.replay(request.params.commandId, after)) {
      sent = Math.max(sent, event.sequence);
      channel.send(event.type, services.redactJson(event), event.sequence);
    }
    replaying = false;
    pending.sort((left, right) => left.sequence - right.sequence).forEach(emit);
    const current = services.commandRuntime.get(request.params.commandId);
    if (current && current.status !== 'running') {
      unsubscribe?.();
      channel.close();
      return;
    }
    const heartbeat = setInterval(() => channel.heartbeat(), 15_000);
    let cleaned = false;
    const cleanup = (): void => {
      if (cleaned) return;
      cleaned = true;
      clearInterval(heartbeat);
      unsubscribe?.();
    };
    request.once('close', cleanup);
    response.once('finish', cleanup);
    response.once('close', cleanup);
  });

  router.get('/sessions/:sessionId/events', async (request, response, next) => {
    try {
      const services = await servicesPromise;
      const session = services.sessionManager.get(request.params.sessionId)
        ?? await services.sessionManager.loadFromStore(request.params.sessionId);
      if (!session) {
        response.status(404).json({ error: 'Session not found' });
        return;
      }
      const lastEventId = request.headers['last-event-id'];
      const prefix = `${session.id}:`;
      const headerCursor = typeof lastEventId === 'string' && lastEventId.startsWith(prefix)
        ? lastEventId.slice(prefix.length) : lastEventId;
      const after = integerValue(request.query.after ?? headerCursor, 0, 0, Number.MAX_SAFE_INTEGER);
      response.status(200);
      response.setHeader('Content-Type', 'text/event-stream');
      response.setHeader('Cache-Control', 'no-cache, no-transform');
      response.setHeader('Connection', 'keep-alive');
      response.setHeader('X-Accel-Buffering', 'no');
      response.flushHeaders?.();

      const channel = new SseChannel(response, services.createTextRedactor(), true);
      const pending: AgentEvent[] = [];
      let replaying = true;
      let sent = after;
      const emit = (event: AgentEvent): void => {
        if (event.sequence <= sent) return;
        if (replaying) {
          pending.push(event);
          return;
        }
        sent = event.sequence;
        channel.send(event.type, services.redactJson(event), event.id, agentEventPolicy(event));
      };
      const unsubscribe = services.agentRuntime.journal.subscribe(session.id, emit);
      const replay = services.agentRuntime.journal.replay(session.id, after);
      const snapshot = { ...services.agentRuntime.snapshot(session.id), manualCompaction: compactionInboxes.get(session)?.snapshot() };
      // An expired cursor cannot reconstruct the missing prefix. Start at the
      // current checkpoint rather than filling the channel with its old suffix.
      if (replay.reset) sent = snapshot.lastSequence;
      channel.send('connection.ready', services.redactJson({ protocolVersion: 1, reset: replay.reset, snapshot }));
      if (!replay.reset) for (const event of replay.events) {
        sent = Math.max(sent, event.sequence);
        channel.send(event.type, services.redactJson(event), event.id, agentEventPolicy(event));
      }
      replaying = false;
      pending.sort((left, right) => left.sequence - right.sequence).forEach(emit);
      const heartbeat = setInterval(() => channel.heartbeat(), 15_000);
      let cleaned = false;
      const cleanup = (): void => {
        if (cleaned) return;
        cleaned = true;
        clearInterval(heartbeat);
        unsubscribe();
      };
      request.once('close', cleanup);
      response.once('finish', cleanup);
      response.once('close', cleanup);
    } catch (error) {
      next(error);
    }
  });

  return router;
}
