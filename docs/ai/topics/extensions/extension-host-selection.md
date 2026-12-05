# Owned Extension Host Selection

> **Navigation:** Read [project-map.md](../../project-map.md) first. The [native extension contract](./native-extension-contract.md) owns the cross-host effect matrix.

## Overview

The user approved active model/thinking/tool control after the message/queue/stop lot, requesting the same functional control as pinned Pi/Pi Web. Native APIs, scope/ownership and ordinary host selectors remain authoritative; no foreign ABI/import compatibility follows.

Current delivery is the optional Core selection contract plus **actual RPC, Main CLI and detached-runtime/Server-Web composition**. Do not mistake earlier message/stop adapters for this new authority or ask again for approval of this same selection scope.

## Architecture and Entry Points

| File | Responsibility |
|---|---|
| Core `extensions/host-selection.ts` | Bounded own-data input/state, immutable scope, fresh authorization and fixed results |
| Core `extensions/host-control.ts` | Optional `hostControl.selection`, registry lifetime and parent/child/context scope binding |
| Core `extensions/index.ts` | Public-root selection factory and types |
| CLI `index.ts`, `commands/handler.ts` | Main input/tool binding, ordinary selector reuse and live provider/tool consumers |
| CLI `rpc/rpc-controller.ts` | Current selector state, ordinary model/thinking setters, next-turn tool declarations |
| CLI `cli/fixtures/extension-host-control-rpc.mjs` | Emitted/installed synthetic control and physical-request evidence |
| Core `agent/runtime.ts`, Server `runtime/agent-selection-policy.ts` and `services.ts` | Explicit owned composition, ordinary configured catalogue/session policy and live consumers |
| Web `components/ChatView.tsx` | Canonical selection refresh without a model run or browser plugin code |

## Public Contracts

`createExtensionHostSelection` requires explicit canonical `{sessionId,cwd}`, owner signal, fresh `authorize`, passive `read` and owned `apply` callbacks. Construction never discovers a runtime, credentials or packages. The optional capability is `context.hostControl?.selection`; old contexts/borrowed controllers remain valid without it.

- `read(options?)` returns `{status:'accepted',state}` or a fixed refused/cancelled/failed result.
- State contains current provider/model/thinking and active/available tool **names**, not credential data or an automatically refreshed remote catalogue.
- `apply({kind:'model',provider,model})` selects the configured model for this host/session.
- `apply({kind:'thinking',level})` uses native levels; the adapter clamps to current model capabilities.
- `apply({kind:'tools',names})` selects model declarations from currently admitted names. Unknown/hidden/unavailable names are ignored, not privileged registration or connection requests. Empty names disables all declarations.

Input/state own JSON is bounded to64 KiB; identifiers are nonblank/control-free strings up to256 characters; tool arrays cap at1,000. Accessors, unknown authority fields (including persistence/credentials) and invalid levels/types refuse before authorization. Read results reject unexpected host fields rather than leaking them. Copied state and nested arrays are frozen. Host producers must omit an unspecified optional `model` key rather than include own `undefined`; strict JSON/privacy validation is not relaxed. Accepted means host mutation admission, not provider completion or cross-host fulfilment.

Owner/caller cancellation withdraws pending authority and drains late failures; admitted mutations are not rolled back. Registry command/tool/context-hook lifetimes retire retained child handles at return/throw/unload. Parent control, child selection and invocation scopes must all match; a deliberately inconsistent parent cannot grant a matching child. Existing context-hook patch protection preserves the whole original host capability.

## RPC Critical Flows

1. Startup explicitly opts into the existing host-control canonical-cwd/fresh-trust resolvers.
2. A registered command or model tool receives the selection child bound to that invocation/session/cwd.
3. Model application reuses configured providers, normal model catalogue admission and source-map stability; unconfigured authentication or an unavailable model refuses. Recheck scope/trust/current run/revision after asynchronous lookup before publishing.
4. `selectModel`/`selectThinking` update current controller/session state and clamp thinking exactly as ordinary RPC selectors do. They do not write global/project defaults or enroll credentials.
5. The next physical provider call reads the selected provider/model/thinking. Tool declaration resolution intersects the selected names with the host's actual static/dynamic declarations. Selecting a name cannot bypass `--tools`, exposure or MCP admission.
6. Passive reads use current/cached admitted tool names and never prepare MCP or perform model discovery. Native hosts also return optional `toolMetadata` rows with descriptions, exposure, registration ownership and detached parameter schemas. Rows describe only already-admitted names; missing or oversized metadata does not remove a name or confer execution authority. The projection rejects executable/accessor/proxy schema data and applies native output redaction. Explicit model selection retains ordinary selector discovery/offline policy.

