import type { SessionManager } from '../sessions/session-manager.js';
import { copyExternalUsageReceipt, type ExternalUsageReceipt } from '../sessions/external-usage.js';
import type { ExtensionHostActionOptions, ExtensionHostActionResult, ExtensionHostScope } from './host-control.js';

export type ExtensionHostUsage = (receipt: ExternalUsageReceipt, options?: ExtensionHostActionOptions) => Promise<ExtensionHostActionResult>;

/** Explicit SDK/native composition. No provider, callback discovery or model authority. */
export function createExtensionHostUsage(options: {
  scope: ExtensionHostScope; sessionManager: SessionManager; signal: AbortSignal;
  authorize(scope: ExtensionHostScope, signal: AbortSignal): boolean | Promise<boolean>;
}): ExtensionHostUsage {
  const { sessionManager, signal:owner, authorize } = options;
  const scope = Object.freeze({sessionId:options.scope.sessionId,cwd:options.scope.cwd});
  const source = sessionManager.get(scope.sessionId);
  return async (value, caller) => {
    const signal = caller?.signal ? AbortSignal.any([owner,caller.signal]) : owner;
    if (signal.aborted) return {status:'cancelled'};
    const current = () => !signal.aborted && source && sessionManager.get(scope.sessionId) === source && source.cwd === scope.cwd;
    if (!source || !current()) return {status:'refused'};
    let receipt: ExternalUsageReceipt;
    try { receipt = copyExternalUsageReceipt(value); }
    catch { return {status:'refused'}; }
    try {
      const accepted = await sessionManager.recordExternalUsage(source, receipt, {signal,
        authorize: async () => !!current() && await authorize(scope,signal) && !!current(),
      });
      return {status:accepted?'accepted':signal.aborted?'cancelled':'refused'};
    } catch { return {status:signal.aborted?'cancelled':'failed'}; }
  };
}
