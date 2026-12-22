# Configuration and Hosts

> **Navigation:** Read [project-map.md](../../project-map.md) first, then the [provider-matrix overview](./provider-matrix.md) for shared entry points and contracts.

## Overview

Owns native configuration translation and trusted numeric-reasoning host composition. The provider matrix retains the provider/API/authentication inventory. Historical evidence does not replace current-checkout validation.

## Native versus foreign configuration

| Intent | Configuration shape | Native contract |
|---|---|---|
| Default model | Agent model settings and provider-qualified references | Trusted `defaultProvider`/`defaultModel`; explicit CLI/environment precedence; Server scoped `provider`/`model` |
| Ordered model cycling | Model selectors/scopes | Native `enabledModels`, full-ID-first resolution, ambiguity refusal and first-position thinking pins; no implicit foreign aliases |
| Provider endpoints/models | `models.json` provider/API/model definitions | No CLI `models.json` loader. Server explicit custom provider/model CRUD; Core/CLI trusted `registerProvider` |
| Dialect | Per-provider/per-model upstream API IDs | Native custom `openai-completions`, `openai-responses`, `anthropic`, `google`, `mistral-conversations`, native C (including `cerebras` / `nvidia`) and explicit mixed `openrouter` / `cloudflare-workers-ai`; upstream provider IDs are not automatic dialect aliases |
| Credentials | Upstream auth storage, env names and OAuth drivers | Native environment → trusted command → process memory → encrypted store; never import foreign token files |
| Model limits/pricing | Upstream generated/cache/model definitions | Native published/configured/discovered/custom metadata; bounded adapter-owned mixed OpenAI R/OpenRouter A-C/Cloudflare C, Cerebras, DeepSeek, Groq,Z.ai,Moonshot/CN,NVIDIA,Baseten,Together,Fireworks,Hugging Face,Xiaomi,Kimi Coding,OpenCode Go,OpenCode Zen,MiniMax/CN,xAI,Meta,Ant Ling and Mistral declarations, operator-preserving host-supported import, separate classifier/image projections/Decisions tiers; unknown remains unknown, no automatic catalogue copy |
| Reasoning | Model-specific effort/numeric controls | Actual declaring adapter's sanitized map/capabilities for host/physical level clamping; undeclared legacy fallback and explicit virtual priority. Separate four-field `thinkingBudgets` remain dialect-owned |
| Transport | API-specific SSE/WebSocket behavior | Native network policy and Responses transport; generic C does not grant R/CX/issuer semantics |
| Offline/freshness | Published/cached upstream catalogues | CLI passive offline startup; ordinary Server five-minute memory discovery cache. Account-authoritative Copilot rechecks local credentials/catalogue per query and fails closed on discovery failure; exchange refreshes the remote account catalogue. No durable general offline catalogue added |
| Prompt-cache policy and transcript notices | `cacheWarming` (scheduler), `notices` (independent CLI and Web settings), legacy `showCacheMissNotices` | Native bounded scheduler and passive history notices. See [dispatch policies](./model-dispatch-policies.md) for visibility, migration, eligible physical profiles and billable replay limits. |

