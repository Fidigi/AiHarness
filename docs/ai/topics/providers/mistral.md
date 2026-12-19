# Mistral

> **Navigation:** Read [project-map.md](../../project-map.md) first, then the [providers overview](./providers.md) for shared entry points and contracts.

## Overview

Owns the explicit Mistral custom dialect and independently acquired private continuation subset. Do not equate compatible transport with native policy authority. Historical evidence does not replace current-checkout validation.

### Native Mistral custom dialect

Public `MistralProvider` implements the pinned `mistral-conversations` API as native SSE at `/v1/chat/completions`, not the unrelated stateful Conversations REST service. Core accepts a root, versioned API base or full chat endpoint; proxy paths survive and URL credentials/query/fragment refuse. Bearer credentials remain explicit runtime inputs; no foreign token/configuration file is loaded. Native Mistral/TypeSafe keys use HTTP header representation checks rather than guessed key prefixes, and native header-construction failures have value-free diagnostics before dispatch. Server custom-provider CRUD and Settings expose `dialect: 'mistral-conversations'`; encrypted storage, capability/Origin checks and custom-ID lifecycle remain unchanged. `mistral` is **not** a newly reserved factory/built-in ID, so existing custom configurations retain their identity.

Core factory and typed SDK config separately accept `type: 'mistral-conversations'` / `ProviderType.MISTRAL_CONVERSATIONS`, with an explicit key. When no model is configured, both direct construction and the native factory select `mistral-medium-latest` (Pi 1.8.0). Explicit models, including older aliases configured against a compatible service, are not rewritten. SDK construction remains lazy; bare `mistral` stays dynamically registerable for existing CLI/extensions. No persisted-ID migration or new credential source is added. An unset output cap is omitted; explicit caps keep native `max_tokens`, not a default-cap guarantee.

Successful measured usage additionally prices the captured requested physical model against pinned Mistral prices, with disjoint input/output/cache tokens. Mutating configuration during callbacks or a known response alias cannot price an unknown requested model. Core factory/transport, two-turn SDK/redaction/accounting and genuine strict packed/installed controls cover this bounded composition; all forty effective profiles and real vendor accounts remain unqualified.

Native CLI/JSON/RPC composition already accepts `mistral-conversations` through the shared credential resolver; its separate scoped delivery is recorded in MOD-01. For the still-free extension label `mistral`, explicitly register the adapter in a trusted extension, then select `--model mistral/magistral-medium-latest`. The existing credential resolver supplies `MISTRAL_API_KEY`, trusted commands or encrypted native credentials; passive `--offline` still suppresses automatic discovery/command/refresh work, not explicit prompts:

```js
import { MistralProvider } from '@ai-harness/core';
export default api => api.registerProvider('mistral', {
  defaultConfig: { model: 'magistral-medium-latest' },
  create: config => new MistralProvider(config),
});
```

