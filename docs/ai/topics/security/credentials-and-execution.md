# Credentials And Execution

> **Navigation:** Read [project-map.md](../../project-map.md) first, then the [security overview](./security.md) for shared entry points and contracts.

## Overview

Owns cross-cutting secret storage, executable extension/package admission, browser content and network security boundaries. Historical evidence does not replace current-checkout validation.

## Secret Storage

| Data | Persistence |
|---|---|
| Built-in provider credentials | Core `EncryptedCredentialStore` in `credentials.enc` with `AI_HARNESS_MASTER_KEY` and an independently trusted agent/data directory; environment, command and explicit CLI values may remain process-local, but login/API persistence is refused without the store |
| Custom provider secrets | The same Core store/service format in `provider-secrets.enc`; API keys and headers use separate namespaces, and a secret-bearing mutation is refused without the master-key-backed persistent store |
| Push private key/subscriptions | `push.enc` only with master key; otherwise volatile |
| MCP configuration literals | Operator-managed `mcp.json`; pasted import/replacement text and field completion remain transient request data, preview/inventory/action responses are redacted, confirmed global writes may persist literals, project writes may not, replaced values are never returned, deleted literals remain briefly in bounded server memory for undo, Test/session hosts resolve eligible values only in Core and return aggressively redacted volatile status/results, and files still need OS-level protection |
| MCP OAuth credentials | Versioned bounded documents under opaque SHA-256 name/normalized-URL keys in Core `credentials.enc`; access/refresh tokens and dynamic-client secrets require `AI_HARNESS_MASTER_KEY`, never cross to the browser, and share atomic compare-and-set plus process-local logout generations with passive CLI/RPC/Web refresh |
| Non-secret configuration | Atomic `config.json`, `providers.json`, `plugins.json`, `subagents.json` |

Core model catalogues contain descriptors only: provider/ID/name, availability/source, capabilities, limits, prices and non-secret compatibility flags. Remote discovery is timeout/retry/result bounded and validated before a descriptor reaches CLI, RPC or Web. `--api-key` constructs an in-memory provider override and must never be copied into catalogue entries, protocol descriptors or session settings; users should still prefer environment or protected secret storage because command-line arguments can be exposed by shell history and process inspection.

CLI credential ingress follows definitive contributed-option parsing, not bootstrap arity guesses. A separate environment/candidate redactor masks startup parse diagnostics conservatively; its guessed values never enter the long-lived output/provider redactor. Register the definitive CLI key even when bootstrap parsing mistook a later literal prompt token for a replacement. This preserves ordinary prompt bytes while still masking the actual key and encoded forms in provider-bound messages, protocol output and later interactive/reload work. The parser still treats everything after the first positional prompt or `--` as input, and trusted extensions remain privileged code, not a sandbox.

Never expose provider keys, OAuth tokens, server-side authorization headers, passwords, master keys, VAPID private keys, or subscriptions through API/RPC responses, diagnostics, logs, sessions, fixtures, browser storage, shell child environments, terminal replay, or command recovery. `CredentialRedactor` is a process-local, non-enumerable inventory populated at credential ingress. It covers raw, URI, base64/base64url, hex and JSON-escaped variants; bounds secrets, variants, matches, text, JSON nodes/depth and streaming-prefix state; handles cycles and hostile getters; and fails closed on oversized or opaque secret-bearing values. Every chunked channel owns an independent stream and flushes it before its terminal event, so a registered credential split across provider, tool, shell, extension, accidental JSON-mode stdout/stderr, SSE, WebSocket or PTY chunks is removed before persistence or emission. Legacy sessions are scrubbed and atomically rewritten after newly discovered credentials load.

Streaming suffix-state recovery inspects only the last M UTF-16 code units, where M is the longest variant in the current immutable matcher. Full-chunk credential matching still receives the entire pending value; a credential earlier in the chunk is not skipped. Variant registration invalidates the matcher and recomputes this bound, including when a new longer secret is added while a partial suffix is pending. Existing fail-closed work/shape limits remain unchanged.

