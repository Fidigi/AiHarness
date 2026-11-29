import { useLayoutEffect, useRef, useState } from 'react';
import { useI18n } from '../hooks/useI18n';
import { enrollExtensionOAuth, getExtensionOAuthChoices, type ExtensionOAuthChoice } from '../services/api';
import { useSessionStore } from '../store/session-store';
import { providerSettingsMessage } from './provider-settings-messages';

/** This panel owns its request only while open in the initiating Settings view. */
export function ExtensionOAuthSettings({ sessionId }: { sessionId:string }) {
  const {locale,t}=useI18n();
  const [open,setOpen]=useState(false);
  return <details onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary>{providerSettingsMessage(locale,'extensionOAuth')}</summary>
    {open && <ExtensionOAuthChooser sessionId={sessionId} cancelLabel={t('common.cancel')} />}
  </details>;
}

function ExtensionOAuthChooser({sessionId,cancelLabel}:{sessionId:string;cancelLabel:string}) {
  const {locale}=useI18n(), label=(key:Parameters<typeof providerSettingsMessage>[1])=>providerSettingsMessage(locale,key);
  const [choices,setChoices]=useState<ExtensionOAuthChoice[]>(),[selected,setSelected]=useState(''),[result,setResult]=useState<'enrolled'|'failed'>();
  const [busy,setBusy]=useState(false),request=useRef<AbortController|undefined>(undefined);
  useLayoutEffect(()=>{
    const controller=new AbortController();
    void getExtensionOAuthChoices(controller.signal).then(reply=>{
      if(controller.signal.aborted)return;
      if(reply.success && Array.isArray(reply.data))setChoices(reply.data);
      else setResult('failed');
    });
    return ()=>{controller.abort();request.current?.abort();request.current=undefined;};
  },[sessionId]);
  const choice=choices?.find(row=>row.generation===selected);
  const enroll=async()=>{
    if(!choice || request.current || useSessionStore.getState().activeSessionId!==sessionId)return;
    if(!window.confirm(`${label('extensionOAuthConfirm')} (${choice.id})`))return;
    const controller=request.current=new AbortController();setBusy(true);setResult(undefined);
    const reply=await enrollExtensionOAuth(choice,sessionId,controller.signal);
    if(request.current!==controller || controller.signal.aborted || useSessionStore.getState().activeSessionId!==sessionId)return;
    request.current=undefined;setBusy(false);setResult(reply.success && reply.data?.id===choice.id && reply.data.state==='enrolled'?'enrolled':'failed');
  };
  if(result)return <p role="status">{label(result==='enrolled'?'extensionOAuthEnrolled':'failed')}</p>;
  if(!choices?.length)return <p role="status">{label(choices?'extensionOAuthEmpty':'extensionOAuthLoading')}</p>;
  return <div>
    <label>{label('extensionOAuthChoice')} <select value={selected} disabled={busy} onChange={event=>setSelected(event.target.value)}>
      <option value="" />
      {choices.map(row=><option key={row.generation} value={row.generation}>{row.name} ({row.id})</option>)}
    </select></label>
    <button type="button" disabled={!choice || busy} onClick={()=>void enroll()}>{label('extensionOAuthEnroll')}</button>
    {busy && <button type="button" onClick={()=>{request.current?.abort();request.current=undefined;setBusy(false);}}>{cancelLabel}</button>}
  </div>;
}
