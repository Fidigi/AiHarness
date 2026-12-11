# Extension Safety

> **Navigation:** Read [project-map.md](../../project-map.md) first, then the [extensions overview](./extensions.md) for shared entry points and contracts.

## Overview

Owns extension security invariants and shared extension tests/change guidance. Historical evidence does not replace current-checkout validation.

## Security Invariants

- Treat every extension and package as executable code.
- Require project trust before exposing or loading project code/resources.
- Keep catalogue reads side-effect free and diagnostics free of source bodies, command output, and secrets.
- Preserve registration ownership so unload removes every command/tool/provider/UI/hook/listener.
- Pass cancellation to active tool and interaction work.
- Validate package source, bounded manifests/state, package-relative filters, symlinks, and rollback before changing active state.
- Serialize CLI/Server mutations with the Core heartbeat lock and owner-only atomic state writes; group activation remains bounded, uses one write, and returns value-free per-entry failures.

## Associated Tests

- `packages/core/src/mcp/registered-servers.test.ts`, `oauth-provider-factory.test.ts` in the same directory — owner/schema/bounds, passive file precedence, all-session retirement, late response/connection, loader trust/rollback and OAuth generation isolation; emitted CLI `cli/mcp-resources-process.test.ts`, Server `api/mcp-content-http.test.ts`, installed public consumers and `e2e/mcp-resources-live.spec.ts` separately cover their real host boundaries

- `packages/server/src/api/session-notice-process.test.ts` — public Core/real built Server process coverage for completed/failed/stopped session-command notice correlation, active correlation and captured tool callbacks over HTTP/SSE; not browser queue delivery
- Core `extensions/{session-branch-hooks,session-summary-hooks}.test.ts`, `sessions/{session-branch-admission,session-branch-hooks,session-summary-hooks}.test.ts` and `sdk/session-branch-hooks.test.ts` — ordered admission/override validation, ignored callbacks, bounded leases/generations/reentrancy, borrowed lifecycle and durable publication ownership
- CLI `rpc/{session-branch-lifecycle,session-branch-ui,session-summary-hooks}.test.ts`, `cli/session-branch-terminal-process.test.ts` and installed executable consumers — actual RPC/terminal publication versus cancellation, explicit global overrides and startup veto
- Core `extensions/execution-hooks.test.ts`, `sdk/execution-hooks.test.ts`, actual CLI `cli/extension-execution-process.test.ts`, installed consumers and Server `api/extension-execution-http.test.ts` — ordered owned transformations, typed custom continuation, budget/veto/error/abort/generation/reentrancy and authentic accounting across hosts
- `packages/core/src/extensions/extension-registry.test.ts` — API version, ownership, hooks, tools, providers, UI and atomic replacement
- `packages/core/src/agent/runtime-interaction-queue.test.ts` and `runtime-interaction-process.test.ts` — order, updates, exactly-once settlement, bounds, signal/deadline and original subprocess controls
- `packages/server/src/api/{interaction-queue-http,queue-reconciliation-http,queue-generation-http,queue-generation-process}.test.ts` — latest-schema HTTP validation, stop accounting before terminal replay, same-cwd preservation and revocation while the run remains active
- `packages/core/src/tools/{tool-search,codemode}.test.ts` — deferred/script-only exposure, BM25 ranking, activation/store provenance, bounded QuickJS, policy revalidation and branch restoration
- `packages/cli/src/extensions/extension-loader.test.ts` — explicit path parsing and loader behavior
- Core `extensions/module-entry-resolution.test.ts`, CLI `cli/module-entry-process.test.ts`, Server `api/module-entry-process.test.ts` — main/suffix selection, exact boundaries, independent alias and dedup proofs, automatic-directory conservation, actual source/mode/startup paths, PTY reselection, nested descriptor race and real HTTP/tool/rollback behavior
- Core `extensions/native-module-alias-process.test.ts`, CLI `cli/native-module-alias-process.test.ts` and Server `api/native-module-alias-process.test.ts` — actual host/foreign namespace identity, CJS fast-cache and cached transitive conservation, pending/disposal/rollback ownership, exact bounds, foreign adapters, all native formats/modes/startup paths, real PTYs and HTTP tool/cleanup
- Core `extensions/module-manifest.test.ts`, CLI `cli/extension-manifests-process.test.ts` and the Server manifest variant — native namespace selection, literal containment and no-fallback bounds, all directory source/mode/startup combinations, genuine PTY metadata reload, actual descriptor-open replacement refusal and HTTP ownership conservation
- Core `extensions/typescript-modules.test.ts`, CLI `cli/typescript-extensions-process.test.ts` and Server `api/typescript-extensions-process.test.ts` — typed formats/alias/dependency execution, all source/mode/startup combinations, declarations/trust/suppression, genuine PTY and descriptor-replacement proof, public emitted Core and real Server HTTP/tool generations
- `packages/core/src/extensions/builtin-extensions.test.ts`, Core `mcp/session-host.test.ts` and CLI `cli/builtin-extensions-process.test.ts` — policy precedence/bounds/trust, synchronous retirement, real stdio hosting, all three emitted modes, suppressed global/project/settings/environment/package imports, explicit preservation, genuine PTY reload and strict external public consumers
- `packages/core/src/extensions/extension-selectors.test.ts` — actual-file glob/exact selection, trust, literal paths/bases and scoped-input validation, stable files, operation/file/depth bounds and managed-generation preservation
- `packages/cli/src/cli/extension-selectors-process.test.ts` — emitted print/JSON/RPC global/project selection and refusal, single startup import and provider hooks, genuine Linux PTY selector reload/agent-directory conservation and public declaration/emitted Core reload outside the checkout
- `packages/core/src/plugins/plugin-service.test.ts` — source validation, filters, trust, bounded one-write group activation, partial outcomes, concurrency, inventory and transactional package state; real npm/pnpm/Bun prebuilt/Git builds, ordinary dependencies, absent installed peer/dev packages, exact emitted Core identity, CLI effects and failed/cancelled-build recovery
- `packages/cli/src/cli/{package-command,invocation}.test.ts` — strict command parsing and real package resource startup
- `packages/server/src/web-server.test.ts` — plugin/reload HTTP, trust and runtime integration
- `e2e/settings.spec.ts` — package administration flows
- `e2e/chat.spec.ts` and `e2e/accessibility.spec.ts` — widgets, interactions, focus and response handling
- `packages/web/src/components/extension-interaction-dialog.test.ts` — native declarative fields, inert output, CSS ownership, transport-only abort, bilingual cached-failure copy and compatible drafts
- `e2e/interaction-single-asset-load.spec.ts` with `interaction-asset-load.config.ts` — actual production JS/CSS delay/refusal, cached reload, singular head/draft lifetime, held-response retirement, IME and newer-focus/coarse-pointer controls; controlled API fixtures
- `e2e/interaction-queue.spec.ts`, `interaction-admission.spec.ts`, `interaction-asset-load.spec.ts` and `queue-reconciliation.spec.ts` — ordered queue/attention, stale response/Stop retirement, bootstrap and full-address ownership, optional assets and App discovery guards with controlled HTTP/SSE
- `e2e/interaction-live-boundary.spec.ts` — real extension/runtime/HTTP latest-schema rejection and form response/cancellation through the mock provider
- `tests/functional-parity/functional-parity.test.ts` — native extension positive/negative fixtures, RPC interaction and public type/runtime probes