Registration is separately bounded: empty, NUL-containing or over-64-KiB strings are ignored, and cardinality/variant-budget exhaustion can reject registration. Explicit Kimi refresh offers returned token strings for registration before HTTP-status/required-field validation, including refused responses; this is not unconditional value-based coverage of arbitrary response strings.

The sole raw-output exception is the exact interactive local command `/credential reveal <provider>`; it is refused outside a local TTY and no broader command-result flag bypasses redaction. The explicit compatibility Bearer is a separate browser-auth exception: it may live only in per-tab `sessionStorage`, never `localStorage`, workspace caches, logs, or documentation. Session JSON serialization/hydration and JSONL persistence share Core's `redactProviderConfig` policy in `sessions/serialization.ts`: recursively strip broad API-key/secret/token/password/cookie/credential field variants, copy only data descriptors, omit executable/non-JSON values and cycles, and cap depth32/nodes10,000/object keys256/array entries1,024/UTF-8 key bytes256. This never evaluates provider-config getters or retains `toJSON` callbacks; opaque values are omitted. Valid non-secret sibling metadata survives without sharing nested references. The filter is field-based, not secret-value recognition: callers must still use the credential redactor and avoid placing secrets in generic metadata or credential-bearing URLs.

`EncryptedCredentialStore` uses AES-256-GCM with `scrypt`, bounded documents/entries/values, owner-only files/directories, no-follow opens, hardlink and ownership checks, parent-component validation, heartbeat locking, exact-value compare-and-set and fsync-backed atomic replacement. Credential resolution order is environment, trusted `providerApiKeyCommands`, process memory, then freshly reloaded encrypted storage. Command stdout is bounded and process-local. Core persistence defaults reject absent encrypted storage; `persist=false` remains explicit memory-only ownership. Provider OAuth refresh accepts only bounded HTTPS endpoints/responses and emits value-free errors. Encrypted refresh compares its original stored value/revision under the lock; cooperating native writers' random revisions guard identical logout/relogin ABA. Generation/signal checks run before and after CAS, but a successful publication can precede a later rejecting check. Rejection alone therefore proves neither unchanged storage nor rollback. No new raw credential-export surface is added.

