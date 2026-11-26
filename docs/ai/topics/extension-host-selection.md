# Owned Extension Host Selection

> **Navigation:** Read [project-map.md](../project-map.md) first. The [native extension contract](./native-extension-contract.md) owns the cross-host effect matrix.

## Overview

The user approved active model/thinking/tool control after the message/queue/stop lot, requesting the same functional control as pinned Pi/Pi Web. Native APIs, scope/ownership and ordinary host selectors remain authoritative; no foreign ABI/import compatibility follows.

Current delivery is the optional Core selection contract and **actual RPC composition**. Main CLI and detached runtime/Server-Web selection adapters are not yet supplied. Do not mistake earlier message/stop adapters for this new authority or ask again for approval of this same selection scope.

## Architecture and Entry Points

| File | Responsibility |
|---|---|
| Core `extensions/host-selection.ts` | Bounded own-data input/state, immutable scope, fresh authorization and fixed results |
| Core `extensions/host-control.ts` | Optional `hostControl.selection`, registry lifetime and parent/child/context scope binding |
| Core `extensions/index.ts` | Public-root selection factory and types |
| CLI `rpc/rpc-controller.ts` | Current selector state, ordinary model/thinking setters, next-turn tool declarations |
| CLI `cli/fixtures/extension-host-control-rpc.mjs` | Emitted/installed synthetic control and physical-request evidence |

## Public Contracts

`createExtensionHostSelection` requires explicit canonical `{sessionId,cwd}`, owner signal, fresh `authorize`, passive `read` and owned `apply` callbacks. Construction never discovers a runtime, credentials or packages. The optional capability is `context.hostControl?.selection`; old contexts/borrowed controllers remain valid without it.

- `read(options?)` returns `{status:'accepted',state}` or a fixed refused/cancelled/failed result.
- State contains current provider/model/thinking and active/available tool **names**, not credential data or an automatically refreshed remote catalogue.
- `apply({kind:'model',provider,model})` selects the configured model for this host/session.
- `apply({kind:'thinking',level})` uses native levels; the adapter clamps to current model capabilities.
- `apply({kind:'tools',names})` selects model declarations from currently admitted names. Unknown/hidden/unavailable names are ignored, not privileged registration or connection requests. Empty names disables all declarations.

Input/state own JSON is bounded to64 KiB; identifiers are nonblank/control-free strings up to256 characters; tool arrays cap at1,000. Accessors, unknown authority fields (including persistence/credentials) and invalid levels/types refuse before authorization. Read results reject unexpected host fields rather than leaking them. Copied state and nested arrays are frozen. Accepted means host mutation admission, not provider completion or cross-host fulfilment.

Owner/caller cancellation withdraws pending authority and drains late failures; admitted mutations are not rolled back. Registry command/tool/context-hook lifetimes retire retained child handles at return/throw/unload. Parent control, child selection and invocation scopes must all match; a deliberately inconsistent parent cannot grant a matching child. Existing context-hook patch protection preserves the whole original host capability.

## RPC Critical Flows

1. Startup explicitly opts into the existing host-control canonical-cwd/fresh-trust resolvers.
2. A registered command or model tool receives the selection child bound to that invocation/session/cwd.
3. Model application reuses configured providers, normal model catalogue admission and source-map stability; unconfigured authentication or an unavailable model refuses. Recheck scope/trust/current run/revision after asynchronous lookup before publishing.
4. `selectModel`/`selectThinking` update current controller/session state and clamp thinking exactly as ordinary RPC selectors do. They do not write global/project defaults or enroll credentials.
5. The next physical provider call reads the selected provider/model/thinking. Tool declaration resolution intersects the selected names with the host's actual static/dynamic declarations. Selecting a name cannot bypass `--tools`, exposure or MCP admission.
6. Passive reads use current/cached admitted tool names and never prepare MCP or perform model discovery. Explicit model selection retains ordinary selector discovery/offline policy.

Active tool selection is controller-local and reset on native session navigation, not a settings-file rewrite. Model/thinking changes use normal session persistence. A revision guard refuses stale asynchronous selection publication. Ordinary operator abort retires pending capability lifetimes without silently undoing admitted selections.

## Associated Tests and Boundaries

- Core `extensions/host-selection.test.ts`: copies/frozen state, bounds/accessors/unknown authority, passive privacy, owner/caller cancellation, late failure and real registry parent/child/context ownership.
- CLI `rpc/rpc-host-control.test.ts`: a real model tool selects a configured provider/model, clamps thinking and removes unknown/host-excluded tools; the **next physical transport** receives the chosen model/thinking/tool array. Missing configuration refuses and retained handles cancel.
- Existing complete RPC/JSON/private-state/process owners are reused, not replaced by synthetic callback admission alone.
- `cli/fixtures/extension-host-control-rpc.mjs` adds selection of a configured native alias, thinking clamp and empty declarations to both emitted memory/durable scenarios. Its hard-coded Mock transport verifies actual subsequent request options; no live account or transport switch exists.
- The existing genuine outside-checkout packed/installed RPC PATH-bin test independently executes that same durable fixture. This is not new Main CLI, Server/HTTP/browser or whole-installed-suite selection credit.

See audit §51 for exact commands, immutable source/image inputs and failed/passing receipts. EXT-02 remains PARTIAL; active selection is not builtin overlays, live registration, navigation/reload, physical wire interception, persistent UI/editor/shortcuts or immediate MCP activation.

## Common Changes

- Add a selection field/action in `host-selection.ts` only with explicit authority approval, exact-key validation and passive-state privacy/cancellation tests.
- Compose another host through its **ordinary admitted selectors and actual next-turn consumers**; require separate process/HTTP/browser evidence instead of claiming effect from session metadata writes.
- When adding dynamic tool sources, populate available names only after normal admission; keep reads passive and resolve declarations against the fresh actual source, not stale cached authority.

## Related Domains

- [Native extension contract](./native-extension-contract.md) — ownership, messages and cross-host UI/effect map.
- [Providers](./providers.md) — model/authentication capabilities and native physical identity.
- [Run lifecycle](./run-lifecycle.md) — admission, cancellation and durable settlement.