## Common Changes

### Add an extension registration

Change Core contracts/registry/public exports, both runtime compositions, cleanup/rollback tests, and declarative Web handling only if browser-visible.

### Change interaction lifecycle

Keep contracts in Core's `extensions/extension-registry.ts` and `agent/{events,interaction-handle,runtime}.ts`; preserve compatibility snapshots, capability ownership, original deadlines and active-run epoch tests. Revalidate genuine installed declarations/runtime and unchanged CLI/RPC goldens. Do not infer browser queue acceptance from Core/Server tests. Preserve the optional renderer's local loading/error, cached-reload warning, transport retirement, IME and initial/return-focus controls; validate the genuine production assets and unchanged mobile interaction journeys.

### Change module discovery

Update the Core loader and CLI/Server configuration. Test bounds, symlinks, trust, duplicate ownership, failed generations, and workspace switching.

### Change plugin administration

Update Core package metadata types, Server service/routes, Web API/settings, auth capability tests, rollback tests, and human extension documentation together.

## Related Domains

- [`codemode.md`](./codemode.md) — hosted nested calls and model-only/script-only boundaries
- [`providers.md`](../providers/providers.md) — extension provider factories and provider hooks
- [`server-api.md`](../server/server-api.md) — plugin reload and interaction endpoints
- [`security.md`](../security/security.md) — trust, package sources and diagnostics
- [`web-app-architecture.md`](../web/web-app-architecture.md) — declarative rendering and focus behavior
