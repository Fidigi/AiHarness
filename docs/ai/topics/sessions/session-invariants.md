# Session Invariants

> **Navigation:** Read [project-map.md](../../project-map.md) first, then the [sessions overview](./sessions.md) for shared entry points and contracts.

## Overview

Owns session invariants and the shared persistence test/change inventory. Historical evidence does not replace current-checkout validation.

## Invariants

- Redact provider, tool, extension and shell content before disk or API serialization; stateful redactors join credentials split across chunks.
- After credentials are discovered late, reload and atomically rewrite legacy JSONL so raw and encoded historical values do not survive on disk.
- Round-trip rich blocks, tool metadata, normalized usage/cost, compaction usage, workspace/agent metadata, settings, and parent links.
- Keep message IDs stable across JSONL, API windows, SSE replay, and Web reconciliation.
- Use `SessionManager` for domain mutations; do not mutate its internal maps.
- Treat IDs, imported JSON, cursors, and persisted legacy entries as untrusted input; validate finite non-negative usage fields and never follow a session-file symlink.

## Associated Tests

- Core `sessions/session-branch-admission.test.ts`, `session-branch-hooks.test.ts` and `session-summary-hooks.test.ts` — ordered bounded cancellation/overrides, privacy, captured copies versus stale in-place mutations, ignored callbacks, source/store withdrawal and admitted native/structural writes
- Core `extensions/{session-branch-hooks,session-summary-hooks}.test.ts` and `sdk/session-branch-hooks.test.ts` — generation retirement, independent borrowed leases, capacity/reentrancy and dispose ownership
- CLI `rpc/{session-clone-position,session-branch-lifecycle,session-branch-ui,session-summary-hooks}.test.ts`, `cli/{session-clone-position-process,session-branch-terminal-process}.test.ts` and `tests/functional-parity/installed-executable.test.ts` — exact non-message positions, actual RPC dialog publication and four emitted/installed renderer/persistence lifecycle journeys
- `packages/core/src/sessions/session-manager.test.ts` — JSONL, IDs, 64 MiB/inventory/path bounds, stable reads, atomic rewrites, concurrent independent-store append/save locking, redaction on load, projection-free native hydration, branches, clones and context
- `packages/core/src/sessions/session-accounting.test.ts` — journal/active scopes, unknown/zero/partial costs, nested authority, historic pricing, path failures, summary admission/snapshot/reload/clone and bounded totals
- `packages/core/src/sessions/session-navigation{,-contracts,-budgets,-legacy,-ordering}.test.ts` — optional generation, owned/private custom context, tools/compaction/legacy ancestry, stale/cancelled/failed publication, Unicode/input/output bounds, borrowed stores, rich clones and parent-before-clock ordering
- `packages/cli/src/{commands,rpc}/session-navigation.test.ts` — explicit choice/protocol authority, foreground admission and pre-registration EOF/close retirement
- `packages/cli/src/cli/session-navigation-{process,pty}.test.ts` — actual CLI/local HTTP provider requests, abort/EOF, six regular/fullscreen terminal scenarios; installed consumer also compiles declarations and uses the PATH bin
- `packages/cli/src/{commands/session-management,rpc/session-statistics,cli/session-statistics-process}.test.ts` — actual management/statistics adapters, correlated opt-in versus legacy RPC, and both actual terminal renderers
- Core `sessions/side-chat.test.ts`, Server `api/side-chat-http.test.ts` and `e2e/conversation-live.spec.ts` — fixed live-parent snapshot, ancestry-based usage, native shell ceiling and restart; authenticated and actual Chromium controls stay separate
- Core `sessions/session-row-copy.test.ts`, Server `api/session-row-copy-http.test.ts`, CLI `cli/session-row-copy-process.test.ts` and genuine installed consumers — exact nonmessage ancestry, strict new-leaf group admission, quiet native snapshots, captured scope, veto/cancellation, Unicode titles and unchanged legacy clone
- `packages/core/src/sessions/session-clone-prefix.test.ts` — durable/volatile prefix command ancestry, stable/numeric targets, clock skew, ID remapping, source-byte conservation and unchanged full-clone/running-command refusals
- `packages/core/src/sessions/session-clone-summaries.test.ts` — 14 durable/volatile full/prefix summary-parent remapping, fresh summary leaves, direct message parents, reload/source conservation, ancestor-running refusal, create-only publication/failure and unchanged 1,024-entry cap controls
- `packages/core/src/sessions/provider-config-redaction.test.ts` — shared JSON/JSONL credential field policy, nested descriptor isolation, getter/callback refusal, cycles, opaque inputs and unchanged bounds
- `packages/core/src/sessions/serialization.test.ts` — dates, rich data, redaction and legacy files
- `packages/core/src/sessions/compaction.test.ts` and `session-compaction-policy-settings.test.ts` — estimates,policy/targets and recognized own-data versus unread legacy settings compatibility
- `packages/core/src/sessions/compaction-{model-messages,cut,preparation}.test.ts` — owned public/private model projection,atomic assistant/tool units,forced manual fallback,mutable legacy arrays and passive keep-setting validation
- Core `sessions/summary-{model-messages,branch-public-text}.test.ts`, CLI `commands/{compaction-public-transcript,bugreport-public-description}.test.ts`/`cli/summary-transcript-process.test.ts`, Server `api/summary-public-http.test.ts` and installed consumers — separate summary-provider privacy/public conservation, original/projected bounds, unchanged ordinary legacy chat and raw journals, real host transports and public declaration/runtime ownership
- Core `sessions/compaction-generation{,-coercion,-inherited,-output,-response}.test.ts` and `session-compaction-generation{,-preparation}.test.ts`,CLI `cli/compaction-generation-process.test.ts` and Server `api/proxy-compaction-generation.test.ts` — descriptor/inherited/JSON-data compatibility,input/output bounds,captured array/source authority,quiet prestart/post-policy checks,actual native print/JSON owners and redactor-proof private proxy refusal
- `packages/core/src/sessions/session-compaction-model-boundary.test.ts` — memory/native/structural custom/command/summary boundaries,raw/private conservation,clock skew,fork/clone/reload/navigation and raw-read-gap abort/store admission
- `packages/core/src/sessions/compaction-context.test.ts` — optional scalar host limits, actual-adapter versus legacy/fallback limits, strict model-minus-reserve boundary, stale-window checks and legacy/API-shape conservation
- `packages/cli/src/rpc/{compaction-context-boundary,context-settings-reload,context-settings-lifecycle}.test.ts` — published window/reserve controls, scoped reload, effective disable, admission, accessors, abort/EOF/close and pending-navigation exclusion
- `packages/cli/src/cli/context-settings-process.test.ts` — fourteen actual CLI/local-provider scenarios across print/JSON/RPC, native Responses windows without premature compaction, passive trusted reload, exact overrides, live branch reserve, persistence and cancellation; installed consumers also exercise the PATH bin and genuine NodeNext declarations
- `packages/core/src/sessions/session-compaction-admission.test.ts` — real JSONL cancellation, policy/branch/identity replacement, queued admission, reentrant deduplication and the started-persistence boundary
- `packages/core/src/sessions/session-compaction-store-admission.test.ts` — native/borrowed-store replacement including restore, cancellation/window/settings/callback withdrawal during structural preparation, identical-store conservation and admitted durable completion
- `packages/core/src/sessions/session-compaction-manual-admission.test.ts` — optional source/signal validation, single-use captured authority, legacy descriptor passivity, true-memory private JSON, source/store/queue/preparation withdrawal and admitted completion
- `packages/cli/src/{commands,rpc}/session-compaction-lifecycle.test.ts` and `packages/core/src/sdk/session-compaction-lifecycle.test.ts` — captured CLI/RPC/provider/input lifetimes, retry observer/promise/accessor races, SDK disposal/borrowed siblings and structural-versus-admitted save conservation
- `packages/server/src/api/http-compaction-lifecycle.test.ts` — real request-disconnect versus normal-body ownership,captured source/manager/store withdrawal,admitted-save conservation,canonical rich prefix/privacy and exclusive legacy refusal
- `packages/server/src/api/session-pagination.test.ts` — bounded stable windows
- `packages/server/src/web-server.test.ts` — session HTTP, persistence, import/export and cascade behavior
- `packages/server/src/api/session-live-mutations.test.ts` — active-run prefix copies, source independence, busy branch-switch protection and invalid/running-command refusals
- `packages/web/src/store/session-store.test.ts` and `e2e/sessions.spec.ts` — hydration and browser lifecycle
- `tests/functional-parity/functional-parity.test.ts` — current tree projection, unversioned read/rewrite migration and malformed/future-line rejection through the public Core entry point

## Common Changes

### Change the persisted schema

Update shared types, entry validation/read/write paths, manager mutations, serializers, API hydration, Web store/fixtures, imports/exports, and a legacy compatibility test together.

### Change compaction

Update Core policy and AgentRuntime integration, then test manual/automatic cancellation, metrics, persistence, event replay, and canonical Web resynchronization.

### Change branches or pagination

Update manager lineage, fixed-route ordering, server pagination, browser cursors/windows, full export, and deep-link/scroll tests.

## Related Domains

- [`session-context-state.md`](./session-context-state.md) — branch-relative edits, private historical loadouts/checkpoints and final-output compaction admission
- [`providers.md`](../providers/providers.md) — summary and conversation model calls
- [`server-api.md`](../server/server-api.md) — session, agent state and event endpoints
- [`web-app-architecture.md`](../web/web-app-architecture.md) — hydration, caching and virtual history
- [`security.md`](../security/security.md) — redaction and path validation
