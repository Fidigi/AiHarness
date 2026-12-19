# AI Providers and Models

> **Navigation:** See [`project-map.md`](../../project-map.md) for repository boundaries and Docker validation.

## Focused Reading

Load only the subtopic relevant to the change; the original sections are preserved in these files.

| Topic | Scope |
|---|---|
| [Native Policy Boundaries](./native-policy-boundaries.md) | Native construction intent and Bedrock prompt-cache hints have independent admission rules |
| [Anthropic](./anthropic.md) | Owns original Anthropic tool, image and signed-continuation policy, plus explicit OAuth and workload host composition |
| [Image Preparation](./image-preparation.md) | Owns model-aware image preparation, physical append, routed limits and outgoing image blocking |
| [Bedrock Credentials](./bedrock-credentials.md) | Owns explicit Bedrock credential sources, role chains, source-bound caching and trusted host composition |
| [Bedrock](./bedrock.md) | Owns native Bedrock caller tools, binary streaming, reasoning and exact-profile continuation |
| [Vertex Authentication](./vertex-authentication.md) | Owns explicit Vertex authentication sources, cloud-key provenance, ADC exchange and host admission |
| [Google / Vertex](./google-vertex.md) | Owns native Google/Vertex caller tools, unsigned results, image placement and generation projections |
| [Azure](./azure.md) | Owns Azure endpoint/API selection, native caller tools and private Chat Completions continuation |
| [OpenAI Responses](./openai-responses.md) | Owns original Responses system/history/tool/scalar/image policy and mixed OpenAI host composition |
| [Native Chat Providers](./native-chat-providers.md) | Owns Cerebras, DeepSeek, Groq and Z.ai native Chat Completions contracts and their independently scoped continuation evidence |
| [Moonshot](./moonshot.md) | Owns independently scoped global and CN Moonshot native Chat Completions, continuation and host boundaries |
| [OpenCode](./opencode.md) | Owns the distinct OpenCode Zen and Go mixed-API adapters and their independently acquired private continuation contracts |
| [Kimi Coding](./kimi-coding.md) | Owns Kimi Coding Messages inference, explicit issuer/live OAuth and CLI/Server/Settings composition |
| [Hosted Chat Providers](./hosted-chat-providers.md) | Owns Xiaomi, Hugging Face, Together, Baseten, Ant Ling and NVIDIA Chat Completions contracts |
| [Fireworks](./fireworks.md) | Owns mixed Fireworks Messages and Chat Completions policy and the independently bound continuation contracts for each API |
| [Meta](./meta.md) | Owns supplied-key Meta Responses and explicit Muse issuer/live OAuth composition |
| [xAI](./xai.md) | This topic owns the focused sections below, extracted from the providers reference |
| [MiniMax](./minimax.md) | Owns global/CN MiniMax Messages, private continuation and guarded simple allocation |
| [Mistral](./mistral.md) | Owns the explicit Mistral custom dialect and independently acquired private continuation subset |
| [Specialized Services](./specialized-services.md) | This topic owns the focused sections below, extracted from the providers reference |
| [OpenRouter](./openrouter.md) | This topic owns the focused sections below, extracted from the providers reference |
| [Request Admission](./request-admission.md) | Owns shared streaming-error/tool-argument handling, passive discovery/credentials, model-scope resolution and bounded request admission |
| [Provider Lifecycle](./provider-lifecycle.md) | Owns shared request execution, catalogue refresh, package-boundary evidence and restricted custom-provider rename |
| [Provider Tests](./provider-tests.md) | Owns the shared provider test inventory |

## Overview

Providers normalize chat, streaming, reasoning, tool calls, images, discovery, retries, and usage across built-in and extension-defined backends. Core owns provider execution, network policy, credential lifecycle/storage contracts, redaction, and non-secret published model metadata. Server composes those contracts for catalogue merging, custom providers/models, OAuth, and usage persistence; CLI uses the same Core services directly.

Provider responses become persisted messages through the conversation paths described in [`sessions.md`](../sessions/sessions.md); do not add a direct call path that bypasses hooks, cancellation, or persistence.

