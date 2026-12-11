import type { ExtensionRegistry, ExtensionRuntimeContext } from './extension-registry.js';
import type { ShellCommandOperation, ShellCommandReplacement } from '../tools/shell-command-runtime.js';
import { copySessionCustomValue } from '../sessions/session-custom-data.js';
import { AgentAbortError } from '../agent/agent-errors.js';
import { awaitAgentAdmission } from '../agent/prestart-admission.js';

export interface ExtensionShellEvent extends ShellCommandOperation {
  readonly context: ExtensionRuntimeContext;
}

/** Replacement results contain data only, never execution/target/accounting authority. */
export function copyShellReplacement(value: unknown): ShellCommandReplacement {
  const result = copySessionCustomValue(value, 4 * 1024 * 1024) as ShellCommandReplacement;
  if (!result || typeof result !== 'object' || Array.isArray(result)
    || Object.keys(result).some(key => !['exitCode', 'output'].includes(key))
    || !Number.isSafeInteger(result.exitCode) || result.exitCode < 0 || result.exitCode > 255
    || result.output !== undefined && typeof result.output !== 'string') throw new Error('Extension shell result is invalid.');
  return Object.freeze(result);
}

/** Explicit host composition; normal shell admission must be checked again after hooks. */
export async function interceptExtensionShell(registry: ExtensionRegistry, operation: ShellCommandOperation,
  context: ExtensionRuntimeContext, authorize: () => boolean | Promise<boolean>): Promise<ShellCommandReplacement | undefined> {
  const dispatch = registry.captureShellAdmission(operation.cwd), signal = AbortSignal.any([operation.signal, dispatch.signal]);
  try {
    if (context.cwd !== operation.cwd || context.currentSessionId !== operation.sessionId) throw new AgentAbortError();
    if (await awaitAgentAdmission(authorize, signal) !== true) throw new AgentAbortError();
    const result = await dispatch.run({ ...operation, signal, context });
    if (result.cancelled || await awaitAgentAdmission(authorize, result.data.signal) !== true
      || result.data.signal.aborted) throw new AgentAbortError();
    return result.shellResult;
  } catch (error) {
    if (error instanceof AgentAbortError || signal.aborted) throw new AgentAbortError();
    throw new Error('Extension shell hook failed.');
  }
}
