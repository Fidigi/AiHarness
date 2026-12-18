# Subscription Providers

> **Navigation:** See [`project-map.md`](../../project-map.md) for ownership and Docker validation.

## Focused Reading

Load only the subtopic relevant to the change; the original sections are preserved in these files.

| Topic | Scope |
|---|---|
| [Copilot CLI](./copilot-cli.md) | Owns Copilot CLI login, runtime lifetime, request budgets and private continuation |
| [Copilot Server](./copilot-server.md) | Owns Copilot HTTP and Settings lifetimes, account publication, cancellation and private browser continuation |
| [Codex SDK](./codex-sdk.md) | Owns Codex OAuth, dedicated CX transport, private continuation, caller tools and opt-in WebSocket behavior, independently of host enrollment |
| [Codex CLI](./codex-cli.md) | Owns Codex CLI enrollment and emitted/installed lifecycle evidence |
| [Codex Server](./codex-server.md) | Owns Codex Server/Settings enrollment, catalogue publication, inference-body retirement and browser continuation |

## Overview

GitHub Copilot has a bounded native subscription implementation, distinct from API-key OpenAI, Anthropic and Google. It does **not** certify the complete subscription-provider scope. ChatGPT/Codex now has an independent Core device-OAuth/account/refresh foundation, plus a dedicated CX SSE adapter, account catalogue and a bounded private continuation subset. Explicit CLI and guarded Server/Settings device login/canonical-label composition now have separate bounded host increments; real-account and complete profile/lifecycle acceptance remain open. A Copilot model whose name contains `codex` does not implement ChatGPT authentication. The user explicitly authorized starting Codex while Copilot real-account/global qualification remains open; this does not waive either provider's remaining requirements.

[IMPORTANT] Server OAuth now has a native Copilot device-login path as well as existing-credential composition. Web Settings has separate emitted-Server/static-Web EN/FR fixture journeys; interactive CLI now has a separate explicit issuer path and bounded terminal fixtures; full profile/account acceptance remains incomplete. Do not infer live account acceptance from service/HTTP/browser fixtures.

**2026-11-17, architecture COMP-02:** legacy `/api/chat*` and inbound chat WebSocket endpoints are retired. Historical legacy-route receipts below describe their frozen sources, not current availability. Current owning Copilot/Codex HTTP fixtures use detached runs; after acknowledgement a completed-request abort does not cancel inference, while explicit run Stop still retires held refresh/catalogue/body work and preserves committed credentials. The explicit outbound Codex provider-WebSocket control remains separate from the removed inbound transport. See [the architecture remediation journal](../../../audit/architecture/AUDIT-1.md); this fixture migration changes no provider/account permission or full-profile qualification.

## Automated Test Policy

The user owns real-account verification manually, outside the automated suite. Copilot/Codex tests must use synthetic accounts/credentials, disposable stores and mocked or verified loopback transports. Do not add a real-account opt-in flag, accept user tokens/personal credential stores in fixtures, or provide a switch that bypasses simulated account flows to contact live subscription services. This also applies to separately qualified installed/production probes. Subscription browser files named `*-live.spec.ts` exercise a real **local Server/browser**, not real vendor accounts.

The reviewed account fixtures already use disposable values and simulated vendor responses; no real-account test mode was found or added. Normal product CLI/Settings login remains available for the user's manual checks. Manual results remain unverified until the user reports them; they are not counted as automated passes and do not require an assistant-operated real-account campaign.

## Main Entry Points