Active tool selection is controller-local and reset on native session navigation, not a settings-file rewrite. Model/thinking changes use normal session persistence. A revision guard refuses stale asynchronous selection publication. Ordinary operator abort retires pending capability lifetimes without silently undoing admitted selections.

## Main CLI Flow

Main commands/model tools use the same child capability and fresh canonical/session/trust/epoch/caller fencing. Model changes reuse `availableCommandModels`/`selectCommandModel` rather than dispatching command strings; session model/provider/thinking persist without a defaults-file rewrite. A revision/source-map guard checks asynchronous admission. Each physical turn and queued-image preparation refreshes the current provider/model; a startup-captured provider must not defeat selection from a model tool. Thinking clamps to current capabilities. Declarations intersect selected names with the actual loadout; passive names are admitted static/cached declarations, never MCP connection requests. Native navigation/reload/delete reset local selection, ordinary interruption does not undo it.

The existing four-mode Main fixture now changes to a configured synthetic provider/model, applies clamped thinking and keeps only the stop tool. Subsequent physical requests assert all three selected values. TTY additionally calls the retired selection and expects cancellation; settings bytes and normal image/trust/settlement behavior remain protected. Separate genuinely installed regular/fullscreen/JSON scenarios execute the same probe. Explicit selection activates admitted deferred declarations and, under the 2026-11-27 approval, can promote codemode declarations through the same shared loadout, including cached dynamic candidates. Search alone still leaves codemode tools script-only; hidden tools and codemode-only host presentation remain protected. Broader tool-exposure combinations are not silently certified or excluded.

## Detached Runtime and Server/Web Flow

Normal Server opts into explicit `resolveHostSelection`/`applyHostSelection` callbacks; exclusive provider administration and borrowed SDK runtimes do not acquire authority. Passive policy reads use effective configuration and admitted static/cached declarations, never model discovery or MCP preparation. Explicit model application checks configured authentication, available/enabled models, environment locks, source stability and fresh canonical cwd/trust/configuration before session-only persistence. Thinking clamps to native capabilities; tool selection is runtime-local, not a configuration write. Host callbacks must honor cancellation and `isCurrent` before publishing after awaits; even an idle → replacement run → idle transition retires pending mutation authority.

Physical turns and queued-image preparation resolve the explicitly selected provider/model. Initial ordinary run choices must not be overwritten by session defaults. Actual prepared declarations intersect selected tool names; a selected model without tool support removes declarations. Selection-aware runtimes forward full native thinking levels (including `max`); bare runtimes retain their earlier `max` → `xhigh` behavior. Reload/deletion/scope retirement clears local selection, while model/thinking use native durable session fields. Cold startup does not promise restoration of ephemeral tool-name selection.

An unselected turn keeps its already-admitted provider, including native fallback after a virtual route unload; enabling selection must not force it through a missing logical alias again. After an explicit selection, actual turn provider/model identity supplies missing response labels before journal/accounting, rather than inheriting the run's original provider. Returned physical routing identities remain authoritative.

Accepted mutations publish a payload-free `extension.selection` notification, not a fake run or model request. Web rereads canonical session/effective configuration under view/sequence, refresh-revision and setting-intent guards. Session provider presentation remains view-local; a later explicit operator provider choice clears that override without rewriting defaults or credentials. Only inert native fields reach the browser.

## Deferred Declaration Selection

Core `tools/tool-search.ts` owns passive `getAvailableTools()` and explicit `activateTools(names)` on native loadouts. Availability includes admitted deferred/codemode metadata without waiting for source connections. Activation shares the existing1,000-name cap with search; explicit selection can promote codemode names, but search/branch-loaded names alone cannot. Unknown/hidden names remain excluded, and withdrawal removes cached promotions. Codemode-only mode remains authoritative. No forged tool-search receipt or branch activation is created by a host choice.

Main, RPC and detached runtime use these same methods before actual declaration resolution, not a second tool registry. RPC distinguishes idle available metadata from active declarations without preparation or billing; native prepared loadouts are authoritative rather than augmented with stale startup declarations. Server uses explicit host-only `supportsTools` metadata instead of mistaking an empty static catalogue for model incapability; this field is stripped before public selection state. Model-without-tools and chat-only policy still remove declarations.

