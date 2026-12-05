import {
  assertCompactionTranscript,
  copyCompactionResponse,
  getSummaryModelMessages,
  normalizeProviderUsage,
  prepareCompactionContext,
  readCompactionSummary,
  type AiProvider,
  type ExtensionDirectChatHost,
  type Session,
} from '@ai-harness/core';
import type { RuntimeServices } from './services.js';

interface CompactionRequest {
  providerName: string;
  provider: AiProvider;
  model?: string;
  instruction?: string;
}

/** Shared manual path: the source stays reserved until physical work settles. */
export async function compactSession(
  services: RuntimeServices, session: Session, signal: AbortSignal,
  resolveRequest: () => CompactionRequest,
  admission?: { transport: ExtensionDirectChatHost; authorize(): boolean | Promise<boolean>; commit(): void },
): Promise<{summary:string;tokensBefore:number;tokensAfter:number;tokensSaved:number}> {
  const manager=services.sessionManager, sessionId=session.id;
  const registry=services.agentRuntime.getSessionExtensionRegistry(sessionId);
  const redactText=services.redactText.bind(services),redactJson=services.redactJson.bind(services),recordUsage=services.recordUsage.bind(services);
  const publish=services.agentRuntime.publishSessionEvent.bind(services.agentRuntime);
  const aborted=Object.getOwnPropertyDescriptor(AbortSignal.prototype,'aborted')!.get!.bind(signal);
  const checkCancellation=()=>{if(aborted())throw new DOMException('Compaction cancelled','AbortError');};
  checkCancellation();
  const release=services.agentRuntime.reserveManualCompaction(session);
  if(!release)throw Object.assign(new Error('La session est occupée.'),{status:409,code:'SESSION_BUSY'});
  let reportFailure=!admission;
  let observeFailure:ReturnType<typeof manager.captureManualCompactionFailure>|undefined;
  try {
    const source=manager.captureCompactionSource(sessionId);
    if(!source)throw new Error('Compaction context or policy changed.');
    const preparation=session.messages.length>=4 && prepareCompactionContext(manager,sessionId);
    if(!preparation){
      reportFailure=false;
      throw Object.assign(new Error(session.messages.length<4?'Au moins quatre messages sont requis.':'No complete context prefix to compact.'),{status:400});
    }
    assertCompactionTranscript(preparation.toCompact);
    const before=manager.getTokenCount(sessionId),firstKeptEntryId=preparation.firstKeptEntryId;
    const retainedEstimate=Math.ceil(preparation.keptMessages.reduce((sum,message)=>sum+message.content.length,0)/4);
    const {providerName,provider,model,instruction:rawInstruction}=resolveRequest();
    const instruction=redactText(rawInstruction??'Summarize concisely while preserving decisions, constraints, commands, and unresolved work.');
    const requestedModel=model?redactText(model):undefined;
    const summaryMessages=redactJson(getSummaryModelMessages(preparation.toCompact));
    assertCompactionTranscript(summaryMessages);
    const validateBinding=()=>{
      if(services.sessionManager!==manager || services.agentRuntime.getSessionExtensionRegistry(sessionId)!==registry)throw new Error('Compaction context or policy changed.');
    };
    validateBinding();checkCancellation();
    reportFailure=false;
    if(admission && !await admission.authorize())throw new Error('Compaction context or policy changed.');
    const supplied=await manager.checkManualCompaction(source,firstKeptEntryId,signal);
    validateBinding();checkCancellation();
    reportFailure=true;
    observeFailure=manager.captureManualCompactionFailure(session,signal,()=>services.sessionManager===manager
      &&services.agentRuntime.getSessionExtensionRegistry(sessionId)===registry);
    publish(sessionId,'compaction.started',{tokensBefore:before});
    if(admission && !await admission.authorize())throw new Error('Compaction context or policy changed.');
    validateBinding();checkCancellation();
    const rawSummaryResponse=supplied===undefined?await registry.chat(provider,summaryMessages,{
      model:requestedModel,sessionId,systemPrompt:`You summarize an agent conversation. ${instruction}`,
      tools:[],maxTokens:4096,signal,...(admission?{maxRetries:0}:{}),
    },name=>services.resolveProvider(name,registry),admission?.transport??services.createDirectChatHost?.(provider,providerName,sessionId)):{content:supplied};
    const content=Object.getOwnPropertyDescriptor(rawSummaryResponse,'content');
    if(content && 'value' in content && typeof content.value==='string' && !content.value.trim())throw new Error('Le provider a renvoyé un résumé vide.');
    const summaryResponse=redactJson(copyCompactionResponse(rawSummaryResponse));
    if(summaryResponse.usage)recordUsage(summaryResponse.provider??providerName,summaryResponse.model??requestedModel,summaryResponse.usage);
    if(!summaryResponse.content.trim())throw new Error('Le provider a renvoyé un résumé vide.');
    let summary=readCompactionSummary(summaryResponse).trim();
    let afterEstimate=Math.ceil(summary.length/4)+retainedEstimate;
    validateBinding();
    await manager.applyCompaction(sessionId,summary,firstKeptEntryId,{
      instruction,tokensBefore:before,tokensAfter:afterEstimate,
      ...(supplied===undefined?{provider:summaryResponse.provider??providerName,model:summaryResponse.model??requestedModel,
        usage:normalizeProviderUsage(summaryResponse.usage)}:{}),
    },{signal,source},admission && {authorize:admission.authorize,commit:()=>{validateBinding();admission.commit();}});
    summary=typeof session.metadata?.compactionSummary==='string'?session.metadata.compactionSummary:summary;
    afterEstimate=(session.metadata?.compactionStats as {tokensAfter?:number}|undefined)?.tokensAfter??afterEstimate;
    const counts={tokensBefore:before,tokensAfter:afterEstimate,tokensSaved:Math.max(0,before-afterEstimate)};
    publish(sessionId,'compaction.completed',counts);
    return {summary,...counts};
  } catch(error) {
    await observeFailure?.(error);
    if(reportFailure)publish(sessionId,'compaction.failed',{message:admission?'Command compaction failed.':redactText(error instanceof Error?error.message:'Compaction failed')});
    throw error;
  } finally {release();}
}
