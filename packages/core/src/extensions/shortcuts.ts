import type { ExtensionRuntimeContext } from './extension-registry.js';
export interface ExtensionShortcut { description:string;handler(context:ExtensionRuntimeContext,signal?:AbortSignal):void|Promise<void> }
/** Native normalized chords, not a foreign keybinding ABI. No bare typing or submission/exit keys. */
export function normalizeExtensionShortcut(value:string):string {
  if(typeof value!=='string'||value.length>64)throw Error('Invalid extension shortcut.');
  const parts=value.toLowerCase().split('+'),key=parts.pop()!,modifiers=new Set(parts);
  if(modifiers.size!==parts.length||parts.some(part=>!['ctrl','alt','shift'].includes(part))||!/^([a-z0-9]|f([1-9]|1\d|2[0-4]))$/.test(key)
    ||!modifiers.has('ctrl')&&!modifiers.has('alt')&&!/^f\d+$/.test(key)||modifiers.has('ctrl')&&['c','d'].includes(key))throw Error('Invalid extension shortcut.');
  return [...modifiers].sort().concat(key).join('+');
}
