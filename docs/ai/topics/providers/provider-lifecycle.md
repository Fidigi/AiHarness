# Provider Lifecycle

> **Navigation:** Read [project-map.md](../../project-map.md) first, then the [providers overview](./providers.md) for shared entry points and contracts.

## Overview

Owns shared request execution, catalogue refresh, package-boundary evidence and restricted custom-provider rename. Individual issuer and model policies remain separate. Historical evidence does not replace current-checkout validation.

## Critical Flows

### Runtime request

```text
before:provider hook -> own/validate payload -> awaited start observers
  -> re-own redacted payload/native output -> optional canonical budget guard
  -> captured provider.streamChat(messages, callbacks, authentic signal)
  -> awaited, bounded deltas/tool calls
  -> cache-aware normalized usage (uncached input + cache read/write + output)
  -> shared tool loop and message persistence
  -> cost only when provider or published catalogue pricing is authoritative
```

### OpenAI Responses transport

`OpenAiResponsesProvider` supports SSE plus real RFC 6455 `websocket` and `websocket-cached` modes. `auto` attempts WebSocket and falls back to SSE only before the first WebSocket event. Cache identities hash session, endpoint, account and headers; raw session IDs are not keys exposed to diagnostics. Idle sockets are leased exclusively, bounded to 64 entries, expire after five idle minutes or 55 minutes of age, and concurrent requests use an ephemeral socket rather than sharing an active lease.

A completed response without tool calls may retain `previous_response_id` and a context fingerprint. A subsequent comparable request sends only its bounded delta; missing continuation and connection-limit protocol errors retry once. Continuation context is capped at 512 KiB. Bodies, events, queued events, accumulated output and tool calls all have explicit limits, and no SSE fallback occurs after any WebSocket event because that could replay an operation.

### Catalogue refresh

The 05a source-contract review qualifies these existing mechanisms, not a new catalogue framework or service-entitlement certificate:

1. `buildProviderModelCatalog` uses sanitized adapter-owned conversation declarations, including empty, otherwise legacy published entries; an absent configured ID augments the set. Discovery keeps published fields where known. Operator definitions overlay names/caps/windows/output/prices, but the actual adapter still owns API identity/private ceilings.
2. Server ordinary discovery has a five-minute memory TTL, explicit refresh/source-change invalidation, bounded IDs/time/retries and same-source last-success retention on failure. Replacement/removal/rename cannot publish old-source results. Authoritative account discovery is current on each read, without implicit auth retries; empty/logout/failure cannot borrow published/configured/operator availability.
3. Account availability filtering occurs **after** operator overlay. Registry import preserves existing operator rows and snapshots defaults only for new rows; it is not automatic repricing. Replacement during import rejects409. Copilot/Codex retain their own live grant/config/explicit persisted-cache policies.
4. OpenRouter personalization is explicit SDK/CLI foreground acquisition with key/base/effective-header/generation scope; its snapshot has no implicit Server TTL or remote-revocation polling. Native Server/Settings static393 import/Test409 and catalogue refresh do not call `/models/user`. A trusted explicitly personalized original SDK instance is immediately authoritative in Server; operator rows cannot restore its withdrawn/empty availability. Replacement restores configured static metadata, not another account's snapshot. Adding a new HTTP personalization action/hidden network work is not this contract; pinned model-runtime network refresh also defaults off.
5. Enabled qualified IDs (`provider:model`) remain global/project scoped. Cloud auth-source and finite-operation descriptors remain passive/operation-specific; configured/static available never proves credentials or vendor entitlement. Web receives non-secret metadata and `no-store` HTTP responses.

`packages/server/src/runtime/model-catalog.test.ts` adds only one missing composed OpenRouter static/personalized/operator/scope-empty/replacement proof. Existing Core catalogue, SDK personalization and selected registry import tests supply33 Docker passes (one new), one strict changed root; no product change, new HTTP/UI/network contract, reference SDK/installed/browser/production/full-root campaign. Other05b/cloud/effective-policy/final evidence requirements and historical failures remain separate.

### Installed provider/media package boundary

The 06a package review closes the actual changed artifact/declaration risk, not a new functional/model-host campaign. One case in `tests/functional-parity/installed-executable.test.ts` reuses its genuine outside-checkout source rebuild/Core+CLI archives/offline install/no workspace links/executable PATH and install-script-denial safeguards. `fixtures/sdk/mod01-package.ts` compiles against installed strict public declarations (no skipLibCheck), including typed cloud/scoped-tool options and rejected profile-as-key strings. Runtime resolves sharp/saxes only inside consumer, executes the actual packed native worker on independent2400×1200 PNG→2000×1000, parses synthetic web/role XML with separate regions/final-only native credentials/cache/strict tools/two10-token SDK responses, and invokes installed CLI offline named-profile listing without subject disclosure.