Core cached-dynamic tests do not certify a new live MCP activation pathway. Server `api/mcp-content-http.test.ts` now separately proves selection/execution against an already-admitted real stdio peer: passive idle inspection does not prepare MCP or start a model, and a model tool subsequently activates an available deferred resource operation for the next declarations. Explicit normal prompt preparation precedes this; immediate post-registration activation is now approved but not yet implemented. See audit §§54/59 for evidence and §55 for remaining closure decisions.

## Associated Tests and Boundaries

- Core `extensions/host-selection.test.ts`: copies/frozen state, bounds/accessors/unknown authority, passive privacy, owner/caller cancellation, late failure and real registry parent/child/context ownership.
- CLI `rpc/rpc-host-control.test.ts`: a real model tool selects a configured provider/model, clamps thinking and removes unknown/host-excluded tools; the **next physical transport** receives the chosen model/thinking/tool array. Missing configuration refuses and retained handles cancel.
- Existing complete RPC/JSON/private-state/process owners are reused, not replaced by synthetic callback admission alone.
- `cli/fixtures/extension-host-control-rpc.mjs` adds selection of a configured native alias, thinking clamp and an explicitly promoted codemode declaration to both emitted memory/durable scenarios. Its hard-coded Mock transport verifies actual subsequent request options; no live account or transport switch exists.
- The existing genuine outside-checkout packed/installed RPC PATH-bin test independently executes that same durable fixture. This is not Server/HTTP/browser or whole-installed-suite selection credit; Main CLI has its distinct fixture and installed scenarios described above.

- Core `agent/runtime.test.ts` preserves bare-runtime legacy reasoning and proves full native levels on physical turns for selection-aware hosts.
- Server `api/extension-execution-http.test.ts` uses an actual model tool to change the next physical model/thinking/tool array, cancels retained selection and refuses unconfigured/disabled models plus stale lookup after a replacement run. Configuration bytes remain unchanged by extension selection.
- Server `api/virtual-model-http.test.ts` preserves unloaded-router physical fallback and proves model-tool switching to a different configured synthetic provider with actual response/usage attribution. `api/typescript-extensions-process.test.ts` independently verifies compiled Core/Server command selection plus a model-tool cross-provider physical/persistence/accounting journey; this is not a packed installed Server receipt.
- Real `e2e/extension-execution-live.spec.ts` host-control case selects while idle, reflects the canonical model without a client model POST, then executes native sends and cold-restores the model. Separate real provider/package regression cases preserve ordinary selection and lifecycle boundaries.

- Core `agent/image-append.test.ts`, Server `api/virtual-model-http.test.ts` and RPC `rpc/rpc-host-control.test.ts` separately prove ordinary queued images use the selected destination's append-time resize limits while earlier prepared images remain unchanged. CLI `cli/image-preparation-process.test.ts` additionally proves an owned RPC model-tool selection from a virtual to configured physical provider during a real loopback image/tool journey and cold restart. Keep the RPC input channel open until native settlement for live control; EOF still retires authority. These are ordinary user/tool images, not rich extension-originated messages or an installed/browser image-selection certificate.

### Selection observations

`api.on('selection:model', receipt => ...)` observes a committed logical model choice with `sessionId`, `provider`, `model`, `previousProvider` and `previousModel` (null when absent). `api.on('selection:thinking', receipt => ...)` receives `sessionId`, `level` and `previousLevel`. Main, RPC and normal Server support these frozen Node receipts on their existing native or owned mutation paths. Web uses its existing native session picker; it does not receive a new event frame.

Rejected or unchanged choices, passive startup restoration and physical routing do not notify. Owner/generation retirement or stale session/workspace can suppress an unpublished receipt without undoing the committed write. See audit §§200–203 and the [host-by-host closure map](../../../audit/pi-functional-differences/AUDIT-1.md#204-ext-02--verify-closure-of-approved-native-extension-impact) for separate emitted, installed, HTTP and browser receipts.

## Common Changes

- Add a selection field/action in `host-selection.ts` only with explicit authority approval, exact-key validation and passive-state privacy/cancellation tests.
- Compose another host through its **ordinary admitted selectors and actual next-turn consumers**; require separate process/HTTP/browser evidence instead of claiming effect from session metadata writes.
- When adding dynamic tool sources, populate available names only after normal admission; keep reads passive and resolve declarations against the fresh actual source, not stale cached authority.

## Related Domains

- [Native extension contract](./native-extension-contract.md) — ownership, messages and cross-host UI/effect map.
- [Providers](../providers/providers.md) — model/authentication capabilities and native physical identity.
- [Run lifecycle](../sessions/run-lifecycle.md) — admission, cancellation and durable settlement.