The [subscription-provider contract](./subscription-providers.md) documents the bounded GitHub Copilot implementation: explicit standalone CLI and guarded Server device login, issuer-isolated encrypted refresh, account-gated A/C/R routing and lifetime-bound native Server composition. It is not an API-key factory registration. Settings has separate operation-owned EN/FR static-Web fixture journeys. Interactive CLI has explicit issuer login and retired runtime lifetimes; emitted and installed regular/fullscreen/print/JSON/RPC fixtures retain their distinct scopes. The separate ChatGPT/Codex integration now includes its own OAuth/PKCE, account catalogue, CX transport/private replay, scoped strict/grammar tools and explicit WebSocket continuation. Full owner/profile/account qualification is not implied.

Native reasoning, private replay, request budgets and model-owned image preparation have independent admission and accounting rules. Unknown-media/heuristic estimates are not billed usage. Actual Core defaults, tool/capability/context/media/continuation/response policies—not catalogue presence—define behavior; optional external raw-sampling/hosted/named-section APIs are not implicitly supported.

Regression fixtures normalize application-specific correlation IDs and reserved tool names to AiHarness. Their `fixtureNormalization` notes distinguish those projections from historical acquisition hashes. Client-identifying capture headers are not native request-body or account-acceptance evidence.

## Architecture

```text
Core ProviderFactory -> AiProvider -> built-in or extension provider
Core model metadata -> shared published capabilities, limits and prices
Server registry -> credentials/custom dialect -> Core provider instance
Server ModelCatalog -> Core published + discovered + custom model entries
CLI/Web runtime -> streamChat -> normalized response and usage
```

## Main Entry Points

