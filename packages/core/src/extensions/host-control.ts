import path from 'node:path';
import { bindExtensionHostEditor, type ExtensionHostEditor } from './host-editor.js';
import { bindExtensionHostSelection, type ExtensionHostSelection } from './host-selection.js';
import { bindExtensionHostActivity, type ExtensionHostActivity } from './host-activity.js';
import { bindExtensionHostContext, type ExtensionHostContext } from './host-context.js';
import { bindExtensionHostSession, type ExtensionHostSession } from './host-session.js';
import type { ExtensionHostUsage } from './host-usage.js';
import { awaitAgentAdmission } from '../agent/prestart-admission.js';
import { copySessionCustomValue } from '../sessions/session-custom-data.js';
import { ownMessageBlocks, type InputMessageBlock } from '../sessions/message-blocks.js';

export interface ExtensionCustomMessagePresentation { display?: boolean; details?: unknown }

export type ExtensionHostMessage =
  | { kind: 'user'; content: string; blocks?: InputMessageBlock[]; delivery?: 'steer' | 'followUp' }
  | ({ kind: 'custom'; type: string; content: string; blocks?: InputMessageBlock[]; triggerTurn?: boolean; delivery?: 'steer' | 'followUp' | 'nextTurn' } & ExtensionCustomMessagePresentation);
export interface ExtensionHostScope { readonly sessionId: string; readonly cwd: string }
export interface ExtensionHostActionOptions { signal?: AbortSignal }
/** Accepted means host admission, never model completion or durable stop settlement. */
export interface ExtensionHostActionResult { readonly status: 'accepted' | 'refused' | 'cancelled' | 'failed' }
export type ExtensionHostThemeResult = {readonly status:'refused'|'cancelled'|'failed'}
  | {readonly status:'accepted'; readonly current:string; readonly names:readonly string[]};
export interface ExtensionHostTheme {
  read(options?: ExtensionHostActionOptions): Promise<ExtensionHostThemeResult>;
  select(name: string, options?: ExtensionHostActionOptions): Promise<ExtensionHostActionResult>;
}
export interface ExtensionHostControl {
  readonly scope: ExtensionHostScope;
  readonly selection?: ExtensionHostSelection;
  readonly activity?: ExtensionHostActivity;
  readonly context?: ExtensionHostContext;
  readonly editor?: ExtensionHostEditor;
  /** Optional terminal presentation control, not a settings writer or a file selector. */
  readonly theme?: ExtensionHostTheme;
  /** Host supplies this only for user-initiated extension commands, never model/tool contexts. */
  readonly session?: ExtensionHostSession;
  /** Explicit user command only; report work not already accounted by the host. */
  readonly recordExternalUsage?: ExtensionHostUsage;
  /** Explicit normal MCP admission/refresh, never a model turn or a connection-success promise. */
  refreshMcp?(options?: ExtensionHostActionOptions): Promise<ExtensionHostActionResult>;
  send(message: ExtensionHostMessage, options?: ExtensionHostActionOptions): Promise<ExtensionHostActionResult>;
  stop(options?: ExtensionHostActionOptions): Promise<ExtensionHostActionResult>;
}
export interface ExtensionHostControlOptions {
  /** Host must supply its canonical admitted workspace and exact session, never a client-selected scope. */
  scope: ExtensionHostScope;
  signal: AbortSignal;
  authorize(scope: ExtensionHostScope, signal: AbortSignal): boolean | Promise<boolean>;
  /** Recheck scope/lifetime at actual queue/run admission; return false for inadmissible state. */
  send(message: ExtensionHostMessage, scope: ExtensionHostScope, signal: AbortSignal): boolean | Promise<boolean>;
  /** Stop only the captured host run for this scope, never a process or replacement run. */
  stop(scope: ExtensionHostScope, signal: AbortSignal): boolean | Promise<boolean>;
  refreshMcp?(scope: ExtensionHostScope, signal: AbortSignal): boolean | Promise<boolean>;
}

function copyMessage(value: ExtensionHostMessage): ExtensionHostMessage {
  const message = copySessionCustomValue(value, 4 * 1024 * 1024, true) as ExtensionHostMessage;
  if (!message || typeof message !== 'object' || Array.isArray(message)
    || typeof message.content !== 'string' || message.content.includes('\0')) throw new Error('Invalid host message.');
  const keys = message.kind === 'user' ? ['kind','content','blocks','delivery'] : ['kind','type','content','blocks','triggerTurn','delivery','display','details'];
  if (Object.keys(message).some(key => !keys.includes(key))
    || message.kind !== 'user' && message.kind !== 'custom'
    || message.delivery !== undefined && !['steer','followUp',...(message.kind === 'custom' ? ['nextTurn'] : [])].includes(message.delivery)
    || message.kind === 'custom' && (typeof message.type !== 'string' || !/^[a-zA-Z][a-zA-Z0-9:_.-]{0,127}$/.test(message.type)
      || message.triggerTurn !== undefined && typeof message.triggerTurn !== 'boolean'
      || message.display !== undefined && typeof message.display !== 'boolean')) throw new Error('Invalid host message.');
  const {blocks:rawBlocks,...textMessage}=message;
  copySessionCustomValue(textMessage,64*1024);
  const blocks=rawBlocks===undefined?undefined:ownMessageBlocks(rawBlocks);
  const richText=blocks?.filter(block=>block.type==='text').map(block=>block.text).join('\n');
  const content=richText?.trim()?richText:message.content.trim()?message.content:blocks?.some(block=>block.type==='image')?'[Image]':'';
  if(!content.trim()||content.includes('\0'))throw new Error('Invalid host message.');
  copySessionCustomValue({...textMessage,content},64*1024);
  if(blocks){for(const block of blocks)Object.freeze(block);Object.freeze(blocks);}
  return Object.freeze({ ...textMessage,content,...(blocks?{blocks}:{}) });
}

