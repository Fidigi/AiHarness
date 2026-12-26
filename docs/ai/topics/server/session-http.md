# Session Http

> **Navigation:** Read [project-map.md](../../project-map.md) first, then the [server-api overview](./server-api.md) for shared entry points and contracts.

## Overview

Owns session HTTP invariants and the shared Server boundary-test inventory. Historical evidence does not replace current-checkout validation.

## Session HTTP Invariants

1. Register `/tree` and `/search` before `/sessions/:id`.
2. Return metadata-only lists and bounded message windows.
3. Hydrate API dates as ISO strings; Core keeps `Date` values.
4. Generate full exports server-side rather than materializing all history in Web.
5. Require explicit recursive-cascade confirmation for sessions with descendants.
6. Treat IDs, cursors, cwd, upload names, and route bodies as untrusted.

Fork/fork-before/clone requests own a `sessionCopyRequest` signal from request abort or unfinished response close, not ordinary completed body close. Core ordered hooks can veto with HTTP409 `{error:"Session branch operation cancelled.",code:"SESSION_BRANCH_CANCELLED"}`; never report false201. Disconnect/unload withdraws unpublished work even if a hook ignores abort; listeners detach in finally. Already-admitted durable copies finish after disconnect, without writing to a destroyed response. Existing stable persisted-target copying while the source agent runs remains allowed; this does not stop/move the source or add rollback/CAS. Web still delegates ancestry to Core.

The existing authenticated clone endpoint additionally accepts exact saved-entry intent `{entryId, expectedCwd?, title?}`; mixed legacy targets, arbitrary store/configuration keys and malformed scope return400. Native saved-source preflight plus Core `cloneSessionAtEntry` return409 `ENTRY_TARGET_UNAVAILABLE` for unsaved/missing/foreign/child/incomplete targets, or201 with an independent bounded session page. `expectedCwd` compares source scope only. A quiet foreign saved source uses the native snapshot without runtime import; an active source continues independently. Metadata-only rows expose only canonical `{subagent:true}`, never arbitrary private metadata. Authentication/capabilities/Origin, disconnect/veto and generic clone remain unchanged.

`POST /api/agent/sessions/:sessionId/lease` requires chat capability and the mutation Origin policy. The selected visible main chat renews its existing session-owned MCP and isolated extension instances and gets `{renewAfterMs}` (`null` if expiry is disabled). Unknown/side sessions are not admitted. A lease does not load a session, run project code, start a connection, alter journal/SSE state, acknowledge a message or stop work. Renewal checks exact session/workspace identity and current canonical trust and bypasses credential bootstrap. An expired isolated generation releases its registrations and provider overlays without changing the shared registry. The next authorized `POST /api/agent/runs` can reactivate only the factories captured when that exact workspace was admitted, not newly edited files or a replacement directory. Ordinary reads and leases do not reactivate it. A command targeting dormant extensions receives `409 SESSION_EXTENSIONS_INACTIVE`; send a prompt to resume. If trust or ownership has changed, the run is refused without shared-provider fallback.

Authenticated `GET /api/agent/sessions/:sessionId/history?q=…` passively searches across retained user/assistant entries, including inactive branches, and returns up to 120 redacted previews. `POST` to the same route requires chat capability, mutation Origin policy and saved trust in the exact canonical workspace. `{cwd, entryId, expectedActiveLeafId, beforeUser?: true}` selects the entry or, for an active-path user entry, its parent. `null` represents an empty root. Busy, stale or vetoed navigation refuses without publishing. A success returns the bounded `session` page and a process-local `treeRevision`. The follow-on `POST /api/agent/runs` can require that exact `{expectedActiveLeafId, expectedTreeRevision}` pair; refusal never rolls back an already published leaf change. This is not a cross-process CAS or a new journal format.

Manual agent `/sessions/:sessionId/compact` uses `sessionCopyRequest`: request abortion or unfinished response close cancels, ordinary completed-body close does not. Agent compaction captures manager/source, provider method, redactors, retained estimates and event/usage publishers; Core validates source/signal through final save admission. Store replace→restore, journal changes and manager replacement withdraw unpublished summaries with409, while identical stores/title changes and already-admitted captured saves still finish. Provider administration covers actual awaited settlement, including non-cooperative providers after disconnect; no response is written to a destroyed socket. Retired legacy compact instead returns the fixed 404 in all host modes.

Agent manual generation uses Core `prepareCompactionContext` and its owned structured prefix, preserving prior summaries, public custom/command/branch context and complete tool fields while excluding retained suffix/private state/details. Minimum four ordinary messages and active-run409 remain; no useful complete prefix returns400 `No complete context prefix to compact.` Agent/manual and automatic Server owners now reuse Core's [bounded generation/own-response contract](../sessions/persistence-flows.md#effective-context-and-compaction),preserving rich selected-prefix fields and validating recognized completion/model/usage evidence before extensible JSON redaction. [WARNING] Full post-hook system/tool/media wire policy,renderer settlement,hooks/provenance,once-only invalid/withdrawn accounting,general pre-start automatic authority,physical settlement and useful overflow/rebuild remain separate;HTTP200 proves none of them.