The caller-selected `responseProfile: 'kimi-coding'` requires access and refresh tokens with finite positive expiry no greater than 365 days; its device instructions require both verification URIs. `getKimiCodingOAuthConfig(host?)` supplies frozen HTTPS public-client configuration without reading Core environment variables or inferring issuer from a provider/storage label, model or token prefix. Standalone login explicitly selects it through login-only `--issuer kimi-coding`; omitting that selector retains operator-configured device flow. Login neither activates a provider nor persists issuer configuration for later refresh, which remains explicit caller configuration. Built-in `credentials.enc` and custom-provider `provider-secrets.enc` remain separate; no Server/Settings/slash issuer selector or account/subscription acceptance follows. See the [standalone CLI contract](../cli/startup-and-authentication.md#standalone-authentication-and-export) for host precedence, post-loading monotonic authorization timing and channels, and [native credential publication boundaries](./native-security-contract.md#credential-lifecycle-and-export-scope).

## Executable Extensions and Packages

- Load project code/resources and model instructions only after trust.
- Refuse symlinked extension modules and modules over 5 MiB.
- Keep GET catalogues and CLI `package list` metadata-only and side-effect free.
- Parse only supported npm, HTTPS Git, and allowed local sources; relative local paths are a CLI-only convenience resolved against its canonical cwd.
- Respect the selected npm/pnpm/Bun lifecycle policy; do not force script suppression or bypass manager allow-lists. Authorized installation, including automatic materialization, can execute privileged scripts. Suppress automatic peers for recognized managers and use shallow Git checkout in staging; rollback cannot undo external script effects.
- Reject linked package roots/resources, traversal and out-of-package filters; bound state, manifest, scan depth/count and resource count.
- Serialize every CLI/Server mutation under the same heartbeat lock, refresh state inside it, and commit owner-only temporary files by atomic rename.
- Bound group activation to 100 unique entries, authorize each project enable independently, keep project disable available for cleanup, and commit all allowed changes in one state write without altering resource filters; flag untrusted cleanup for runtime reload without reopening package contents.
- Validate a complete managed candidate before atomic replacement and restore its backup if package or state publication fails.
- Exclude resource bodies, source code, command output and credentials from catalogues and diagnostics.

These controls reduce exposure; they do not sandbox trusted third-party JavaScript, which runs with the privileges of the active CLI or server OS user.

## Browser Content Security

- Render extension widgets as text and interactions from a fixed schema.
- Sanitize supported Markdown/KaTeX/Mermaid output; keep raw HTML non-executable.
- Validate uploads by count, size, name, collision policy, and canonical destination.
- Store provider credentials only server-side; bounded session caches explicitly strip key-like fields.
- Use focus traps and safe cancellation/reconnection for extension dialogs; accessibility behavior is part of the security contract.

## Network Boundary

CLI `--offline` / `AI_HARNESS_OFFLINE=1|true|yes` is a process-local [automatic-startup policy](../cli/startup-and-authentication.md#offline-startup-policy), **not a network prohibition**. It suppresses model discovery and provider credential commands/refresh at startup and interactive reload, keeps due-for-refresh encrypted OAuth bytes unchanged, and retains ordinary trust/redaction/output boundaries. Suppressed winning commands do not expose cached values or silently use lower-priority stored credentials. Explicit prompts, authentication/share/package actions, MCP preparation, tools and privileged extension/provider code may still perform network work. Use a real host/container network boundary when that must be forbidden. Core's new explicit passive policies default to previous behavior; Server/Web and the PWA offline shell are unchanged.

Core routes provider HTTP and WebSocket traffic through one bounded policy: optional HTTP(S) proxy dispatchers, request/idle/connect deadlines, capped provider retry/delay, strict URL handling, abort propagation and stable errors that omit URL, body, headers and proxy credentials. Native JSON requests/responses are capped at 16 MiB with fatal UTF-8 decoding; streaming events, output and tool/content-block counts have separate limits. OpenAI Responses WebSockets use exclusive bounded cached leases, hashed session identities and bounded continuation. SSE fallback is allowed only before the first WebSocket event so an operation is never replayed after remote processing begins.

The launcher binds to `127.0.0.1` by default. A non-loopback bind without authentication is rejected unless the explicit insecure override is set. Public deployment still requires a trusted HTTPS reverse proxy or private network, correct allowed origins, and proxy-level request limits.

Opening a workspace in the host file manager is narrower than ordinary authenticated access: both the Host header and actual socket peer must be loopback, the platform must have an explicit command mapping, and the requested cwd must resolve as an allowed directory. The shared Core launcher never invokes a shell and passes only desktop/session environment keys, not API keys, auth tokens or arbitrary server variables. The availability probe and action are no-store; remote clients receive no action.

CLI privacy notices are fixed and value-free, not authorization, complete sanitization or a physical-delivery barrier. Interactive share/export/bug operations emit them before their request/write/report output; standalone exports use stderr and successful RPC HTML adds correlated `data.warnings` rather than raw events. Review arbitrary sensitive text before publication; a failed/lost response is not proof of no write. The [EN](../../../users/en/cli-security.md)/[FR](../../../users/fr/cli-security.md) guidance separates provider proxy/offline policy from OS isolation and documents shell profiles/aliases, Windows shell conventions, terminal fallback, ACL and diagnostic-risk limits.

## Associated Tests

- `packages/core/src/providers/offline-policy.test.ts`, `packages/cli/src/cli/offline-mode{,-process}.test.ts` — suppressed command/cache/fallback and OAuth/config-getter/byte-mutation negatives; actual loopback online controls, explicit-network conservation, definitive flag arity and genuine PTY reload snapshots

- `packages/core/src/security/{stable-file,stable-file-receipt}.test.ts` — real bounded publication, opaque lifecycle/disposal, admitted-option mutation, before/after-publication failures, parent/inode/in-place ABA, one-use guards and held/in-flight capacity

- `packages/core/src/security/{project-trust,workspace-manager,workspace-default,credential-store}.test.ts`, `packages/core/src/system/open-external.test.ts`, `packages/server/src/api/workspace-file-manager.test.ts`, `packages/core/src/config/agent-settings.test.ts`, `packages/core/src/prompts/{instruction-context,prompt-input,prompt-input-stability}.test.ts`, `packages/core/src/mcp/{config-import,config-import-mutation,config-inventory,config-mutation,server-test,session-host,oauth,oauth-provider-factory,oauth-flow,oauth-fetch,oauth-integration}.test.ts`, and `packages/core/src/tools/{workspace-tools,shell-command-runtime}.test.ts` — resource-sensitive trust, roots, settings/instruction/MCP bounds, import policy, atomic mutation, fresh Test targets, stdio/HTTP outcomes, OAuth discovery/PKCE/DCR/callback/paste/refresh/isolation/logout races, command serialization/deadlines, status freshness, redaction, shared shell cancellation/backpressure, retention and child-environment filtering
- `packages/core/src/mcp/config-inheritance.test.ts`, `packages/server/src/api/mcp-inheritance-http.test.ts`, `packages/cli/src/cli/mcp-inheritance-process.test.ts`, `e2e/mcp-inheritance-live.spec.ts` and the additive installed consumer — forbidden authority fields/orphan generations, redacted global credentials, fresh trust/Origin/capabilities, raw atomic0640 project writes/undo, real transport Test with zero invocation, five public modes and bilingual native browser ownership
- `packages/core/src/mcp/tool-exposure-{patterns,runtime}.test.ts`, `packages/cli/src/cli/mcp-pattern-process.test.ts` and the genuine installed consumer — bounded exact-first/ordered star matching, actual stdio Test zero effects, trusted global/project hosting, denied/retired calls and real public declarations without implicit SDK hosting
- `packages/core/src/tools/{codemode,codemode-intrinsics}.test.ts`, `packages/cli/src/cli/codemode-intrinsics-process.test.ts` and genuine installed consumers — QuickJS isolation/budgets, intrinsic/prototype resistance, captured bridge serialization/native errors, physical worker exit/admission, schema/options and success-only store controls; `packages/server/src/api/tool-settings.test.ts` and `e2e/codemode.spec.ts` separately cover cached health, scoped settings and accessible responsive restrictions
- `packages/core/src/plugins/plugin-service.test.ts` — package source/filter validation, project trust, bounded batch refusal/partial success, linked-resource rejection, atomic persistence and concurrent service mutation
- `packages/cli/src/resources/resource-manager.test.ts` — trusted local/package roots, ordered selectors, no-follow resource loading and project precedence
- `packages/core/src/resources/resource-selector-boundaries.test.ts`, `packages/cli/src/cli/resource-selector-boundaries-process.test.ts` — exact metacharacter file/directory additions, two-dot child refusal/classification, outside siblings and operator-owned roots; actual print/JSON/RPC and both PTYs with observed exact/zero Markdown body reads
- `packages/core/src/resources/resource-discovery-policy.test.ts`, `packages/cli/src/cli/resource-discovery-process.test.ts` — discovery-only suppression versus preserved legacy all-loading denials, unread suppressed Core option fields, exact/zero delegated body reads, untrusted explicit child refusal and real PTY reload
- `packages/core/src/resources/resource-scoped-selectors.test.ts`, `packages/cli/src/cli/resource-scoped-selectors-process.test.ts` — literal declaring/cwd/home/automatic/package roots, readonly snapshots/limits, retained legacy strings, actual headless read authority and real PTY reload
- `packages/cli/src/security/project-trust.test.ts`, `packages/cli/src/cli/invocation.test.ts` and `packages/cli/src/cli/shell-controller.test.ts` — prompt adapter, process overrides, headless policy and interactive shell gating/abort behavior
- `packages/cli/src/security/oauth-device.test.ts` and `packages/cli/src/cli/mcp-oauth-command.test.ts` — bounded provider/MCP login, real loopback PKCE, encrypted persistence, local logout, invalid storage/timeout, cancellation and listener closure
- `packages/server/src/security/request-security.test.ts` — tokens, cookies, capabilities, Origin, limits and upgrades
- `packages/server/src/security/credential-store.test.ts` — encryption, permissions, store availability and fail-closed durable API behavior
- `packages/server/src/web-cli.test.ts` — bind/auth launcher policy
- `packages/core/src/sessions/{session-manager,provider-config-redaction}.test.ts`, `packages/cli/src/{cli/json-output,rpc/rpc-controller}.test.ts`, and `packages/server/src/runtime/terminal-runtime.test.ts` — stable bounded session files, concurrent append/rewrite locking, legacy scrubbing, fragmented channel/PTY redaction, retained output permissions/expiry and protocol purity
- `packages/core/src/providers/{credentials,credential-lifecycle,provider-network,provider-websocket.integration}.test.ts` — bounded recursive/streaming redaction (including long-prefix encoded/UTF-16 splits, whole-chunk credential conservation, deterministic suffix lookup bounds and dynamic matcher refresh), fail-closed encrypted persistence, OAuth generation/CAS/revocation races, stable network failures, WebSocket leases and real local upgrade/CONNECT-proxy behavior
- `packages/cli/src/cli/provider-auth-command.test.ts`, `packages/cli/src/security/oauth-device.test.ts` and `packages/core/src/providers/credentials.test.ts` — explicit issuer/label separation, safe configuration, complete refreshable responses, generic fallback, actual HTTPS login and separate built-Core SDK encrypted refresh before Bearer dispatch. The quota fixture returns HTTP 400, not successful CAS/race proof; installed-provider declarations/dispatch and account/subscription acceptance remain separate.
- `packages/cli/src/cli/trust-revocation-process.test.ts` and genuine installed consumers; `packages/server/src/api/credential-privacy-http.test.ts` — real print/JSON/RPC/SDK and HTTP mid-turn revocation, plus actual selected-secret redaction through streams, parent/child sessions, journals, shares and exports; `e2e/live-server.spec.ts` adds real configured-secret admission/built-browser cache/reload. `web-server.test.ts` also covers actual pre-SSE/file/plugin permission refusals, anonymous Host and trusted-proxy cookie/link/logout boundaries
- `packages/server/src/{api/mcp-oauth-routes,runtime/mcp-inventory-service}.test.ts`, `packages/server/src/web-server.test.ts`, `packages/web/src/services/api.test.ts`, `e2e/settings.spec.ts` and `e2e/live-server.spec.ts` — fresh server-side Test without browser config smuggling, trust refusal, status invalidation and redacted capabilities; OAuth route shape/store availability/token non-disclosure/logout guards and browser polling/paste/cancel state; plus import/replacement policy, host-value/process/write leak negatives, bounded undo, admin routes, atomic exposure, uncertain-failure reload and browser focus

- `packages/core/src/mcp/config-lock-race.test.ts` — real exclusive-open refusal followed by controlled owner release; actual insertion, fresh-resource refusal/trust rollback, unchanged deadline and linked/non-file/unreadable lock negatives.

## Common Changes

### Add a capability or protected route

Update `ApiCapability`, role sets, route middleware, browser behavior, and anonymous/user/admin plus Origin tests.

### Change paths, files, commands, or PTYs

Resolve through `WorkspaceManager`, require the correct capability/trust state, bound all input/output, and test traversal, escaping symlinks, mismatched workspace IDs, and cancellation.

### Add guarded rollback

Use the Core publisher, inspect post-publication outcomes, retain owned receipts through dependent work and await disposal in finally. Test identical-byte external replacement and refusal without overwriting it; never replace receipt ownership with byte equality or fresh path identity.

### Change secret persistence

Keep non-secret metadata separate, require master-key encryption for disk persistence, use atomic restrictive files, redact diagnostics, and test restart plus no-key behavior.

## Related Domains

- [Linked-directory consent](./linked-directories.md) — metadata-only inventory, scoped reads and independent source trust

- [`codemode.md`](../extensions/codemode.md) — guest budgets and live nested-call authorization
- [`server-api.md`](../server/server-api.md) — middleware and protected route families
- [`extensions.md`](../extensions/extensions.md) — executable modules, packages and declarative UI
- [`sessions.md`](../sessions/sessions.md) — serialization and redaction
- [`providers.md`](../providers/providers.md) — credentials, OAuth and untrusted catalogues