/** Explicit host composition only. No runtime, credentials, queue, file or model is discovered here. */
export function createExtensionHostControl(options: ExtensionHostControlOptions): ExtensionHostControl {
  const scope = Object.freeze({ sessionId: options.scope.sessionId, cwd: options.scope.cwd });
  if (typeof scope.sessionId !== 'string' || !scope.sessionId || scope.sessionId.length > 256 || /[\u0000-\u001f\u007f]/.test(scope.sessionId)
    || typeof scope.cwd !== 'string' || !path.isAbsolute(scope.cwd) || scope.cwd.length > 4096 || scope.cwd.includes('\0')) throw new Error('Invalid host scope.');
  const lifetime = options.signal, authorize = options.authorize, send = options.send, stop = options.stop, refreshMcp = options.refreshMcp;
  const act = async (message: ExtensionHostMessage | undefined, actionOptions?: ExtensionHostActionOptions, refresh = false): Promise<ExtensionHostActionResult> => {
    const signal = actionOptions?.signal ? AbortSignal.any([lifetime, actionOptions.signal]) : lifetime;
    if (signal.aborted) return { status: 'cancelled' };
    let copied: ExtensionHostMessage | undefined;
    try { copied = message === undefined ? undefined : copyMessage(message); }
    catch { return { status: 'refused' }; }
    try {
      if (await awaitAgentAdmission(() => authorize(scope, signal), signal) !== true) return { status: 'refused' };
      if (signal.aborted) return { status: 'cancelled' };
      const accepted = await awaitAgentAdmission(() => copied ? send(copied, scope, signal) : refresh ? refreshMcp!(scope, signal) : stop(scope, signal), signal);
      return { status: accepted === true ? 'accepted' : 'refused' };
    } catch { return { status: signal.aborted ? 'cancelled' : 'failed' }; }
  };
  return Object.freeze({ scope, ...(refreshMcp?{refreshMcp:(actionOptions?:ExtensionHostActionOptions)=>act(undefined,actionOptions,true)}:{}), send: (message: ExtensionHostMessage, actionOptions?: ExtensionHostActionOptions) => {
    // Missing JS input must never become the stop action.
    if (message === undefined) return Promise.resolve<ExtensionHostActionResult>({ status: 'refused' });
    return act(message, actionOptions);
  }, stop: (actionOptions?: ExtensionHostActionOptions) => act(undefined, actionOptions) });
}

/** Registry-only ownership wrapper; host admission and current-run capture remain the adapter's responsibility. */
export function bindExtensionHostControl(host: ExtensionHostControl, scope: ExtensionHostScope, lifetime: AbortSignal): ExtensionHostControl {
  const captured = Object.freeze({ sessionId: scope.sessionId, cwd: scope.cwd });
  const same = host.scope.sessionId === captured.sessionId && host.scope.cwd === captured.cwd;
  const signal = (options?: ExtensionHostActionOptions) => options?.signal ? AbortSignal.any([lifetime, options.signal]) : lifetime;
  const { theme, recordExternalUsage } = host;
  const ownedAction = <T extends ExtensionHostActionResult>(act: (options: ExtensionHostActionOptions) => Promise<T>, options?: ExtensionHostActionOptions) =>
    lifetime.aborted ? Promise.resolve({status:'cancelled' as const})
      : same ? act({signal:signal(options)}) : Promise.resolve({status:'refused' as const});
  return Object.freeze({ scope: captured,
    ...(theme ? {theme:Object.freeze({
      read:(options?:ExtensionHostActionOptions)=>ownedAction(owned=>theme.read(owned),options),
      select:(name:string,options?:ExtensionHostActionOptions)=>ownedAction(owned=>theme.select(name,owned),options),
    })} : {}),
    ...(recordExternalUsage ? {recordExternalUsage: ((receipt, options) => ownedAction(owned => recordExternalUsage(receipt, owned),options)) as ExtensionHostUsage} : {}),
    ...(host.refreshMcp?{refreshMcp:(options?:ExtensionHostActionOptions)=>lifetime.aborted?Promise.resolve<ExtensionHostActionResult>({status:'cancelled'}):same?host.refreshMcp!({signal:signal(options)}):Promise.resolve<ExtensionHostActionResult>({status:'refused'})}:{}),
    ...(host.selection ? {selection:bindExtensionHostSelection(host.selection,captured,lifetime,host.scope)} : {}),
    ...(host.activity ? {activity:bindExtensionHostActivity(host.activity,captured,lifetime,host.scope)} : {}),
    ...(host.context ? {context:bindExtensionHostContext(host.context,captured,lifetime,host.scope)} : {}),
    ...(host.editor ? {editor:bindExtensionHostEditor(host.editor,captured,lifetime,host.scope)} : {}),
    ...(host.session ? {session:bindExtensionHostSession(host.session,captured,lifetime,host.scope)} : {}),
    send: (message: ExtensionHostMessage, options?: ExtensionHostActionOptions) => lifetime.aborted ? Promise.resolve<ExtensionHostActionResult>({ status: 'cancelled' })
      : same ? host.send(message, { signal: signal(options) }) : Promise.resolve<ExtensionHostActionResult>({ status: 'refused' }),
    stop: (options?: ExtensionHostActionOptions) => lifetime.aborted ? Promise.resolve<ExtensionHostActionResult>({ status: 'cancelled' })
      : same ? host.stop({ signal: signal(options) }) : Promise.resolve<ExtensionHostActionResult>({ status: 'refused' }),
  });
}