The original Google/Vertex [tool-declaration subset](./google-vertex.md#native-googlevertex-tool-declarations) separately binds105 actual pinned SDK requests for35 models, including70 non-strict tool vectors, to owning JSON/SSE and210 installed public calls. Only direct owners/exact effective IDs change fields; derived/unknown paths remain legacy. The first unnormalized preparation transmitted no tools and is uncredited. The later [Core/CLI/Server API-key increment](./vertex-authentication.md#vertex-cloud-api-key-transport) now qualifies explicit key transport separately from old supplied Bearer, but not ADC interoperability, and raw declaration serialization is not strict sampling/tool-choice or complete-profile qualification. Source-bound failed gates remain in MOD-01.01b.

A later test-only [generation/Bearer increment](./google-vertex.md#googlevertex-generation-and-supplied-bearer-construction) binds315 actual SDK generation requests and13 owned SDK external-account exchanges to210 simple projections and13 independent Core regional supplied-Bearer requests. The public consumer executes643 calls. Two Gemini2.5Pro override1/Core-minimum128 differences remain explicit; raw omission, simple defaults, context feasibility, SDK ADC and Core opaque Bearer are not interchangeable contracts. Earlier failed preparations and source-bound failed gates remain retained.

The later [constrained-tools/choice subset](./google-vertex.md#googlevertex-constrained-tools-and-choice) adds only scoped `GoogleChatOptions`, not generic or automatic host-tool controls. Separate420 activation/choice and136 runtime-schema probes bind448 SDK requests/108 pretransport refusals:22 strict-capable scope/model projections, preference fallback, required-policy refusal, explicit choice precedence and unchanged caller schemas. The packed consumer executes1,539 requests/216 refusals, including the earlier643 controls. Grammar, tool execution/authorization and schema/service/ANY acceptance are not qualified; failed gates and other original-family gaps remain explicit.

A subsequent [unsigned tool-result subset](./google-vertex.md#googlevertex-unsigned-tool-results) binds280 text response-to-replay projections from separate same-identity210-case/420-request and cross-provenance140-case/280-request SDK captures. Native response IDs, output/error shapes, adjacent grouping and target-specific ID preservation/normalization/correlation remain privately admitted to35 exact models; derived/unknown paths stay legacy. That text-only lot's installed consumer executes2,659 requests/216 retained refusals. Seventy captured image cases are unbound by that fixture; their later one-image consumption is separate above; explicit Core history metadata is not automatic logical-alias host provenance, and missing runtime identity is not typed SDK support. Missing/duplicate IDs, orphans, opaque signatures, full lifecycle/media/profile/host/account/service qualification and numeric decisions remain open.

## Withdrawn chat models

`packages/core/src/providers/chat-withdrawals.ts` filters known withdrawals by the native adapter, not its operator-supplied label. Passive lists and static imports omit those entries. Full declarations remain available for exact selection, costing and replay. A configured model or registered deployment can still appear in its own right; a live account list still governs account availability. Static import does not delete models saved earlier.

CLI `--models` and saved `enabledModels` wildcards resolve against the current catalogue without rewriting settings. A different first match can change the price or remove image support. Pin the exact provider/model to avoid an automatic change. An exact pattern does not add a withdrawn row to other patterns; an empty scope does not authorize an unscoped fallback. Classifiers and image generators have separate catalogues.

## Reasoning host composition

`StartAgentRunRequest.thinkingBudgets` is an optional trusted embedding input. Core copies the inert map before admission awaits; each provider turn receives its own hook copy. The numeric wire/clamp/output-reserve rules remain in [providers](./request-admission.md#numeric-reasoning-budgets), not in a second host implementation.

Server `ScopedConfigurationValues.thinkingBudgets` accepts the same four safe nonnegative integer fields. Configuration mutations retain administrator capability checks. Global/project/session precedence replaces the **whole** map; `{}` suppresses lower/file overrides and uses provider defaults. Scoped `null` removes that key and restores inheritance. With no winning scoped map, detached HTTP runs use the already trusted agent/project `settings.json` map. A run's JSON body cannot override this policy. File settings keep their existing per-field global/project merge and trust gates.

Settings → Provider and model defaults exposes the JSON map for global/project save, inherited readback and source provenance. Invalid JSON stays local; server schema validation remains authoritative. Empty text sends the existing nullable reset. EN/FR help distinguishes numeric clamps, effort-only ignoring, whole-map precedence and `{}` versus inheritance. Displayed values/provenance describe scoped configuration only, not the trusted-file fallback resolved later at run admission; this is not a complete effective-run preview. CLI/RPC startup/reload semantics are unchanged. Child-agent inheritance and legacy proxy-chat composition are not added by this detached-run path.

## Entry points and evidence

| File | Responsibility |
|---|---|
| `packages/core/src/{providers/thinking-budgets,agent/runtime,agent/provider-turn}.ts` | Shared validation, copied startup input, fresh per-turn options |
| `packages/server/src/{config/config-store,api/agent-routes}.ts` | Scoped validation, trusted-file fallback, no prompt-body authority |
| `packages/web/src/components/EcosystemSettings.tsx`, `reasoning-settings-messages.ts` | Scoped Settings UI and feature-local EN/FR help |

Use Core `providers/thinking-budgets.test.ts` and `agent/runtime.test.ts`, Server `config/config-store.test.ts` and `api/configuration-defaults.test.ts`, CLI `cli/thinking-budgets-process.test.ts` and `e2e/reasoning-budgets-live.spec.ts`. The browser scenario uses actual emitted Web/API/Core/native Anthropic code against a disposable loopback service; it is not live vendor evidence.

## Common Changes

- To add a provider/issuer, implement its Core adapter and credentials plus CLI/Server registration and Web configuration paths named in [providers](./provider-lifecycle.md#add-a-provider). Qualify each missing API/issuer separately, then update this inventory.
- To change numeric host policy, edit Core `providers/thinking-budgets.ts`, Server `config/config-store.ts`/`api/agent-routes.ts` and Web `EcosystemSettings.tsx`; rerun the named Core, HTTP, CLI and real-browser controls separately.

Preserve explicit account consent, native encrypted storage/redaction, cancellation, real per-model budgets and source freshness. Do not close MOD-01/02 from this inventory, MOD-03 from one numeric host path, MOD-04 from specialized-model `virtual` descriptors, or MOD-05 from parsed settings. Selectable physical routing and economic/time-bounded cache warming are implemented separately; their remaining host/profile/qualification gaps stay explicit in the dispatch policy contract. Economics are not a global monetary cap.

## Related domains

- [Subscription providers](./subscription-providers.md) — Copilot issuer isolation, native A/C/R and Server/Settings composition, plus remaining interactive CLI/installed/account/Codex boundaries.
- [Providers](./providers.md) — executable dialect/network/auth contracts and owning tests.
- [Security](../security/security.md) — credential and administrator boundaries.
- [Sessions](../sessions/sessions.md) — native journal/accounting and branch ownership.

## Associated Tests

Use the test paths named in the sections above and the [shared evidence inventory](#entry-points-and-evidence). Historical counts do not replace running the relevant current tests.