Session detail and list projections, including zero-message pages, use Core's recursive bounded provider-metadata filter; credential-like fields, getters and executable `toJSON` cannot enter those responses. This remains field-based filtering, not arbitrary secret/URL recognition. The first ordinary protected API request additionally initializes credentials and reloads/rewrites durable sessions for legacy scrubbing; `start()` awaits service composition, not that lazy ingress. A previously borrowed in-memory Session can therefore be replaced by its durable projection. Use awaited manager mutations for persistence, and complete this real initialization before borrowing host objects in boundary probes. Passive exact `GET /api/mcp` remains exempt.

## Associated Tests

- `packages/core/src/agent/terminal-component-host.test.ts`, `packages/server/src/api/extension-execution-http.test.ts`, `api/typescript-extensions-process.test.ts` and `e2e/interaction-live-boundary.spec.ts` — distinct bounded Core, actual authenticated HTTP, emitted Server and real browser native component proofs: idle zero-model command, model-tool UI, fresh trust/allowed roots, passive/reconnected frames, revisions/batches, resize, withdrawal and inert output

- `packages/server/src/api/vertex-auth-http.test.ts` and `e2e/native-dialects-live.spec.ts` — explicit Vertex stored mode/legacy default/authorization/invalid-mode no-mutation, native private Server restart and distinct Settings key-save-to-wire/privacy; scoped receipt in [providers](../providers/vertex-authentication.md#explicit-stored-vertex-cloud-key-provenance)

- `packages/server/src/api/{workspace-default,workspace-default-process}.test.ts`, `e2e/workspace-default-server.mjs` and `e2e/workspace-defaults.spec.ts` — real HTTP permissions/errors plus plain-Node public Core/built Server defaults, bootstrap disappearance, canonical display, explicit reload and ungranted trust; production Web recovery has no intercepted API
- `packages/server/src/api/session-provider-redaction-process.test.ts` and its `.process.mjs` probe — plain Node/public emitted entries outside the checkout: causal cold-request durable reload, initialized list/detail/zero-message provider filtering, getter/toJSON passivity, safe history/profile preservation and no trust/run/source-byte changes
- `packages/server/src/api/session-notice-process.test.ts` — real public Core/built Server process checks across completed/failed/stopped: active correlation, terminal session-command notices without `runId`, and captured tool notices retaining the original ID over session SSE
- `packages/server/src/api/{interaction-queue-http,queue-reconciliation-http,queue-generation-http,queue-generation-process}.test.ts` — concurrent IDs, current-schema validation, durable stop replay and active-run generation revocation/preservation
- `packages/server/src/api/provider-credential-recovery-http.test.ts` — actual Settings/auth endpoint cold refresh failure/unchanged store/safe error, later authorized recovery without restart, cached success and held-refresh shutdown/no late encrypted publication
- `packages/server/src/start-readiness.test.ts` and `packages/server/src/application-lifecycle.test.ts` — gated startup publication, initialization rejection, stop-during-bootstrap/late cleanup and existing application-generation retirement
- `packages/server/src/web-server.test.ts` — broad HTTP, auth, sessions, providers, files, PTY, MCP Test fresh-target/config-smuggling/trust/redaction/status behavior, import-and-replacement preview/persistence/exposure/admin mutation/opaque undo, packages and runtime integration
- `packages/core/src/mcp/config-inheritance.test.ts`, `packages/server/src/api/mcp-inheritance-http.test.ts`, `packages/cli/src/cli/mcp-inheritance-process.test.ts` and `e2e/mcp-inheritance-live.spec.ts` — three-control-only inheritance, both-source generations, fresh persisted trust, value-free bilingual refusals, actual emitted/static Web Test and raw project-only writes, unchanged global bytes/no tool effects, five public CLI/Core modes and additive packed declarations
- `packages/server/src/api/mcp-entry-diagnostics.test.ts` and `packages/core/src/mcp/entry-diagnostics.test.ts` — typed-code/legacy-message alignment, omitted valid-entry metadata, genuine passive HTTP propagation through locked/trusted project inventory, source/redaction conservation, no configured-command execution and refused configuration-supplied presentation codes
- `packages/server/src/api/mcp-oauth-routes.test.ts` and `packages/core/src/mcp/{oauth,oauth-provider-factory,oauth-flow,oauth-integration}.test.ts` — passive inventory, explicit routes, unavailable storage, bounded public state, paste/cancel/logout guards, SDK discovery/PKCE/DCR/callback/refresh and token non-disclosure
- `packages/server/src/api/tool-settings.test.ts` and `packages/core/src/tools/codemode.test.ts` — cached sandbox health, exact scoped settings/readback, visible reasons, budgets and nested execution
- `packages/server/src/api/configuration-defaults.test.ts`, `packages/server/src/config/config-store.test.ts`, and `packages/core/src/security/stable-file.test.ts` — independent saves, live default inheritance, host-owned legacy HTTP/real-WebSocket numeric composition, unreadable/stale/link refusal and durable commit guards
- `packages/server/src/api/model-batches.test.ts`, `packages/server/src/runtime/resource-batches.test.ts`, and `e2e/model-batches.spec.ts` — exact scoped batches, canonical post-error readback, filtered/group/individual requests and retired-view exclusion
- `packages/server/src/api/skill-content-http.test.ts`, `packages/server/src/runtime/skill-content{,-reference}.test.ts` and `e2e/skill-content-live.spec.ts` — actual authenticated read capability, known-secret redaction/no-store/no-execution, source/trust/generation/alias/traversal refusals and complete in-pane browser instructions; no batch rewrite
- `packages/server/src/api/resource-batches.test.ts`, `packages/server/src/runtime/skill-markdown.test.ts`, `e2e/resource-batches.spec.ts` and `e2e/skill-batches-live.spec.ts` — independent skill outcomes, real publication/ABA/trust/disposal guards, reviewed group visuals and genuine Vite/Express/Core/disk/reload behavior
- `packages/server/src/api/npm-settings-http.test.ts` and `packages/server/src/runtime/configured-plugin-service.test.ts` — genuine authenticated HTTP/default-runner argv, fresh admission/revocation, no HTTP authority smuggling, concurrent workspace isolation and no denied-operation residue
- `packages/server/src/api/session-row-copy-http.test.ts` — genuine authenticated saved-entry scope/quiet-source/active-run/group refusal and success, native inventory/source-byte conservation, canonical child-only summaries, malformed targets, Origin and unchanged generic clone
- `packages/server/src/api/session-copy-request.test.ts` and `session-live-mutations.test.ts` — normal-body-close versus disconnect ownership, fork/fork-before/clone veto/unload, ignored callbacks, admitted disconnected writes and nondestructive running-source persisted-target copies
- `packages/server/src/api/http-compaction-lifecycle.test.ts` —24 real HTTP cases across ordinary/exclusive hosts: normal-body/title/store conservation, source/manager withdrawal, authentic disconnect, actual administration settlement, admitted native saves, canonical rich prefix/privacy and unchanged exclusive legacy refusal
- `packages/server/src/api/proxy-compaction-generation.test.ts` — incomplete/overbound own-data response refusal,valid accounting and private refusal retained across an extensible JSON redactor
- `packages/server/src/api/session-pagination.test.ts` — bounded message windows and cursors
- `packages/server/src/api/websocket.test.ts` — retired chat routes and upgrade requests are rejected without provider dispatch; authentication and Origin checks remain in force
- `packages/server/src/security/request-security.test.ts` — roles, capabilities, origins and limits
- `packages/core/src/mcp/tool-exposure-{patterns,runtime}.test.ts` and `e2e/mcp-exposure.spec.ts` — bounded exact-first/ordered patterns, real stdio Test/host effects, trust/reload/read-only policy and canonical browser inheritance/exact-only writes
- `e2e/settings.spec.ts` — browser Test request minimality plus identity/cwd/capability/tool reporting; import/replacement/local mutation and focus flows
- `e2e/live-server.spec.ts` — Vite to real Express/mock provider/JSONL smoke flow
- `e2e/chat.spec.ts` and `e2e/sessions.spec.ts` — mocked conversation protocol flows

## Common Changes

### Add or change an endpoint

Update the owning router, capability/origin validation, Web API client, malformed-input/auth server tests, fixtures, and live integration when mocks cannot prove behavior.

### Change SSE or snapshots

Update Core event types/journal, AgentRuntime writer, state serializer, browser parser/store, fixtures, reconnection tests, and this document together.

### Change startup or static serving

Preserve composition-before-listen and bootstrap-generation checks; never substitute fixture HTTP waits for startup readiness. Check `web-cli.ts`, option precedence, package scripts, Docker stages, asset copying, browser opening, loopback defaults, production image, and graceful shutdown.

## Related Domains

- [`detached-streams.md`](../web/detached-streams.md) — selective delivery, checkpoints and phase/evidence reconstruction
- [`codemode.md`](../extensions/codemode.md) — shared sandbox execution and health
- [`sessions.md`](../sessions/sessions.md) — persistence, pagination and compaction
- [`providers.md`](../providers/providers.md) — proxy, registry, OAuth and usage
- [`extensions.md`](../extensions/extensions.md) — plugin reload and interactions
- [`web-app-architecture.md`](../web/web-app-architecture.md) — consuming API/SSE contracts
- [`security.md`](../security/security.md) — authentication, capabilities and workspace boundaries
