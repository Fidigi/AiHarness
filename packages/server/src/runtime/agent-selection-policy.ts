import { agentToolExposure, isDeclaredToolExposure, clampPublishedThinkingLevel, getSupportedThinkingLevels, readExtensionToolMetadata,
  type ExtensionHostSelectionState, type ExtensionHostSelectionChange, type Session } from '@ai-harness/core';
import { resolveEffectiveConfiguration } from '../config/effective-configuration.js';
import type { RuntimeServices } from './services.js';

type SelectionServices=Pick<RuntimeServices,'configurationStore'|'modelCatalog'|'sessionManager'|'extensionRegistry'|'resolveProvider'|'workspaceManager'|'trustManager'> & {isolated?:boolean};
/** Passive effective selection: neither model discovery nor MCP preparation. */
export function readAgentSelection(services:SelectionServices,session:Session,current?:Pick<ExtensionHostSelectionState,'provider'|'model'>):ExtensionHostSelectionState & {supportsTools:boolean} {
  const {values}=resolveEffectiveConfiguration(services,{projectId:session.workspaceId,sessionId:session.id,session});
  const provider=current?.provider??values.provider??'mock',model=current?.model??values.model;
  const supportsTools=services.modelCatalog.getCapabilities(provider,model,services.isolated?services.extensionRegistry:undefined)?.toolCalls!==false;
  const admitted=values.toolPreset==='chat-only'||!supportsTools?[]:
    services.extensionRegistry.getTools({projectCwd:session.cwd}).filter(tool=>(agentToolExposure(tool)!=='hidden')
      &&(!values.enabledTools||values.enabledTools.includes(tool.name))
      &&(values.toolPreset!=='read-only'||tool.readOnly===true)
      &&(tool.name!=='powershell'||values.powershellEnabled===true));
  const availableTools = admitted.map(tool=>tool.name);
  return{provider,...(model===undefined?{}:{model}),thinking:values.thinking??'off',supportsTools,activeTools:admitted.filter(tool=>isDeclaredToolExposure(agentToolExposure(tool))).map(tool=>tool.name),availableTools,
    toolMetadata:readExtensionToolMetadata(admitted,availableTools)};
}
/** Explicit mutation uses the existing configured catalogue and session-only persistence. */
export async function applyAgentSelection(services:SelectionServices,session:Session,change:ExtensionHostSelectionChange,signal:AbortSignal,base?:Pick<ExtensionHostSelectionState,'provider'|'model'>,isCurrent?:()=>boolean):Promise<boolean> {
  const cwd=session.cwd;if(!cwd)return false;
  const before={model:session.model,provider:session.providerConfig?.type,thinking:session.thinking};
  const current=()=>isCurrent?.()!==false&&!signal.aborted&&services.sessionManager.get(session.id)===session&&session.cwd===cwd
    &&session.model===before.model&&session.providerConfig?.type===before.provider&&session.thinking===before.thinking;
  if(!current())return false;
  const effective=()=>resolveEffectiveConfiguration(services,{projectId:session.workspaceId,sessionId:session.id,session});
  if(change.kind==='tools')return false; // The runtime owns admitted declaration selection, not configuration writes.
  const state=readAgentSelection(services,session,base);
  if(change.kind==='model'){
    const selected=services.resolveProvider(change.provider),catalogue=services.isolated
      ? services.modelCatalog.readSessionCatalog(services.extensionRegistry) : await services.modelCatalog.getCatalog(false);
    const entry=catalogue.find(provider=>provider.provider===change.provider)?.models.find(model=>model.id===change.model);
    if(!current()||!entry?.available||!selected?.validateConfig()||services.resolveProvider(change.provider)!==selected)return false;
    const config=effective(),known=new Set(catalogue.flatMap(provider=>provider.models.map(model=>model.key))),enabled=config.values.enabledModels;
    if(enabled&&!enabled.includes(entry.key)&&!(!known.has(entry.id)&&enabled.includes(entry.id)))return false;
    if(config.provenance.provider?.scope==='environment'&&config.values.provider!==change.provider
      ||config.provenance.model?.scope==='environment'&&config.values.model!==change.model)return false;
    const thinking=clampPublishedThinkingLevel(state.thinking,getSupportedThinkingLevels(change.provider,change.model,services.extensionRegistry.virtualModels,selected));
    if(config.provenance.thinking?.scope==='environment'&&config.values.thinking!==thinking)return false;
    if(await services.workspaceManager.resolve(cwd,{kind:'directory'})!==cwd||!await services.trustManager.isTrusted(cwd)||!current()
      ||JSON.stringify(effective())!==JSON.stringify(config)||services.resolveProvider(change.provider)!==selected||!selected.validateConfig())return false;
    await services.sessionManager.update(session.id,{providerConfig:{type:change.provider,model:change.model},model:change.model,thinking});return true;
  }
  const selected=services.resolveProvider(state.provider);if(!selected?.validateConfig())return false;
  const thinking=clampPublishedThinkingLevel(change.level,getSupportedThinkingLevels(state.provider,state.model,services.extensionRegistry.virtualModels,selected));
  const config=effective();if(config.provenance.thinking?.scope==='environment'&&config.values.thinking!==thinking)return false;
  if(!current())return false;await services.sessionManager.update(session.id,{thinking});return true;
}