`mistral-metadata.ts` owns 42 reviewed chat profiles, including the two [Pi 1.8.0 catalogue additions](../../../audit/pi-functional-differences/evidence/2026-12-16-new10-inventory/README.md#mistral-conversations-catalogue-additions-and-refreshes), `ministral-14b-latest` and `zai-glm-5-4`. The adapter reevaluates the exact profile per request, admits image blocks for the 22 vision IDs and omits image/reasoning controls for unknown IDs. Twelve IDs have reasoning maps. GLM-5.4 supports `low`, `high` and `max`; explicit `off` clamps to `low` in the simple path, while a direct SDK call with no thinking preference omits `reasoning_effort`. The refreshed limits and estimates for Magistral Medium, the latest 3B/8B Ministral aliases, and Voxtral Small do not reprice saved usage or rewrite operator records.

`MistralProvider.getPublishedModels()` supplies defensive copies for offline Core/CLI/RPC/Server projection regardless of the operator alias. Older profiles and the existing default remain selectable; this catalogue is not the exact Pi 1.8.0 passive list. Unknown IDs remain configurable/discoverable without borrowing known limits or prices. `/models` discovery remains network-backed. Server Import imports only discovered IDs, enriching known ones without overwriting existing operator records. Static metadata does not replace discovery, configure a provider or prove vendor availability.

Text/thinking stream order and awaited callbacks, replayed native reasoning blocks, nine-character collision-safe tool IDs, strict final arguments, tool-error attribution, native user/tool image fields and authenticated cache-read usage are conserved. `sessionId` supplies `prompt_cache_key`/default `x-affinity`; `cacheRetention: 'none'` removes both. No background warming is enabled. Streams require a valid finish reason, recognize `length`/`model_length`, refuse explicit errors before mixed-frame output or pending tools, and report cancellation/body errors without reflecting private data. Shared request/event/output/tool/deadline bounds apply. Cancellation is rechecked between buffered parts/events, tool callbacks and completion, so only already-entered callbacks remain admitted. [Bounded SSE framing](../../../audit/pi-functional-differences/evidence/2026-12-16-new10-inventory/README.md#mistral-sse-framing-and-error-finish) shares `sse-frames.ts` with Codex. Accept split CRLF, mixed LF/CRLF/CR, multiline `data` and a final frame at EOF; keep strict UTF-8 and the 1 MiB assembled-frame cap, counting framing bytes. The native turn runner can retry an `error` finish before observable output within its existing budget; it never resends a visible prefix.

Configured catalogues and RPC model selection/readback use optional `AiProvider.getModelApi(model)` bindings instead of treating provider IDs as dialects. Live declarations override published API metadata; unavailable Mistral profiles retain their published API. Configured undeclared/invalid/throwing bindings do not inherit that native claim, and standalone descriptor helpers require an explicit binding to replace their legacy API projection. Native `bedrock` now declares `bedrock-converse-stream` for its binary streaming path; JSON `chat()` remains separate. This metadata never configures a provider, grants credentials or selects a transport. Legacy/undeclared descriptor fields remain compatibility heuristics, not full effective-profile proof.

Completed Mistral responses record `api: 'mistral-conversations'` in canonical assistant messages and native JSONL entries. Canonical model-context conversion and native message copies retain that optional bounded inert identifier. Print/JSON/RPC execution conserves it; replay uses the recorded API rather than the current provider binding. Legacy journals remain without canonical API evidence and keep the old JSON compatibility projection, never acquiring a retroactive Mistral claim. Other providers' response/history projections are not upgraded by their catalogue declaration alone. Partial/error-only JSON lifecycle frames without a final response API still use the legacy projection; they are not native-API evidence.

This is local native dialect/catalogue execution, not live-account qualification, model-specific image resizing, complete automatic output/context reserve policy, an opaque transcript ABI or full provider/transport descriptor qualification. These remaining boundaries stay explicit in [the matrix](./provider-matrix.md).

### Native Mistral independently acquired continuation subset

The independent receipt, based on `1f8925a`, binds all40 pinned Mistral profiles through the actual lazy native SDK/provider:840 HTTPS/SSE requests,40 seeds,800 whole replay projections,1960 response frames and one auth negative. This is independent Mistral authority, not generic Chat Completions reuse. Eleven declared reasoners use explicit high;29 nonreasoners returning thinking are synthetic controls. Twenty-one vision declarations produce84 synthetic image fields, not image decoding/resizing. Explicit max64/cache-none/auto choice does not qualify omitted/default/simple/context/reserve policies. Existing numeric accounting for the two all-zero tables (`labs-devstral-small-2512`, `labs-leanstral-1-5-1`) is preserved, not proof of free service.

`MistralProvider` grants private admission only to its exact constructor and a known actual prepared model. A private body binding owns configured provider/API/model identity, not subclasses, public getters, response aliases or neighbouring C adapters. `mistral-replay.ts` captures ordered text/unsigned thinking/tools; same-owner reasoning replays natively, foreign visible reasoning becomes text, and failed producers or opaque-only blocks disappear. Independently measured Mistral nine-character foreign tool-ID normalization keeps calls/results paired. Leading systems merge before native lowering; native user/tool image arrays and unsupported-image placeholders follow Mistral's measured dialect. Derived/unknown requests retain their legacy behavior. Completion callbacks are awaited; unexpected native failures remain value-free. Authentication, allocation/default caps, cache/session options and usage arithmetic are unchanged.

`mistral-continuation.test.ts` passes42 cases:1680 whole reference bodies through both facades,160 leading-system requests and80 durable paths/400 calls/80 tool effects,plus getter/provenance/summary/terminal controls,total2255 request assertions. Credential-safe0600 reload, guarded exports, edits/raw clones, parent-first active ancestry versus raw membership, public summaries and supplied compaction remain distinct. Existing Core19/HTTP1/emitted CLI7 controls also pass; the installed consumer retains its original5 requests/root-dispatcher guards and adds1680 reference bodies,total1685,passing parity/root. Those installed body loops add no new lifecycle/getter/system/media/durable/PATH-bin/host/account authority; counts are source assertions, not independently printed transport counters.

Eight development overlays/42 stopped full-mode readbacks retain the parent reported compiler SIGSEGV (no RED test denominator),typing/oracle failures and a later reported compiler SIGABRT before final strict69/four files PASS. The static pricing checker initially used a different floating-point operation order;its failed script/logs are retained and corrected without SDK reacquisition. No unchanged native retry or incident repair is claimed.

Freeze1910/full modes/Markdown,Node24.15.0/npm12.1.0/TypeScript5.9.3,four type gates including34 explicit test roots,2882 focused/53 files and actual1599 included/311 absent/36 emitted readback PASS. Browser setup reports Core compiler SIGSEGV before any browser cases;the original report's zero-case `ok:true` is not acceptance. Production also reports Core compiler SIGSEGV:no final image or invocation of the prepared1680-body Node26 smoke. Parity408/two FAIL and root10203/three FAIL remain open:four actual-argv compiler signals and one ordinary missing PTY-exit observation. Including development/browser/production,eight signals comprise five SIGSEGV,two SIGTRAP,one SIGABRT;four actual-argv/four reported compiler phases. Fatal text/stack/null status proves no issuer or resource cause;missing PTY exit proves no termination signal.

Ten stopped owned containers were inspected/read back/removed;protected metadata,176 predecessor receipts,eight axes/23 tasks/37-of43 and partial statuses are conserved. Seven later docs are separately bound,not application/image qualification. Photon/before-persistence images remain unapproved/unimplemented;no whole-owner/default/media/host/account acceptance or goal completion.


## Common Changes

- Change a contract here only after inspecting its named implementation and colocated tests; use the [overview](./providers.md) for shared entry points.
- For a cross-host change, follow the package boundaries in [project-map.md](../../project-map.md) and retain distinct CLI, HTTP and browser evidence.

## Associated Tests

Use the test paths named in the sections above and the [shared evidence inventory](./provider-tests.md#associated-tests). Historical counts do not replace running the relevant current tests.

## Related Domains

- [Domain overview](./providers.md) — shared contracts and entry points.
- [Sessions](../sessions/sessions.md) — related domain contracts and cross-package ownership.
