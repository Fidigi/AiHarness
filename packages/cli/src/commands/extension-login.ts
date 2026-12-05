import { getPublishedProviders, ProviderFactory } from '@ai-harness/core';
import type { CommandContext } from './handler.js';
import { terminalText } from '../tui/terminal-text.js';

/** Interactive extension login only. Never bind a native issuer or replace a stored account. */
export async function chooseExtensionLogin(ctx: CommandContext): Promise<string | undefined> {
  const registry=ctx.extensionRegistry, request=ctx.requestInteraction, privateInput=ctx.requestPrivateInput, credentials=ctx.credentialService;
  const id=ctx.currentSessionId, cwd=ctx.cwd, source=id && ctx.sessionManager.get(id);
  if(!id || !source || source.cwd!==cwd || !registry || !request || !ctx.signal || !ctx.providerLifetime || !credentials?.hasPersistentStore())return;
  const signal=AbortSignal.any([ctx.signal,ctx.providerLifetime,AbortSignal.timeout(300_000)]);
  const control=ctx.createHostControl?.(signal), activity=control?.activity;
  if(!activity || control?.scope.sessionId!==id || control.scope.cwd!==cwd)return;
  let selectedCurrent: (()=>boolean) | undefined;
  const current=()=>!signal.aborted && ctx.currentSessionId===id && ctx.cwd===cwd && source.cwd===cwd && ctx.sessionManager.get(id)===source && ctx.credentialService===credentials;
  const authorize=async()=>current() && (await activity.read({signal})).status==='accepted' && current() && (selectedCurrent?.()??true);
  const safe=(text:string)=>terminalText(credentials.redactor.redact(ctx.redactText?.(text)??text));
  const definitions=registry.getProviderDefinitions();
  const choices=registry.captureOAuthLogins({scope:{sessionId:id,cwd},signal,authorize,
    enroll:text=>{credentials.redactor.add(text);ctx.enrollProviderCredential?.(text);},
    notify:text=>{ctx.terminal.writeOutput(safe(text));},
    ...(privateInput?{prompt:async(text:string,signal:AbortSignal)=>{
      const answer=await privateInput(safe(text),signal);if(answer===undefined)throw Error('Login cancelled.');return answer;
    }}:{}),
  }).flatMap(choice=>{
    const provider=ctx.providers.get(choice.id);
    if(!provider || registry.isProviderBase(provider) || ProviderFactory.isBuiltin(choice.id) || getPublishedProviders().includes(choice.id)
      || !definitions.some(row=>row.type===choice.id && row.extensionId===choice.extensionId && !row.definition.overlay))return [];
    const lease=registry.captureProviderLease(provider);
    return [{choice,current:()=>{lease();return !choice.signal.aborted && ctx.providers.get(choice.id)===provider;}}];
  });
  if(!choices.length)return;
  if(!await authorize())return 'Connexion refusée.';
  const pick=await request({kind:'select',title:'Connexion OAuth d’extension',options:choices.map(({choice})=>({value:choice.id,label:`${choice.id} — ${safe(choice.name)}`})),signal});
  const selected=!pick.cancelled && choices.find(({choice})=>choice.id===pick.value);
  if(!selected)return 'Connexion annulée.';
  const {choice}=selected;selectedCurrent=selected.current;
  if(!await authorize())return 'Connexion refusée.';
  const confirm=await request({kind:'confirm',title:`Enregistrer un nouvel identifiant OAuth chiffré pour ${choice.id} ?`,signal:choice.signal});
  if(confirm.cancelled || confirm.value!==true || !await authorize())return 'Connexion annulée.';
  const publish=await credentials.prepareOAuthLogin(choice.id,choice.signal,{requireAbsent:true});
  const credential=await choice.login();
  if(!await authorize())return 'Connexion refusée.';
  await publish(credential);
  return `Authentification OAuth réussie pour ${choice.id}.`;
}
