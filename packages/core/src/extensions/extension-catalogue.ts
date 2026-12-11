import { copySessionCustomValue } from '../sessions/session-custom-data.js';
import type { ExtensionRegistry } from './extension-registry.js';
import type { ExtensionOptionDescriptor } from './startup-options.js';

export interface ExtensionCatalogueCommand {
  readonly name: string;
  readonly description: string;
  readonly usage?: string;
  readonly extensionId?: string;
  readonly source: 'builtin' | 'extension' | 'prompt' | 'skill';
}
export interface ExtensionCatalogueModel { readonly provider: string; readonly id: string; readonly name: string; readonly thinkingLevel?: string }
/** Cached declarations only, never account access or permission to select/execute. */
export interface ExtensionHostCatalogueState {
  readonly commands: readonly ExtensionCatalogueCommand[];
  readonly options: readonly Readonly<ExtensionOptionDescriptor>[];
  /** Null means no ordinarily assembled model catalogue has been captured. */
  readonly models: readonly ExtensionCatalogueModel[] | null;
  readonly modelPatterns: readonly string[];
}
const text=(value:unknown,max=4096):value is string=>typeof value==='string'&&value.length<=max&&!value.includes('\0');
function freeze<T>(value:T):T {
  if(value&&typeof value==='object'){for(const child of Object.values(value))freeze(child);Object.freeze(value);}return value;
}
export function ownExtensionCatalogue(value: ExtensionHostCatalogueState): ExtensionHostCatalogueState {
  const result=copySessionCustomValue(value,4*1024*1024) as ExtensionHostCatalogueState;
  const keys=(value:object,allowed:string[])=>Object.keys(value).every(key=>allowed.includes(key));
  if(!result||!keys(result,['commands','options','models','modelPatterns'])||!Array.isArray(result.commands)||result.commands.length>2000
    ||!Array.isArray(result.options)||result.options.length>256||!Array.isArray(result.modelPatterns)||result.modelPatterns.length>256
    ||result.modelPatterns.some(value=>!text(value,1024))||result.models!==null&&(!Array.isArray(result.models)||result.models.length>10000))throw Error('Invalid catalogue.');
  for(const command of result.commands)if(!command||!keys(command,['name','description','usage','extensionId','source'])||!text(command.name,256)||!command.name||!text(command.description,16384)
    ||command.usage!==undefined&&!text(command.usage,16384)||command.extensionId!==undefined&&!text(command.extensionId,4096)||!['builtin','extension','prompt','skill'].includes(command.source))throw Error('Invalid command metadata.');
  for(const option of result.options)if(!option||!keys(option,['name','extensionId','type','description','default','completions'])||!text(option.name,64)||!text(option.extensionId,4096)||!text(option.description,512)
    ||!['boolean','string'].includes(option.type)||option.default!==undefined&&typeof option.default!==option.type
    ||option.completions!==undefined&&(!Array.isArray(option.completions)||option.completions.length>64||option.completions.some((value:unknown)=>!text(value,256))))throw Error('Invalid option metadata.');
  for(const model of result.models??[])if(!model||!keys(model,['provider','id','name','thinkingLevel'])||!text(model.provider,256)||!text(model.id,512)||!text(model.name,4096)||model.thinkingLevel!==undefined&&!text(model.thinkingLevel,64))throw Error('Invalid model metadata.');
  return freeze(result);
}
/** Registry reads must already be cached data; no factories, models, discovery or option-value reads. */
export function readExtensionCatalogue(registry: ExtensionRegistry, models: readonly ExtensionCatalogueModel[] | null = null,
  modelPatterns: readonly string[] = [], commands?: readonly ExtensionCatalogueCommand[]): ExtensionHostCatalogueState {
  return ownExtensionCatalogue({commands:commands??registry.getCommands().map(row=>({...row,source:'extension' as const})),options:registry.getOptions(),models,modelPatterns});
}
