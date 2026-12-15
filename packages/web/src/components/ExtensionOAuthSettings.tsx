import { useLayoutEffect, useRef, useState } from 'react';
import { useI18n } from '../hooks/useI18n';
import { answerExtensionOAuth, enrollExtensionOAuth, getExtensionOAuthChoices, type ExtensionOAuthChoice } from '../services/extension-oauth';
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
    void getExtensionOAuthChoices(sessionId,controller.signal).then(rows=>{
      if(!controller.signal.aborted)setChoices(rows);
    },()=>{if(!controller.signal.aborted)setResult('failed');});
    return ()=>{controller.abort();request.current?.abort();request.current=undefined;};
  },[sessionId]);
  const [prompt,setPrompt]=useState<{id:string;text:string}>(),[notice,setNotice]=useState<string>();
  const choice=choices?.find(row=>row.generation===selected);
  const enroll=async()=>{
    if(!choice || request.current || useSessionStore.getState().activeSessionId!==sessionId)return;
    if(!window.confirm(`${label('extensionOAuthConfirm')} (${choice.id})`))return;
    const controller=request.current=new AbortController();setBusy(true);setResult(undefined);setNotice(undefined);
    let enrolled=false;
    try{
      for await(const frame of enrollExtensionOAuth(choice,sessionId,controller.signal)){
        if(request.current!==controller || useSessionStore.getState().activeSessionId!==sessionId)return;
        if(frame.kind==='prompt')setPrompt(frame);
        else if(frame.kind==='notice')setNotice(frame.text);
        else enrolled=frame.enrolled;
      }
    }catch{enrolled=false; /* The fixed result never includes a remote error or credential. */}
    finally{
      controller.abort();
      if(request.current===controller){request.current=undefined;setBusy(false);setPrompt(undefined);setNotice(undefined);
        if(useSessionStore.getState().activeSessionId===sessionId)setResult(enrolled?'enrolled':'failed');}
    }
  };
  if(result)return <p role="status">{label(result==='enrolled'?'extensionOAuthEnrolled':'failed')}</p>;
  if(!choices?.length)return <p role="status">{label(choices?'extensionOAuthEmpty':'extensionOAuthLoading')}</p>;
  return <div>
    <label>{label('extensionOAuthChoice')} <select value={selected} disabled={busy} onChange={event=>setSelected(event.target.value)}>
      <option value="" />
      {choices.map(row=><option key={row.generation} value={row.generation}>{row.name} ({row.id})</option>)}
    </select></label>
    <button type="button" disabled={!choice || busy} onClick={()=>void enroll()}>{label('extensionOAuthEnroll')}</button>
    {notice && <p role="status">{notice}</p>}
    {prompt && <form key={prompt.id} onSubmit={event=>{
      event.preventDefault();const controller=request.current,input=event.currentTarget.elements.namedItem('answer');
      if(!controller || !(input instanceof HTMLInputElement) || !input.value || useSessionStore.getState().activeSessionId!==sessionId)return;
      const value=input.value;input.value='';setPrompt(undefined);
      void answerExtensionOAuth(prompt.id,value,controller.signal).then(ok=>{if(!ok)controller.abort();},()=>controller.abort());
    }}>
      <label>{prompt.text}<input name="answer" type="password" autoComplete="off" required maxLength={65536}/></label>
      <button type="submit">{label('extensionOAuthAnswer')}</button>
    </form>}
    {busy && <button type="button" onClick={()=>{request.current?.abort();request.current=undefined;setBusy(false);setPrompt(undefined);setNotice(undefined);}}>{cancelLabel}</button>}
  </div>;
}
