import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { SseChannel } from './sse-channel.js';
import { getPublishedProviders, ProviderFactory, type ProviderAuthStatus, type ProviderCredentialService } from '@ai-harness/core';
import type { AiProxyServer } from './proxy.js';
import type { RuntimeServices } from '../runtime/services.js';
import { captureCredentialCaller, requireCapability } from '../security/request-security.js';
import { ProviderOAuthService, customProviderOAuthContext } from '../runtime/provider-oauth.js';
import { providerAdministration, providerOperation } from '../runtime/provider-administration.js';
import { sessionCopyRequest as requestLifetime } from './session-copy-request.js';

const BUILTIN_ENVIRONMENT: Record<string, string[]> = {
  openai: ['OPENAI_API_KEY'],
  anthropic: ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_OAUTH_TOKEN'],
  google: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'],
  azure: ['AZURE_OPENAI_API_KEY'],
  vertex: ['GOOGLE_VERTEX_ACCESS_TOKEN', 'GOOGLE_CLOUD_API_KEY'],
  bedrock: ['AWS_ACCESS_KEY_ID'],
  local: ['LOCAL_BASE_URL', 'LLAMA_BASE_URL'],
  mock: [],
  'github-copilot': [],
  'openai-codex': [],
};

function identifier(value: unknown, name: string): string {
  if (typeof value !== 'string' || value.length > 500 || !value.trim()) {
    throw Object.assign(new Error(`${name} is invalid.`), { status: 400, code: 'INVALID_INPUT' });
  }
  return value.trim();
}