| File | Responsibility |
|---|---|
| `packages/core/src/providers/openai-codex.ts`, `providers/index.ts` | Twelve immutable CX declarations (ten released and two historical), account-listed discovery and explicit subscription SSE facade/delegate |
| `packages/core/src/providers/openai-codex-oauth.ts` | Frozen ChatGPT public client, JSON device authorization, one-shot completion, account claim extraction and account-bound refresh; not a transport |
| `packages/core/src/providers/github-copilot-oauth.ts` | Explicit public-client configuration, durable GitHub grant exchange, restricted inference endpoint and account catalogue |
| `packages/core/src/providers/github-copilot.ts` | Immutable 44-model chat and two classifier declarations, account intersection, A/C/R headers and request lowering |
| `packages/core/src/providers/index.ts` | Public `GitHubCopilotProvider`, private protocol delegates and exact native-replay admission |
| `packages/core/src/providers/copilot-opaque-replay.ts` | Journal-only Completions capsules and same-grant, same-route dispatch admission |
| `packages/core/src/providers/credentials.ts` | Explicit subscription selector, issuer-bound refresh, one-shot OAuth publication and redaction |
| `packages/core/src/security/credential-store.ts` | Encrypted persistence, document revision and atomic compare-and-set |
| `packages/core/src/providers/model-catalog.ts` | Account-authoritative availability without published/custom fallback grants |
| `packages/cli/src/cli/provider-auth-command.ts`, `packages/cli/src/commands/handler.ts`, `packages/cli/src/security/{oauth-device,codex-login}.ts` | Explicit standalone/interactive issuer login, guarded publication and abortable device transport |
| `packages/cli/src/providers/{provider-runtime,configured-providers}.ts` | Native canonical-label composition with a fresh credential resolver |
| `packages/server/src/runtime/{github-copilot,openai-codex,provider-oauth}.ts`, `packages/server/src/api/{provider-registry-routes,proxy}.ts` | Explicit native device login, guarded publication, lifetime-bound credential composition, legacy streaming and detached agent access |
| `packages/server/src/runtime/model-catalog.ts` | Revalidated local account availability; failed discovery cannot retain an old grant |

## Public Contracts and Invariants