Product/package/lock files unchanged. First build/workspace-parity types/one changed strict root/one installed case PASS;399 other harness cases unselected. Original Core wire/emitted print-JSON-RPC/authenticated HTTP/Settings proofs remain independently scoped and are not replaced by import/metadata checks. No reference SDK/account/browser/production/full-root/public registry/OS or all-model certificate; future package/declaration changes recheck affected risks only.06a delivered, other effective/cloud/offline/final audit requirements and historical failures remain.

### Custom lifecycle and restricted rename

Discovery accepts explicit keyless HTTP(S) API bases or supported full request endpoints, preserving proxy paths without synthetic authentication. Server discovery caches bind to the actual provider instance; replacement, reload, rename and old-ID reuse discard stale sources and late results. Explicit disconnection persists across reconciliation/restart. Metadata-only edits omit unchanged secrets; PUT cannot change identity.

`POST /api/provider-registry/custom/:id/rename` requires credentials/configuration administrator capabilities and the ordinary Origin boundary. Its only body fields are `{ id, revision }`; built-in IDs are immutable. `GET /custom` retains its array and exposes passive `X-AiHarness-Provider-Rename` capability metadata. Missing/invalid metadata disables Web rename. Settings names exact custom IDs and reloads canonical providers/auth/catalogue/scoped defaults/effective configuration after every outcome, guarded against retired workspace/session/selection results.

[WARNING] Rename is OFF by default. Only `AI_HARNESS_PROVIDER_RENAME_EXCLUSIVE_HOST=1` (exact value) or `providerRenameExclusiveHost: true` opts into a temporary restricted SINGLE-WRITER host. Stop all CLI/other servers/external writers first; independently administer data/session/config/trust/installed-code paths outside editable allowed roots. Activating over a still-owned prior host is refused. This is not OS process isolation or shared-runtime admission.

Actual awaited operation leases cover session/config/profile/start/reload owners, including disconnects and queued child admission. Detached work continuing after HTTP 202 is separately checked through fresh active-run inventories. Rename owns exclusion through registry rollback/reconciliation and the final intent-settlement handshake. Busy agents/PTYs, current or historical session references, qualified disabled child profiles, environment selectors, global/project agent settings and unsafe/legacy/oversized inventories refuse rather than rewrite history or grant trust.

Restricted mode refuses legacy chat/upgrades, shell/PTY, executable package/extension commands, active MCP, file/workspace HTTP (including Git helpers), and unleased model/tool/resource mutations. It imports no third-party Node generation, injects no persistent MCP host into agents, refuses credential commands and cancels bash/PowerShell/Git-search/codemode tools. Default-OFF ordinary host/npm behavior is unchanged. Privileged embedders remain responsible for their own code and manual listeners.

The bounded fresh ConfigurationStore transaction rewrites only exact provider and `oldId:` model/enabled-model references across global/projects/sessions, refuses non-canonical case/whitespace or slash-qualified aliases before publishing an intent, preserves inheritance/siblings and compares publication bytes plus observed file identity for rollback. Registry CAS likewise detects observable replacement/ABA. These are optimistic checks, not hostile-writer atomic compare-exchange.

[WARNING] Two metadata files are NOT crash-atomic. A private bounded `config.json.provider-intent.json` pending/malformed/linked/uncertain intent blocks initialization, listener publication and mutations. Never auto-replay, clear by PID, or force-clear online. With EVERY writer stopped, preserve metadata/credentials/intent/reference inventories, inspect intervening edits and choose/verify one coherent outcome without guessing or moving secrets or rewriting history. Remove the intent only after explicit offline reconciliation, then restart. A settled marker is safe to retain.

Provider OAuth remains Device Flow; it has no pasted callback endpoint. The shared inline `OAuthPasteInput` is used by genuine MCP callback flows. It is inert before explicit flow admission, bounded to 8,192 characters, transient, non-autofocusing and acknowledgement-gated; Enter preserves native composition and legacy keyCode 229 rather than submitting. Original MCP labels/layout/polling/trust/status/cancel ownership remain in the host.

### Add a provider

1. Add the Core implementation and factory mapping.
2. Add Server configuration, credentials, discovery/OAuth, and proxy handling as applicable.
3. Update CLI command/RPC initialization and Web settings/catalogue behavior.
4. Export public Core contracts from `packages/core/src/index.ts`.
5. Test streaming completion, cancellation, malformed remote data, secrets, and usage.


## Common Changes

- Change a contract here only after inspecting its named implementation and colocated tests; use the [overview](./providers.md) for shared entry points.
- For a cross-host change, follow the package boundaries in [project-map.md](../../project-map.md) and retain distinct CLI, HTTP and browser evidence.

## Associated Tests

Use the test paths named in the sections above and the [shared evidence inventory](./provider-tests.md#associated-tests). Historical counts do not replace running the relevant current tests.

## Related Domains

- [Domain overview](./providers.md) — shared contracts and entry points.
- [Sessions](../sessions/sessions.md) — related domain contracts and cross-package ownership.