export function createProviderRegistryRouter(
  servicesPromise: Promise<RuntimeServices>,
  proxy: AiProxyServer,
  credentialService: () => ProviderCredentialService | undefined,
  oauth = new ProviderOAuthService(proxy, credentialService, undefined, undefined, customProviderOAuthContext(servicesPromise)),
): Router {
  const router = Router();
  const operation = (handler: Parameters<typeof providerOperation>[1]) => providerOperation(servicesPromise, handler);
  router.use((_request, response, next) => {
    response.setHeader('Cache-Control', 'no-store');
    next();
  });

  router.get('/auth', async (_request, response, next) => {
    try {
      const services = await servicesPromise;
      const builtin: ProviderAuthStatus[] = proxy.getProviders()
        .filter(provider => provider.type in BUILTIN_ENVIRONMENT)
        .map(provider => {
          const vertexAdc = provider.type === 'vertex' && proxy.hasVertexAdc();
          const bedrockCredentials = provider.type === 'bedrock' ? proxy.getBedrockCredentialEnvironmentVariable() : undefined;
          const workload = provider.type === 'anthropic' && proxy.hasAnthropicFederation() || vertexAdc || !!bedrockCredentials;
          const environmentVariable = bedrockCredentials ?? BUILTIN_ENVIRONMENT[provider.type]?.find(name => Boolean(process.env[name]))
            ?? (vertexAdc ? process.env.GOOGLE_APPLICATION_CREDENTIALS ? 'GOOGLE_APPLICATION_CREDENTIALS' : process.env.GOOGLE_CLOUD_PROJECT ? 'GOOGLE_CLOUD_PROJECT' : 'GCLOUD_PROJECT'
              : workload ? 'ANTHROPIC_IDENTITY_TOKEN_FILE' : undefined);
          const cloudKey = provider.type === 'vertex' && environmentVariable === 'GOOGLE_CLOUD_API_KEY';
          return {
            type: provider.type,
            name: provider.type,
            configured: provider.configured,
            connected: provider.configured,
            method: workload || cloudKey ? 'environment' : provider.type === 'mock' || provider.type === 'local' && !environmentVariable
              ? 'none' : provider.type === 'vertex' && environmentVariable === 'GOOGLE_VERTEX_ACCESS_TOKEN'
                || provider.type === 'github-copilot' || provider.type === 'openai-codex' || oauth.isSupported(provider.type) ? 'oauth' : environmentVariable ? 'environment' : 'api-key',
            ...(environmentVariable ? { environmentVariable } : {}),
            reconnectSupported: provider.type !== 'mock' && !workload && !cloudKey,
            disconnectSupported: provider.type !== 'mock' && !environmentVariable,
            ...(proxy.getUsage(provider.type) ? { usage: proxy.getUsage(provider.type) } : {}),
          };
        });
      const custom: ProviderAuthStatus[] = services.providerRegistry.listProviders().map(provider => ({
        type: provider.id,
        name: provider.name,
        configured: provider.configured,
        connected: ['kimi-coding', 'openrouter', 'anthropic', 'meta', 'xai'].includes(provider.dialect) ? provider.configured : proxy.isConfigured(provider.id),
        method: services.providerRegistry.hasNativeOAuth(provider.id) ? 'oauth' : services.providerRegistry.hasCredentials(provider.id) ? 'api-key' : 'none',
        reconnectSupported: true,
        disconnectSupported: provider.configured,
        ...(proxy.getUsage(provider.id) ? { usage: proxy.getUsage(provider.id) } : {}),
      }));
      response.setHeader('Cache-Control', 'no-store');
      response.json([...builtin, ...custom]);
    } catch (error) { next(error); }
  });

  const selectionIds=new WeakMap<object,string>();
  const selectionId=(value:object)=>{
    let id=selectionIds.get(value);if(!id){id=randomUUID();selectionIds.set(value,id);}return id;
  };
  const extensionLoginChoices=(services:RuntimeServices,registry=services.extensionRegistry)=>{
    const definitions=registry.getProviderDefinitions();
    const native=new Set(getPublishedProviders()),custom=new Set(services.providerRegistry.listProviders().map(row=>row.id));
    return registry.getOAuthLoginChoices().flatMap(({generation:oauthGeneration,...row})=>{
      const {id}=row;
      if(Object.hasOwn(BUILTIN_ENVIRONMENT,id) || ProviderFactory.isBuiltin(id) || native.has(id) || custom.has(id))return [];
      const definition=definitions.find(def=>def.type===id && def.extensionId===row.extensionId && !def.definition.overlay)?.definition;
      if(!definition)return [];
      const provider=services.resolveProvider(id,registry);
      if(!provider || registry.isProviderBase(provider))return [];
      const generation=`${oauthGeneration}.${selectionId(definition)}.${selectionId(provider)}`;
      return [{choice:{...row,generation},provider,definition,oauthGeneration}];
    });
  };

  const captureOAuthSource=(services:RuntimeServices,sessionId:string)=>{
    const source=services.sessionManager.get(sessionId),cwd=source?.cwd,workspace=source?.workspaceId;
    if(!source || !cwd || source.metadata?.subagent===true)return;
    const registry=services.agentRuntime.getSessionExtensionRegistry(sessionId);
    const lease=registry===services.extensionRegistry?services.captureExtensionWorkspace(cwd,workspace)
      :services.agentRuntime.captureSessionExtensionLease(source,registry);
    if(!lease || lease.aborted)return;
    const tree=services.agentRuntime.captureTreeEpoch(source);
    const current=()=>!lease.aborted && tree() && services.sessionManager.get(sessionId)===source && source.cwd===cwd
      && source.workspaceId===workspace && services.agentRuntime.getSessionExtensionRegistry(sessionId)===registry;
    const authorize=async()=>current() && await services.workspaceManager.resolve(cwd,{kind:'directory'}).catch(()=>undefined)===cwd
      && await services.trustManager.isTrusted(cwd) && current();
    return {cwd,registry,lease,current,authorize};
  };

  router.get('/extension-oauth',requireCapability('credentials'),async (request,response,next)=>{
    const caller=captureCredentialCaller(request);
    try{
      const services=await servicesPromise;
      response.setHeader('Cache-Control','no-store');
      if(!caller?.current() || providerAdministration(services)?.isActivatedForExclusiveHost){response.json([]);return;}
      const id=request.query.sessionId;
      const scope=typeof id==='string'?captureOAuthSource(services,id):undefined;
      if(id!==undefined && (!scope || !await scope.authorize() || !caller.current())){response.json([]);return;}
      // Descriptors contain no credentials or account status, and never instantiate a provider.
      response.json(services.redactJson(extensionLoginChoices(services,scope?.registry).map(row=>row.choice)));
    }catch(error){next(error);}
  });

  // Prompt IDs are single-use and bound to the initiating authenticated caller.
  const prompts=new Map<string,{signal:AbortSignal;matches:NonNullable<ReturnType<typeof captureCredentialCaller>>['matches'];resolve:(value:string)=>void}>();
  let interactiveLogins=0;
  router.post('/extension-oauth/prompt/:promptId',requireCapability('credentials'),(request,response)=>{
    const value=request.body?.value, id=request.params.promptId, accept=prompts.get(id);
    if(!accept || accept.signal.aborted || !accept.matches(request)){response.status(404).json({error:'OAuth prompt unavailable.'});return;}
    if(typeof value!=='string' || !value || Buffer.byteLength(value)>65536 || /[\x00-\x1f\x7f-\x9f]/.test(value)){
      response.status(400).json({error:'Invalid OAuth prompt answer.'});return;
    }
    prompts.delete(id);accept.resolve(value);response.status(204).end();
  });

  router.post('/extension-oauth/:id',requireCapability('credentials'),operation(async(request,response,next)=>{
    const lifetime=requestLifetime(request,response);
    const auth=captureCredentialCaller(request);
    let channel:SseChannel|undefined, reserved=false;
    let promptCount=0,noticeCount=0,waiting=false;
    try{
      const {sessionId,generation,confirm,interactive}=request.body??{},id=request.params.id;
      if(confirm!==true || typeof sessionId!=='string' || typeof generation!=='string' || generation.length!==110){
        response.status(400).json({error:'Invalid extension OAuth selection.'});return;
      }
      const services=await servicesPromise,credentials=credentialService();
      const scope=captureOAuthSource(services,sessionId);
      const owner=scope && extensionLoginChoices(services,scope.registry).find(row=>row.choice.id===id && row.choice.generation===generation);
      if(!auth || providerAdministration(services)?.isActivatedForExclusiveHost || !credentials?.hasPersistentStore() || !scope || !owner){
        response.status(409).json({error:'Extension OAuth selection unavailable.'});return;
      }
      const {provider,definition,oauthGeneration}=owner,{cwd,registry}=scope;
      const lease=registry.captureProviderLease(provider);
      const signal=AbortSignal.any([lifetime.signal,scope.lease,AbortSignal.timeout(300_000)]);
      const current=()=>{
        if(signal.aborted || !auth.current() || credentialService()!==credentials || !scope.current() || services.resolveProvider(id,registry)!==provider
          || !registry.getProviderDefinitions().some(row=>row.type===id && row.definition===definition)
          || services.providerRegistry.listProviders().some(row=>row.id===id))return false;
        try{lease();return true;}catch{return false;}
      };
      const authorize=async()=>current() && await scope.authorize() && current();
      const choice=registry.captureOAuthLogin(id,oauthGeneration,{scope:{sessionId,cwd},signal,authorize,enroll:value=>credentials.redactor.add(value),
        ...(interactive===true?{
          notify:(message:string)=>{if(!channel || ++noticeCount>16 || !channel.send('notice',{text:services.redactText(message)}))throw Error('OAuth notice unavailable.');},
          prompt:async(message:string,caller:AbortSignal)=>{
            if(!channel || caller.aborted || waiting || ++promptCount>8)throw Error('OAuth prompt unavailable.');
            const stream=channel,key=randomUUID();waiting=true;
            let cancel!:()=>void;
            try{return await new Promise<string>((resolve,reject)=>{
              cancel=()=>reject(Error('OAuth prompt withdrawn.'));
              caller.addEventListener('abort',cancel,{once:true});
              prompts.set(key,{signal:caller,matches:auth.matches,resolve});
              if(caller.aborted || !stream.send('prompt',{id:key,text:services.redactText(message)}))cancel();
            });}finally{caller.removeEventListener('abort',cancel);prompts.delete(key);waiting=false;}
          },
        }:{})});
      if(!choice || !await authorize() || choice.signal.aborted){response.status(409).json({error:'Extension OAuth selection unavailable.'});return;}
      if(interactive===true){
        if(interactiveLogins>=16){response.status(409).json({error:'Extension OAuth selection unavailable.'});return;}
        interactiveLogins++;reserved=true;
      }
      try{
        const publish=await credentials.prepareOAuthLogin(id,choice.signal,{requireAbsent:true});
        if(interactive===true){
          response.setHeader('Content-Type','text/event-stream; charset=utf-8');
          response.setHeader('X-Accel-Buffering','no');
          channel=new SseChannel(response,services.createTextRedactor());
        }
        const credential=await choice.login();
        if(!await authorize() || choice.signal.aborted)throw Error('Extension OAuth operation failed.');
        await publish(credential);
        if(channel)channel.send('result',{id,state:'enrolled'});
        else if(!response.destroyed)response.status(201).json({id,state:'enrolled'});
      }catch{
        if(channel)channel.send('result',{id,state:'failed'});
        else if(!response.destroyed)response.status(409).json({error:'Extension OAuth operation failed.'});
      }
    }catch(error){next(error);}finally{channel?.close();if(reserved)interactiveLogins--;lifetime.dispose();}
  }));

  router.post('/auth/:id/test', requireCapability('configuration'), operation(async (request, response, next) => {
    try {
      const id = identifier(request.params.id, 'provider id').toLowerCase();
      const services = await servicesPromise;
      if (services.providerRegistry.listProviders().some(provider => provider.id === id)) {
        response.json(await services.providerRegistry.testProvider(id));
        return;
      }
      const provider = proxy.getAgentProvider(id);
      if (!provider || !provider.canDiscoverModels()) {
        response.status(409).json({ error: 'Provider is not connected.', code: 'PROVIDER_NOT_CONNECTED' });
        return;
      }
      let models: string[] = [];
      try { models = await provider.getAvailableModels(); } catch {
        response.status(502).json({ error: 'Provider test failed.', code: 'PROVIDER_TEST_FAILED' });
        return;
      }
      response.json({ ok: true, models: models.slice(0, 500), checkedAt: new Date().toISOString() });
    } catch (error) { next(error); }
  }));

  router.post('/auth/:id/oauth', requireCapability('credentials'), operation(async (request, response, next) => {
    const lifetime = requestLifetime(request, response);
    try {
      const method: unknown = request.body?.method ?? 'device';
      if (method !== 'device' && method !== 'browser' && method !== 'copy-code') throw Object.assign(new Error('Invalid OAuth method.'), { status: 400 });
      const flow = await oauth.start(identifier(request.params.id, 'provider id'), lifetime.signal, method);
      if (lifetime.signal.aborted) { oauth.cancel(flow.id); lifetime.signal.throwIfAborted(); }
      response.status(201).json(flow);
    }
    catch (error) { next(error); }
    finally { lifetime.dispose(); }
  }));

  router.post('/auth/oauth/:flowId/redirect', requireCapability('credentials'), operation(async (request, response, next) => {
    const lifetime = requestLifetime(request, response);
    try {
      if (!request.body || typeof request.body !== 'object' || Array.isArray(request.body)
        || Object.keys(request.body).some(key => key !== 'redirectUrl')) throw Object.assign(new Error('Invalid OAuth redirect.'), { status: 400 });
      response.json(await oauth.redirect(request.params.flowId, request.body.redirectUrl, lifetime.signal));
    } catch (error) { next(error); }
    finally { lifetime.dispose(); }
  }));

  router.get('/auth/oauth/:flowId', requireCapability('credentials'), (request, response) => {
    const flow = oauth.get(request.params.flowId);
    response.status(flow ? 200 : 404).json(flow ?? { error: 'OAuth flow not found.' });
  });

  router.delete('/auth/oauth/:flowId', requireCapability('credentials'), (request, response) => {
    const cancelled = oauth.cancel(request.params.flowId);
    response.status(cancelled ? 200 : 404).json(cancelled ? { state: 'cancelled' } : { error: 'OAuth flow not found.' });
  });

  router.delete('/auth/:id', requireCapability('credentials'), operation(async (request, response, next) => {
    try {
      const id = identifier(request.params.id, 'provider id').toLowerCase();
      const services = await servicesPromise;
      if (services.providerRegistry.listProviders().some(provider => provider.id === id)) {
        response.json(await services.providerRegistry.disconnect(id));
        return;
      }
      const environmentVariable = (id === 'bedrock' ? proxy.getBedrockCredentialEnvironmentVariable() : undefined) ?? BUILTIN_ENVIRONMENT[id]?.find(name => Boolean(process.env[name]))
        ?? (id === 'vertex' && proxy.hasVertexAdc() ? process.env.GOOGLE_APPLICATION_CREDENTIALS ? 'GOOGLE_APPLICATION_CREDENTIALS' : process.env.GOOGLE_CLOUD_PROJECT ? 'GOOGLE_CLOUD_PROJECT' : 'GCLOUD_PROJECT'
          : id === 'anthropic' && proxy.hasAnthropicFederation() ? 'ANTHROPIC_IDENTITY_TOKEN_FILE' : undefined);
      if (environmentVariable) {
        response.status(409).json({
          error: `Provider is controlled by ${environmentVariable}; remove it from the server environment.`,
          code: 'PROVIDER_ENVIRONMENT_LOCKED',
        });
        return;
      }
      if (!(id in BUILTIN_ENVIRONMENT)) {
        response.status(404).json({ error: 'Provider not found.' });
        return;
      }
      oauth.cancelProvider(id);
      proxy.removeProvider(id);
      await credentialService()?.delete(id);
      response.json({ success: true, type: id, connected: false });
    } catch (error) { next(error); }
  }));

  router.get('/custom', operation(async (_request, response, next) => {
    try {
      const services = await servicesPromise;
      await services.providerRegistry.reload();
      // Keep the existing array body for older clients. Add passive capability
      // metadata to the current GET, not a browser/environment inference.
      const supported = providerAdministration(services)?.isActivatedForExclusiveHost === true;
      response.setHeader('X-AiHarness-Provider-Rename', JSON.stringify({
        supported, mode: supported ? 'exclusive-host-single-writer' : 'disabled',
        reason: supported ? 'restricted-single-writer' : 'exclusive-host-required',
      }));
      response.json(services.providerRegistry.listProviders());
    }
    catch (error) { next(error); }
  }));

  router.post('/custom', requireCapability('credentials'), operation(async (request, response, next) => {
    try {
      const services = await servicesPromise;
      const result = await services.providerRegistry.upsertProvider(request.body ?? {});
      services.modelCatalog.invalidateProvider(result.id);
      response.status(201).json(result);
    } catch (error) { next(error); }
  }));

  router.put('/custom/:id', requireCapability('credentials'), operation(async (request, response, next) => {
    try {
      const services = await servicesPromise;
      const result = await services.providerRegistry.upsertProvider(request.body ?? {}, request.params.id);
      services.modelCatalog.invalidateProvider(result.id);
      response.json(result);
    }
    catch (error) { next(error); }
  }));

  router.post('/custom/:id/rename', requireCapability('credentials'), requireCapability('configuration'), async (request, response) => {
    try {
      const body: unknown = request.body;
      if (!body || typeof body !== 'object' || Array.isArray(body)
        || Object.keys(body).some(key => !['id', 'revision'].includes(key))) {
        response.status(400).json({ error: 'Invalid rename request.', code: 'INVALID_INPUT', uncertain: false });
        return;
      }
      const { id, revision } = body as Record<string, unknown>;
      if (typeof id !== 'string' || typeof revision !== 'string' || !/^[a-f0-9]{64}$/.test(revision)) {
        response.status(400).json({ error: 'Invalid rename request.', code: 'INVALID_INPUT', uncertain: false });
        return;
      }
      const services = await servicesPromise;
      const oldId = identifier(request.params.id, 'provider id').toLowerCase();
      if (services.providerRegistry.hasPendingNativeOAuth(oldId)) {
        response.status(409).json({ error: 'Provider login is pending.', code: 'PROVIDER_OAUTH_PENDING', uncertain: false });
        return;
      }
      // Refuse even idle durable session references: history and provider/model
      // runtime fields must not silently point to a removed identity.
      if (services.agentRuntime.listRunning().length > 0
        || services.sessionManager.list().some(session => String(session.providerConfig?.type ?? '').trim().toLowerCase() === oldId)) {
        response.status(409).json({ error: 'Provider is referenced by a session.', code: 'PROVIDER_IN_USE', uncertain: false });
        return;
      }
      if ([process.env.AI_HARNESS_DEFAULT_PROVIDER, process.env.AI_HARNESS_PROVIDER]
        .some(value => value?.trim().toLowerCase() === oldId)) {
        response.status(409).json({ error: 'Provider is controlled by the environment.', code: 'PROVIDER_ENVIRONMENT_LOCKED', uncertain: false });
        return;
      }
      // Coordinator-owned ConfigurationStore must provide one bounded fresh
      // whole-store rebind. Never simulate this with independent scope writes.
      const store = services.configurationStore as typeof services.configurationStore & {
        rebindProvider?: (oldId: string, newId: string, commit: () => Promise<void>) => Promise<void>;
      };
      if (!store.rebindProvider) {
        response.status(409).json({ error: 'Provider reference transaction is unavailable.', code: 'PROVIDER_REBIND_UNAVAILABLE', uncertain: false });
        return;
      }
      const administration = providerAdministration(services);
      if (!administration) {
        response.status(409).json({ error: 'Provider admission exclusion is unavailable.', code: 'PROVIDER_ADMISSION_UNAVAILABLE', uncertain: false });
        return;
      }
      // Exclusive lease includes registry rollback/reconciliation, not merely
      // its commit callback. HTTP disconnect cannot release this operation.
      const result = await administration.rename(oldId, () => services.providerRegistry.renameProvider(oldId, id, revision,
        commit => store.rebindProvider!(oldId, id.trim().toLowerCase(), async () => {
          await administration.assertRenameReferencesSafe(oldId);
          await commit();
          await administration.assertRenameReferencesSafe(oldId);
        })));
      services.modelCatalog.invalidateProvider(oldId);
      services.modelCatalog.invalidateProvider(result.id);
      response.json(result);
    } catch (error) {
      const failure = error as { status?: number; code?: string; uncertain?: boolean };
      const services = await servicesPromise;
      services.modelCatalog.invalidateProvider(String(request.params.id));
      if (typeof request.body?.id === 'string') services.modelCatalog.invalidateProvider(request.body.id);
      response.status(failure.status ?? 500).json({ error: 'Provider rename failed; refresh before retrying.',
        code: failure.code ?? 'PROVIDER_RENAME_FAILED', uncertain: failure.uncertain ?? !failure.status });
    }
  });

  router.delete('/custom/:id', requireCapability('credentials'), operation(async (request, response, next) => {
    try {
      const services = await servicesPromise;
      const removed = await services.providerRegistry.deleteProvider(request.params.id);
      if (removed) services.modelCatalog.invalidateProvider(request.params.id);
      response.status(removed ? 200 : 404).json(removed ? { success: true } : { error: 'Custom provider not found.' });
    } catch (error) { next(error); }
  }));

  router.post('/custom/:id/test', requireCapability('credentials'), operation(async (request, response, next) => {
    try { response.json(await (await servicesPromise).providerRegistry.testProvider(request.params.id)); }
    catch (error) { next(error); }
  }));

  router.post('/custom/:id/import-models', requireCapability('configuration'), operation(async (request, response, next) => {
    try { response.json(await (await servicesPromise).providerRegistry.importProviderModels(request.params.id)); }
    catch (error) { next(error); }
  }));

  router.get('/models', async (_request, response, next) => {
    try { response.json((await servicesPromise).providerRegistry.getModels()); }
    catch (error) { next(error); }
  });

  router.post('/models', requireCapability('configuration'), operation(async (request, response, next) => {
    try { response.status(201).json(await (await servicesPromise).providerRegistry.upsertModel(request.body ?? {})); }
    catch (error) { next(error); }
  }));

  router.put('/models/:key', requireCapability('configuration'), operation(async (request, response, next) => {
    try { response.json(await (await servicesPromise).providerRegistry.upsertModel(request.body ?? {}, request.params.key)); }
    catch (error) { next(error); }
  }));

  router.delete('/models/:key', requireCapability('configuration'), operation(async (request, response, next) => {
    try {
      const removed = await (await servicesPromise).providerRegistry.deleteModel(request.params.key);
      response.status(removed ? 200 : 404).json(removed ? { success: true } : { error: 'Custom model not found.' });
    } catch (error) { next(error); }
  }));

  router.post('/models/:key/test', requireCapability('configuration'), operation(async (request, response, next) => {
    try { response.json(await (await servicesPromise).providerRegistry.testModel(request.params.key)); }
    catch (error) { next(error); }
  }));

  return router;
}