- Construct `GitHubCopilotProvider(config, credentialSource)` with a pinned model and asynchronous credential source. The adapter fixes owner `github-copilot`; API-key/base-URL configuration is not subscription authority. There is no API-key `ProviderFactory` registration.
- `ProviderOAuthCredential.subscription.provider` records the issuer separately from its storage label. For Copilot, only `resolve(..., { subscriptionProvider: 'github-copilot' })` obtains it; Codex uses its separate `openai-codex` selector. Generic consumers cannot flatten it into an ordinary API key; subscription consumers cannot resolve environment, command, API-key or generic OAuth records.
- `refreshToken` stores the durable GitHub grant. Refresh repeats Copilot exchange and catalogue retrieval, not a generic `refresh_token` POST. The inference token and expiry are distinct from the grant and model catalogue.
- Token-selected endpoints are restricted to Individual, Business and Enterprise Copilot tiers. An enterprise domain is explicit operator input, never authority inferred from token text.
- Discovery does not enable model policies. No implicit policy POST, subscription purchase or interactive login is allowed.
- `GITHUB_COPILOT_MODELS` contains 11 Messages, ten Chat Completions and 23 Responses models. Immutable declarations and image limits do not establish entitlement, image preparation or complete output/context allocation. Raw API list prices are not exposed as subscription billing metadata.
- `isModelDiscoveryAuthoritative()` requires discovered account IDs for availability, including custom/configured entries. Default discovery retries are zero for these adapters. Ordinary providers retain their existing cache/retry behavior.
- Nine released and admitted Copilot Responses models support [native session tool transitions](../../../audit/pi-functional-differences/evidence/2026-12-16-new10-inventory/README.md#copilot-responses-owned-session-tool-transitions): GPT-5.6 Luna/Sol, GPT-6 Astra/Luna/Sol, GPT-6.1 Sol/Terra, and GPT-6.2 Astra/Sol. Only a matching local OAuth grant and surviving owned session history permit replaying a withdrawn schema. Current authorization still controls tool execution. There is no new account model grant or change to Copilot Messages, Completions, Decisions, or direct SDK calls without a host-owned native session.
- GPT-6 Astra/Luna/Sol, GPT-6.1 Sol/Terra, and GPT-6.2 Astra/Sol on the native Responses facade send [managed effort controls](../../../audit/pi-functional-differences/evidence/2026-12-16-new10-inventory/README.md#managed-copilot-responses-effort) with a fixed `medium` baseline. Omitted or off thinking sends no controls. The journal keeps the effective sent level separately from the session preference; budget its replay without breaking tool/result order. [Terra 6.1 and Astra/Sol 6.2](../../../audit/pi-functional-differences/evidence/2026-12-16-new10-inventory/README.md#copilot-gpt-61-terra-and-gpt-62-profiles) require an explicit account listing, with native Responses bounds of 1,050,000 context and 128,000 output tokens.
- GPT-5.3 Codex, MAI-Code-1.1-Flash, MAI Code 2 and MAI Code 2 Flash keep [late plain system messages](../../../audit/pi-functional-differences/evidence/2026-12-16-new10-inventory/README.md#copilot-responses-plain-system-chronology) as in-place developer items, skipping empty system text. MAI Code 2 and MAI Code 2 Flash require their own account listing and do not inherit GPT-6 tool transitions or managed effort.
- Gemini 4 Argon/Carbon/Hydrogen/Neon are [account-gated Completions profiles](../../../audit/pi-functional-differences/evidence/2026-12-16-new10-inventory/README.md#copilot-completions-gemini-catalogue-and-effort). They and Gemini 3.8 Flash and Kimi K3 send native `reasoning_effort` for a selected positive level. Raw omission/off does not send an unsupported disabling value; Kimi K3 retains the existing native 131,072-token output cap.
- Native Copilot Completions preserves a provider-reported [reasoning-token subset](../../../audit/pi-functional-differences/evidence/2026-12-16-new10-inventory/README.md#copilot-completions-reasoning-token-accounting) within the observed output count. The per-message journal/API field is `reasoningTokens`; CLI JSON/RPC calls it `reasoning`. Missing or malformed counters are omitted; do not add the subset again to output, total or cost.
- Exact native Copilot Completions agent turns can [replay opaque reasoning](../../../audit/pi-functional-differences/evidence/2026-12-16-new10-inventory/README.md#copilot-opaque-reasoning-ownership-decision) beside visible reasoning, including arrivals without reasoning text. Keep the latest value (at most 64 KiB); existing `reasoning_details` wins. Encrypt the capsule with a key derived from the exact local grant and session, authenticating the assistant row and inference route. Only unchanged, surviving active-ancestry messages and the actual admitted Bearer can use it. It can survive same-route refresh/restart, but not a new local login, changed tier, copy or import. No read API, export (even complete JSON), provider hook, direct call, subclass or other protocol receives the capsule. Replay has a 1 MiB aggregate ceiling inside existing request limits and is included in the applicable context budget.
- Each inference turn resolves current local credentials and revalidates model/expiry/tier. The account catalogue is fetched during exchange/refresh, not remotely refetched for every prompt. External native-store withdrawal is observed; instant remote entitlement revocation is not promised.
- OAuth records account-confirmed `decisions` IDs separately, even when they are not picker-enabled. Disabled rows and explicit `tool_calls: false` are excluded; only the two pinned classifier IDs can dispatch. Legacy credentials without the field do not grant classifier access until normal refresh or explicit sign-in. Classifier IDs are not chat selections or a new connection type.
- The selected Copilot facade exposes specialist descriptors after authenticated chat discovery or a turn. Native `models.classifyQuestions` gives finite typed probabilities; `models.classify` retains the simple label contract. Microsoft-Decision-1 is text-only (`/v1/systemone`, 32,768 context); GPT-6 Luna Decisions accepts bounded inline images (`/v1/decisions`, 872,000 context). Account-selected hosts and pinned editor headers apply without custom header, endpoint or API-key fallback. Classifier dispatch revalidates the selected subscription and performs no redirects or automatic retries. No cross-provider auxiliary grant, generated session identity, or provider response ID is exposed.
- Classifier usage splits cache reads/writes out of gross input. Luna's higher estimate starts strictly above 272,000 gross input tokens. Observed usage can survive malformed answers without publishing those answers; estimates are not subscription billing.

## Associated Tests and Evidence

- `packages/core/src/providers/openai-codex-replay.test.ts`, `tests/fixtures/codex-continuation-reference.json`, `tests/fixtures/codex-replay-probe.mjs`: independently captured private CX input arrays, exact native admission, durable/export/context guards and distinct emitted/installed public-Core consumption.
- `packages/core/src/providers/github-copilot-oauth.test.ts`: bounded exchange, endpoint authority, cancellation and no policy mutation.
- `packages/core/src/providers/credential-lifecycle.test.ts`, `packages/core/src/security/credential-store.test.ts`: issuer isolation, refresh/logout/replacement and initial-publication concurrency.
- `packages/core/src/providers/github-copilot.test.ts`: immutable declarations, headers, route admission and metadata.
- `packages/core/src/providers/github-copilot-transport.test.ts`: 420 basic complete-body comparisons, continuation projections, terminal/callback/privacy and private-admission controls; classifier-only account filtering, typed answers, cache-aware estimates, no retry and held-response retirement.
- `packages/cli/src/cli/copilot-interactive-process.test.ts` and `packages/server/src/api/github-copilot-http.test.ts`: distinct emitted CLI and authenticated HTTP classifier guest calls, private persistence and account-catalogue refresh.
- `packages/cli/src/{security/oauth-device,providers/provider-runtime,cli/provider-auth-command}.test.ts`: device flow, native selection and actual emitted CLI login/inference/journal/logout, including another process logging out during a held first-login catalogue response.
- `packages/server/src/runtime/provider-oauth-codex.test.ts`, `api/openai-codex-http.test.ts`: independent device/browser issuer, retryable full-redirect validation, reserved-start/exchange retirement, guarded account publication/host mounting, lifetime-bound refresh and three-generation HTTP private tool/final continuation, exports and withdrawal; Core OAuth/transport controls are reused.
- `e2e/codex-subscription-live.spec.ts`: actual emitted Server/static Web EN/FR device/PKCE login, paste/cancellation/stale-callback guards, preserved selection, private tool/final journal and restart/replay/export, credential privacy and stale-poll/logout; synthetic outbound replies only.
- `packages/server/src/runtime/provider-oauth-copilot.test.ts`: explicit issuer, durable login, no API-key flattening, pending start/catalogue retirement and borrowed refresh lifetimes. Generic OAuth controls remain in `provider-oauth.test.ts`.
- `packages/server/src/{runtime/model-catalog,api/proxy,api/github-copilot-http}.test.ts`: account availability, actual HTTP login/routing, private A/C/R tool/final/restart/export, administration refusal and withdrawal.
- [Routing fixture](../../../../tests/fixtures/github-copilot-routing-reference.json) and [continuation fixture](../../../../tests/fixtures/github-copilot-continuation-reference.json): independent pinned SDK execution, not live vendor entitlement.
- Original source-bound receipt: original development selections, retained failures, final gate dispositions and source/full-mode identity.
- Server/Settings increment: guarded native login/refresh, focused871/81 files/six strict roots (including all71 Web unit files), distinct emitted-Web EN/FR2 and separate production smoke. The earlier introduced i18n source-witness regression is corrected by preserving actual consumer lines; dictionaries, inventory and assertions are unchanged. The final root passes10,424 cases/533 files. The wider Settings selection on its earlier snapshot still fails64/1 with a new Playwright worker SIGSEGV; it is not covered by the earlier three-incident user waiver or repaired by the final Copilot-only browser pass. Full-gate/source boundaries and raw failures remain in that receipt. Counts from different selections must not be added into one campaign.

- Interactive CLI increment: workspace/parity types plus five focused strict test roots, owning158/six files, installed five-mode selection and full parity416. Separate production Node26 JSON login/inference/logout has five synthetic vendor responses. A new fullscreen failure was causally traced to `CERT_NOT_YET_VALID` before any issuer request; the local certificate helper backdates NotBefore without disabling verification or changing login/test deadlines. It is shared only by the encountered TLS fixtures, not introduced into production transport. The latest full root remains HOLD at10,447 PASS/2 FAIL/535 files: installed tool-selection V8 termination (PTY signal5) and an unchanged5000ms OpenRouter C timeout. Pre-TLS root10,446/3, generic HTTPS and earlier browser failures retain their own dispositions; neither later passes nor the historical waiver repair those measurements. Bounded identity checks cover20 source/fixture/toolchain paths and nine compiled outputs, not the whole build or package.

The original checkpoint's final development selection builds Core/CLI/Server, strictly checks 13 owning test roots and passes 284 tests. Its vendor fixtures are disposable local HTTPS or intercepted fetch; HTTP application requests and emitted CLI processes are distinct evidence. Prior native compiler failures and the broader nine-root/45-diagnostic hold remain unresolved. Canonical, installed, browser and production acceptance must be read from the receipt, not inferred from this focused pass.

## Common Changes

- To change routing or replay, update the independently acquired owner/API/model fixture and `github-copilot.ts` plus private delegate admission. Compare whole bodies; shared wire syntax grants no other-owner authority.
- To extend Web login, retain actual Server/browser separation and the operation-owned start/poll/cancel controls. Server/service fixtures alone do not establish browser acceptance. Never flatten subscription tokens or silently enable model policies.
- To add ChatGPT/Codex, independently qualify its account OAuth and dedicated `openai-codex-responses` transport. Do not relabel API-key OpenAI or borrow Copilot grants.

## Related Domains

- [Providers](./providers.md) — shared provider, streaming and metadata contracts.
- [Provider matrix](./provider-matrix.md) — pinned owner/API inventory and remaining gaps.
- [Security](../security/security.md) — credential privacy, administrator and persistence boundaries.
- [Sessions](../sessions/sessions.md) — durable provenance, opaque retention and guarded export.