| File | Responsibility |
|---|---|
| `packages/core/src/providers/index.ts` | `AiProvider`, factory, built-ins, `bedrockCredentialConfig`, bounded payloads/streams, OpenAI Responses SSE/WebSocket transport, discovery, retry and usage normalization |
| `packages/core/src/providers/{azure-config,azure-profiles}.ts` | Azure endpoint/environment/deployment composition and independent 45-profile policy; `AzureProvider`, `AzureResponsesProvider` and `AzureCompletionsProvider` live in `index.ts` |
| `packages/core/src/providers/anthropic-thinking.ts` | Shared native defaults and per-call numeric/adaptive request policy for the explicitly qualified published Anthropic profile |
| `packages/core/src/{index,providers/index,providers/anthropic-profiles,providers/strict-tool-schema}.ts` | Public-root scoped `AnthropicChatOptions`, direct-owner caller declarations/strict schema/native choice, and shared cloned-schema conversion with an optional Anthropic keyword callback; generic/automatic-host contracts stay unchanged |
| `packages/core/src/providers/provider-output-budget.ts` | Internal first-party output-policy registration and descriptor-only configured-model capture; no mandatory provider capability |
| `packages/core/src/agent/provider-request-{estimate,options,payload}.ts` | Bounded canonical request estimate, passive known option slots and owned post-hook/redactor payload copies |
| `packages/core/src/providers/thinking-budgets.ts` | Public readonly budget type, inert per-turn copies and conservative numeric-dialect bounds |
| `packages/core/src/providers/provider-endpoints.ts` | Strict based-path discovery endpoint normalization |
| `packages/core/src/providers/tool-arguments.ts` | Internal fixed-error final JSON decoding, shared by the text-argument dialects; no repair or raw-input fallback |
| `packages/core/src/providers/{completions-replay,token-plans}.ts` | Native Completions capture, structured history, plan-specific validation and foreign-ID correlation. Keep compatible and derived constructors outside private replay. |
| `packages/core/src/providers/responses-replay.ts` | Privately admitted completed-item capture, Azure encryption backfill and exact-owner ordered replay; independently bound whole-ID versus Zen split/hash mechanics grant no vendor authority or cryptographic validation |
| `packages/core/src/providers/provider-network.ts` | Shared HTTP proxy, request/idle/connect deadlines, bounded retry and cached WebSocket leases |
| `packages/core/src/providers/credentials.ts` | Process-local credentials, explicit OAuth refresh profiles, command/environment resolution and bounded recursive/streaming redaction |
| `packages/core/src/providers/kimi-coding-oauth.ts` | Frozen explicit HTTPS Kimi public-client configuration; no Core environment or label/token inference |
| `packages/cli/src/{cli/provider-auth-command,security/oauth-device}.ts` | Standalone device login, login-only issuer/storage-label separation and bounded complete Kimi responses |
| `packages/core/src/security/credential-store.ts` | Private atomic AES-256-GCM credential persistence and inter-process locking |
| `packages/core/src/providers/specialized-models.ts` | Typed virtual classification/native images, credential-private descriptors, availability, bounded hooks/requests/results and SDK cancellation |
| `packages/core/src/providers/native-classification.ts` | Direct native question/result types, owned bounded JSON and strict bool/choice/scalar answer validation; separate from finite guest distributions |
| `packages/core/src/providers/openai-decisions.ts` | Pinned classifier/base-tier prices, named Decisions wire questions/image input and strict array-envelope normalization; public adapter lives in `index.ts` |
| `packages/core/src/providers/index.ts` (`OpenRouterProvider`) | Explicit A/C/I/T composition from reviewed IDs and operation; one API-key/base, captured conversational provider/API attribution, no reserved factory |
| `packages/core/src/providers/openrouter-messages{,-metadata}.ts` | Explicit sixteen-profile native OpenRouter A endpoint/effort/cache/usage policy; public adapter and default-preserving Anthropic hooks live in `index.ts` |
| `packages/core/src/providers/openrouter-completions{,-metadata}.ts`, `openrouter-usage.ts` | Explicit native OpenRouter C profiles, nested effort/cache policy, conservative tier prices and API-specific C versus I cache interpretation; public adapter lives in `index.ts` |
| `packages/core/src/providers/openrouter-classifiers-metadata.ts` | Twenty-one reviewed System One classifier projections with declared versus effective image input and conservative zero-price handling; public adapter lives in `index.ts` |
| `packages/core/src/providers/openrouter-images{,-metadata}.ts` | Direct owned image request/result types, native ordered parts/data-URL outputs/cache accounting and 61 pinned metadata projections; public adapter lives in `index.ts` |
| `packages/core/src/providers/cerebras.ts`, `index.ts` | Explicit two-profile Cerebras C policy/metadata and SDK, with per-request native finish validation behind a default-preserving compatible-stream hook |
| `packages/core/src/providers/deepseek.ts`, `index.ts` | Explicit two-profile DeepSeek C policy/metadata and SDK: native thinking/reasoning replay, strict tools, physical prices and per-request finish validation; explicit Server/Settings custom composition reuses it,not automatic host/auth loading |
| `packages/core/src/providers/minimax.ts`, `index.ts` | Explicit three-profile global MiniMax/CN A constructors share pinned-identical native policies/immutable declarations but own distinct default endpoints;numeric thinking/guarded simple allocation (canonical qualification held)/cache/disjoint usage/M3 tiers/plain replay/terminal authority. No new dialect,factory,ambient credentials or Server/Settings composition |
| `packages/core/src/providers/huggingface.ts`, `index.ts` | Explicit78-profile supplied-token Hugging Face C SDK,owned effort/output/cache/disjoint-price policy and defensive metadata/windows/levels;empty per-turn overrides retain the configured physical fallback after the separate E71 capture correction;E70's failed boundary stays sealed,no ambient auth,factory,dialect or Server/Settings composition |
| `packages/core/src/providers/opencode.ts`, `index.ts` | Explicit supplied-key OpenCode Zen mixed SDK: 84 A/G/C/R chats, two native T classifiers, native Google REST SSE and physical policies/metadata/prices. Separate from Go; explicit custom registration, no ambient key or automatic factory selection |
| `packages/core/src/providers/fireworks.ts`, `index.ts` | Explicit22-profile supplied-key mixed Fireworks A/C SDK,physical API dispatch,adaptive/numeric/effort policy,short-only cache,API-owned affinity/accounting and defensive metadata/windows/levels;no ambient auth,factory,dialect or Server/Settings composition |
| `packages/core/src/providers/together.ts`, `index.ts` | Explicit17-profile supplied-key Together C SDK,owned enabled/combined/effort-only reasoning,omitted strict fields,exact caps/disjoint prices and actual-adapter metadata/windows/levels;no automatic affinity,ambient credentials,factory,dialect or Server/Settings composition |
| `packages/core/src/providers/baseten.ts`, `index.ts` | Explicit22-profile supplied-key Baseten C SDK,owned template/effort/session/non-strict-tool/output/disjoint-price policy and actual-adapter metadata/windows/levels;no ambient credentials,factory,dialect,Server/Settings or full-profile/account qualification |
| `packages/core/src/providers/meta.ts`, `index.ts` | Explicit six-profile Meta R SDK,SSE-only replies,native effort/output floor/cache/disjoint prices and actual-adapter metadata/windows/levels;zero-only Wonder pricing stays unknown; supplied-key layer has no ambient/native issuer resolution, Muse issuer is separately owned below |
| `packages/core/src/providers/ant-ling.ts`, `index.ts` | Explicit three-profile Ant Ling C SDK,system roles/nested Ring effort/non-strict tools/exact caps/disjoint physical prices and adapter-owned metadata/windows/levels;no new dialect,factory,ambient credentials or Server/Settings/account/full-profile qualification |
| `packages/core/src/providers/xai.ts`, `index.ts` | Explicit four-profile xAI R SDK,SSE plus bounded JSON reply envelopes,physical effort/output/cache/tier policy and adapter-owned metadata/windows/levels;the later [private subset](./xai.md#native-xai-private-continuation-subset) independently binds exact-owner capture/replay through both facades and synthetic JSON. Supplied-key layer remains separate from explicit Grok issuer/live SDK below; no full-profile/account certificate |
| `packages/core/src/providers/nvidia.ts`, `index.ts` | Explicit 21-profile NVIDIA C SDK,actual-adapter poll-header default/configured override priority,DeepSeek-only thinking/mandatory replay,non-strict tools, two known price tables/nineteen unpriced tables and adapter-owned metadata; explicit Server/Settings reuses the SDK,not automatic host/auth loading |
| `packages/core/src/providers/moonshot.ts`, `index.ts` | Explicit global/CN Moonshot C constructors share four pinned-identical policies/readonly declarations and own distinct defaults;native JSON/SSE public model captures the requested physical ID before await. Global Server/Settings composition reuses the SDK,not automatic CN host/auth loading |
| `packages/core/src/providers/zai.ts`, `index.ts` | Explicit seven-profile Z.ai C SDK, selective native thinking/clear-thinking/tool-stream policy, unknown zero-only highspeed prices and adapter-owned metadata; explicit Server/Settings composition reuses it,not automatic host/auth loading |
| `packages/core/src/providers/groq.ts`, `index.ts` | Explicit seven-profile Groq C policy/metadata and SDK: physical developer roles, completion limits/effort/strict tools/cache prices and per-request finish; explicit Server/Settings reuse,not automatic host/auth loading |
| `packages/core/src/providers/model-metadata.ts` | Versioned shared published capabilities, context/output limits, prices and conservative inference |
| `packages/core/src/config/agent-settings.ts` | Agent startup model/scope/thinking and compaction/retry setting resolution |
| `packages/core/src/types/index.ts` | `ProviderConfig`, shared model/custom-provider contracts and capabilities |
| `packages/server/src/api/proxy.ts` | Built-in configuration, legacy chat paths, usage/cost persistence |
| `packages/server/src/runtime/model-catalog.ts` | Merge of Core published metadata, discovery and custom model definitions |
| `packages/server/src/runtime/provider-registry.ts` | Custom provider/model state and secret separation |
| `packages/server/src/runtime/provider-administration.ts`, `packages/server/src/config/config-store.ts` | Awaited host leases, unsupported reference guards, bounded optimistic rebind and private offline-recovery intent |
| `packages/web/src/services/provider-lifecycle.ts`, `packages/web/src/components/{ProviderRenamePanel,OAuthPastePanel}.tsx` | Identity-only submission, canonical outcome reconciliation and passive inline controls |
| `packages/server/src/runtime/provider-oauth.ts` | OAuth Device Flow lifecycle |
| `packages/server/src/api/{model,provider-registry}-routes.ts` | Catalogue, activation, OAuth and custom resource HTTP routes |

## Public Contracts

- `AiProvider.chat()` returns one normalized `ChatResponse`.
- `AiProvider.streamChat()` emits incremental text/reasoning/tool events, awaits each `StreamChunkCallback`, and completes once. Built-ins provide producer backpressure; the shared turn rejects extension providers that overrun its bounded pending-event/byte queue instead of awaiting callbacks.
- `AiProvider.getAvailableModels()` returns bounded discovered identifiers when supported.
- `AiProvider.canDiscoverModels()` reports discovery eligibility, including explicit keyless HTTP(S) bases; it is not a connection/authentication probe.
- `AiProvider.getSpecializedModels()`, `classify()`, `classifyQuestions()` and `generateImages()` supply virtual/native capabilities through the bounded `SpecializedModels` SDK. Current-provider-only guest integration, supported native image models and exact ceilings are documented in [Code mode](../extensions/codemode.md). `before:model` (not conversational `before:provider`) gates hosted calls; the outer tool owns persistence/accounting. Remote image URLs are not fetched and provider credentials never enter guest descriptors/options.
- RPC now loads explicitly requested/trust-eligible extension generations before resolving custom provider/model selection, matching print/JSON. Even invalid custom selection may initialize those extensions; their stdout is still diverted to stderr, and no prompt is executed.
- `ChatOptions.signal` carries cancellation; `sessionId` supplies a bounded transport-continuation identity without becoming a credential; tools, thinking, model and retry options remain optional.
- `ProviderFactory` creates OpenAI/Azure, Anthropic, Gemini/Vertex, Bedrock, local OpenAI-compatible, mock, and registered extension providers.
- `ModelCatalogEntry` distinguishes `published`, `discovered`, `configured`, `custom`, and `virtual` sources with availability, capabilities, compatibility, context/output limits, and optional cache-aware pricing.

Published non-secret metadata lives in Core so CLI and Web use the same descriptors. Explicit thinking maps define supported levels (`null` means unsupported), while unknown models use conservative capabilities and remain unpriced. RPC caches and deduplicates live model discovery briefly, and can resolve CLI model-scope globs for cycling. Server alone merges live/custom catalogue state, but both composition roots use `ProviderCredentialService`. Raw keys/tokens stay in process memory or `EncryptedCredentialStore`; custom API keys use `provider:<private identity>` and headers use `provider-headers:<private identity>`. First-use identities retain the existing ID namespace; rename preserves that private identity, and old-ID reuse receives a fresh identity when it is reserved by a renamed record. Descriptors omit it. Catalogue, descriptor, RPC and HTTP objects are non-secret.

CLI and RPC layer explicit flags over agent settings `defaultProvider`, `defaultModel`, `enabledModels`, `defaultThinkingLevel`, and exact `modelThinkingLevels["provider/model"]`. A saved default inside the enabled scope is preferred; scope suffixes and explicit flags remain stronger, and the final level is capability-clamped. Agent-level retry settings configure shared turn retries. Core applies `transport`, `httpProxy`, `httpIdleTimeoutMs`, `websocketConnectTimeoutMs`, and bounded `retry.provider` timeouts/retries to built-in and extension/custom provider adapters. Network errors are stable and never include the request URL, remote body/headers, or proxy credentials.

Credential resolution order is environment, trusted `providerApiKeyCommands`, process memory, then encrypted storage. Command output is bounded, cached only in the process, and immediately registered with the shared redactor. OAuth endpoints and responses are bounded and HTTPS-only; refreshed access/refresh tokens replace the encrypted record without crossing descriptor boundaries. For admitted registrations, the redactor covers raw, URI, base64/base64url, hex and JSON-escaped variants, recursively bounds JSON traversal, and supplies independent stateful streams for chunked channels. Registration itself is bounded; see [credential publication and redaction](../security/native-security-contract.md#credential-lifecycle-and-export-scope).

The 05b source/host review binds current offline startup/reload/selection/failure contracts without a universal network ban. Server cold admission now releases a failed promise for a later authorized request and passes the host lifetime to generic built-in credential resolution; first failure stays visible, store stays unchanged and shutdown refuses late refresh publication. A later request may re-run existing trusted bootstrap, including configured commands; no internal/background retry or global Server offline switch. `packages/server/src/api/provider-credential-recovery-http.test.ts` adds two real HTTP cases;44 Docker cases/two plain-Node emitted probes/one strict root PASS with existing CLI29/Core6/current-source/Settings receipts reused.05b delivered; future cloud sources retain their source-specific gate obligations, not a model-host campaign or MOD-03 redelivery.

The native Anthropic fallback review is explicitly corrected: its all17-zero nomination conclusion was erroneous (the unchanged local diagnostic already listed Fable5). Only `claude-fable-5` nominates ordered `claude-opus-4-8`, then `claude-opus-5`, each with published costs. Do not infer other targets/beta/alias pricing from an optional codec. `anthropic-fallback.test.ts` adds one compiled public-Core negative case/four JSON-SSE requests on Haiku5.5/Sonnet4.6; five existing accounting/catalogue controls reused. A speculative fallback patch was rejected and removed despite four synthetic green cases; it is not delivered policy or an accepted gap. That historical negative proof made no product/default/replay change;01b/04a remain PARTIAL.

The separate native Fable5 delivery, baseline `27aa57d`, implements that one nominated default for original constructors: ordered `fallbacks` plus `server-side-fallback-2026-07-01`. Declared forward prefix markers are omitted from model context; undeclared/reversed/mid-output/incomplete transitions fail before pending tools/completion. Requested logical model/API/replay identity stays Fable; exact target headers or reconciled per-model `usage.iterations` determine price only. Unknown/inconsistent attribution keeps physical counters but no invented cost; an internal refusal marker stops explicit `CacheWarmer` tariff fallback, without enabling any automatic warming. Derived/mutable metadata, forged `ownsNativeProfiles`/`ownsReplay` fields and arbitrary aliases confer no native policy; this owner's construction intent is now an ECMAScript-private captured flag, not a writable TS-private property. Six new compiled-public-Core cases plus45 reused accounting/cache/live-OAuth/native-HTTP controls:51 Docker runtime/one strict root/four equal product witnesses. No new host field, issuer authority, dependency, session format, complete beta lifecycle or account/service certificate;01b/04a still PARTIAL.

### Defaults after catalogue withdrawals

For [Baseten, Hugging Face and Z.ai Coding CN](../../../audit/pi-functional-differences/evidence/2026-12-16-new10-inventory/README.md#approved-replacements-for-withdrawn-native-defaults), use `zai-org/GLM-5.3`, `moonshotai/Kimi-K2.7-Code` and `glm-5.3` respectively when the model is omitted. Do not select the first catalogue row or overwrite explicitly configured deployments. Baseten and Hugging Face now default to image-capable profiles; Z.ai Coding CN defaults to text only. Keep the three owners' rates separate, including Hugging Face Kimi's 0.60/3.00/0.12 USD per million input/output/cache-read tokens. Never recalculate stored costs. Verify `tests/fixtures/pi-default-model-delta.ts` through `model-defaults-process.test.ts` and `model-defaults-http.test.ts`.

### Qwen plan limits

On the [three native Qwen plans](../../../audit/pi-functional-differences/evidence/2026-12-16-new10-inventory/README.md#qwen-plan-effort-and-kimi-output-limit), `deepseek-v4-flash-0731` and `deepseek-v4-pro-0813` support low/high/max. Do not copy their low effort to undated IDs. Global and CN `kimi-k2.7-code` retain a 262,144-token context but send a default and maximum `max_completion_tokens` of 16,384. Preserve smaller explicit limits. Individual does not admit this Kimi model. No new credential alias, region or provider route.

### Indexed Completions replay

[WARNING] On the [17 approved API-key adapters and seven regional plans](../../../audit/pi-functional-differences/evidence/2026-12-16-new10-inventory/README.md#approved-api-key-indexed-replay), changing the key or proxy under the same logical provider/API/model can send **both** old reasoning signatures to the new recipient. Only replay surviving successful assistant history. Keep signature-only `reasoning.text` as empty text, separate distinct indexes and encrypted entries, and merge adjacent text or summary fragments only when indexes agree or one is absent. Never reconstruct old merged entries. Ordinary exports omit these signatures.

Validate native plan streams and history separately from JSON replies. Keep malformed plan details and unrelated opaque signatures out of replay. Keep Copilot opaque capsules and subscription tool history grant-bound. Cloudflare AI Gateway has a separate exception below. Check `token-plans.test.ts`, `token-plan-process.test.ts`, `native-dialects-http.test.ts` and `tests/fixtures/indexed-completion-capture.mjs` without rewriting archived fixtures.

[WARNING] On [native Cloudflare AI Gateway Completions](../../../audit/pi-functional-differences/evidence/2026-12-16-new10-inventory/README.md#approved-cloudflare-ai-gateway-indexed-replay), **even a tenant-header-only change** can send prior structured details to another client. `gateway-replay.ts` accepts only validated details from bounded native reasoning envelopes on surviving rows with the same logical provider/API/model. Do not treat this as ownership of the message, tool IDs or other private fields. Preserve the full endpoint/key/header checks for everything else, including Messages, Responses and OAuth. See `ai-gateways.test.ts`, `ai-gateways-process.test.ts` and `e2e/native-dialects-live.spec.ts`.

### llama.cpp inference catalogue

An explicit `LLAMA_BASE_URL` on `127.0.0.1` or `::1` at the root or `/v1` opts the native `local` adapter into bounded router discovery when `LOCAL_BASE_URL` does not override it and no provider proxy is active. The Core SDK can explicitly set `llamaCppRouter: true` on `LocalProvider`. The adapter uses only its existing inference key on the same origin; the [independent administration API](../server/workspace-and-transport.md#llamacpp-router-management) keeps its own operator capability and credential.

Read `/models` and, only for eligible unloaded chat candidates, `/props`. Loaded and sleeping chat models are selectable without an autoload flag. An unloaded model is selectable only when the router expressly reports `models_autoload: true` and the model has not failed. Do not list loading/downloading or decision-only models as chat. A missing router route (404/405) or a valid status-less single-model catalogue keeps ordinary `/v1/models` discovery. An invalid or refused router catalogue is not reinterpreted as a successful router listing. Discovery never sends load, unload, download or inference requests, and does not follow redirects.

Use a positive safe runtime `n_ctx`, a valid `--ctx-size`/`-c`/`-ctx` argument, the last window known to this adapter, then trained `n_ctx_train` or `context_length`, then 128,000. Only those scalar limits and projected capability flags reach metadata; raw arguments, paths and credentials do not. This context drives configured Core/CLI compaction and the shared catalogue, not a higher request byte allowance. Snapshots are process-local. Offline CLI/SDK initialization does not refresh them, and explicit local turns remain allowed. No per-model template query, native Decisions transport or router model-cache import is added by this policy.

## Common Changes

### Change model metadata

Update the owning adapter's reviewed profile/declaration or the legacy `packages/core/src/providers/model-metadata.ts` table as appropriate. Keep `provider-model-metadata.ts` admission/copy rules shared; verify offline assembly, Server runtime/import/operator overrides, CLI RPC descriptors, activation, capability filtering, prices, API serialization and actual Settings selectors.

### Change streaming

Update the Core provider and shared tool loop expectations. Preserve incremental chunks, one final assembly, AbortSignal propagation, reasoning/tool events, and no double completion. Await every chunk callback; consumer delivery errors are terminal and must not be retried, while a non-cooperative extension producer must fail through the bounded queue guard.

### Change provider administration

Update registry/service/routes, `packages/web/src/services/api.ts`, Settings UI, security capability tests, and secret-redaction coverage together.

## Related Domains

- [`model-dispatch-policies.md`](./model-dispatch-policies.md) — selectable virtual routing, physical provenance, billable cache-warming policy/accounting and historical notice presentation
- [`provider-matrix.md`](./provider-matrix.md) — all 42 pinned factory identities, API/auth gaps, distinct installed-data provenance and native settings map
- [`editor-schemas.md`](../cli/editor-schemas.md) — existing native model-registration metadata editor data, never private credentials or a CLI models.json loader
- [`sessions.md`](../sessions/sessions.md) — message persistence and usage round trips
- [`extensions.md`](../extensions/extensions.md) — provider registration and `before:provider`
- [`server-api.md`](../server/server-api.md) — model and registry routes
- [`security.md`](../security/security.md) — credentials and non-secret diagnostics
