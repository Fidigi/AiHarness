# Request Admission

> **Navigation:** Read [project-map.md](../../project-map.md) first, then the [providers overview](./providers.md) for shared entry points and contracts.

## Overview

Owns shared streaming-error/tool-argument handling, passive discovery/credentials, model-scope resolution and bounded request admission. Historical evidence does not replace current-checkout validation.

### Mixed reasoning/text deltas

An OpenAI-compatible SSE delta containing both `reasoning_content` and `content` publishes and awaits reasoning before text, regardless of JSON property order. Azure/local inherit that normalization. Shared turns likewise await reasoning before text when one extension callback supplies both. Separate callbacks/SSE events retain their input order; HTTP byte chunks do not define a sorting boundary. Final text/reasoning, usage, tool calls, output ceilings and protocol versions are conserved. Independent stateful redactor buffering/flush remains unchanged; this is not global transcript sorting, signed reasoning replay or conformance for every dialect.

### Explicit OpenAI-compatible SSE errors

OpenAI/Azure/local streaming refuses an own truthy top-level `error` before publishing any other fields from that frame or completing pending tool calls. The existing error callback receives only `The provider reported a streaming error.`, never the upstream body/code/message. Absent/null/false markers preserve normal completion, usage and tool calls. This changes neither ordinary chat nor other provider dialects.

Shared turns apply their existing bounded pre-output retry policy; already delivered text or reasoning prevents replay. Defaults remain three attempts in Core/SDK and four in CLI/RPC (2/4/8-second CLI delays), subject to existing host settings. This is error recognition, not a new busy/capacity classifier, backoff policy, strict-tools fallback or retry-budget change. SDK/RPC permit a later explicit prompt after failure.

CLI print/JSON and RPC await persistence of delivered, already-redacted failed text/reasoning before error settlement, with bounded `metadata.outputError` and effective provider/model. Empty/cancelled turns, pending tool calls and invented usage are not saved; ordinary stream failure does not trigger compaction. Print still emits no failed response on stdout; JSON keeps its error/exit framing. Reloaded JSON/RPC message projection recognizes the existing output-error marker without replacing the prefix with diagnostic text. Native and installed tests cover Unicode/UTF-8 fragmentation, redaction, one prior tool effect and explicit reload/resume without duplication/replay; RPC also covers failed reasoning. Redactor-withheld suffixes remain excluded.

The shared loop separately permits one useful compact-and-retry for recognized local/structured HTTP overflow or tool-free length exhaustion, preserving raw failed history and authentic usage. Classification bounds, policy/source/signal checks and exclusions are in [context recovery](../sessions/run-lifecycle.md#bounded-useful-context-recovery). The shared generic conversion maps accepted tool images to attributed user attachments after the complete result batch; synthetic attachments never rewrite persisted history. Privately admitted [original Google/Vertex](./google-vertex.md#googlevertex-tool-result-image-subset), [original OpenAI/Azure R](./openai-responses.md#original-responses-tool-result-image-subset) and [original Anthropic](./anthropic.md#original-anthropic-unsigned-tool-results) use their separately bounded native projections. See [rich results](../sessions/run-lifecycle.md#parallel-nested-and-rich-tool-results).

### Final tool-argument JSON

OpenAI-compatible chat/stream, OpenAI Responses SSE/WebSocket, native Bedrock binary streaming and Anthropic streaming share an internal final string decoder. Malformed nonempty JSON refuses the entire batch before any complete `tool_call` event or tool execution, including when an earlier call in that response is valid. The fixed error `The provider tool arguments were invalid JSON.` includes no argument body or parser exception. Shared turns treat this protocol failure as terminal even before text; normal transient-error retries remain unchanged. A started Responses WebSocket failure cannot trigger an SSE replay, and its cached connection is retired.

Empty/absent no-argument strings retain the existing `{}` behavior; valid JSON objects, arrays, primitives and null retain the existing `unknown` input contract. This is not a new object-only or JSON Schema policy, partial-JSON repair, general extension-response/accessor validation or a change to the existing wire/output byte ceilings. Native object-input Gemini/Bedrock-chat/Anthropic-chat paths are not string-decoded. Existing error records, SDK failed-run status and explicit subsequent prompts are reused, not a new protocol version or automatic tool retry.

## Explicit Passive Provider Policies

`collectProviderModelCatalog(providers, { discover: false })` assembles published/configured metadata without invoking discovery capability or model-list callbacks. Existing availability validation and conservative metadata remain; no live-only model or durable cache is invented. The default remains live discovery, preserving Server/Web and embedded-host behavior.

`ResolveProviderCredentialOptions.allowCommands: false` makes a selected command source unavailable before execution **or cached-command consumption**, without falling through to a lower-priority stored key. `allowRefresh: false` leaves OAuth inside the existing 60-second refresh window unavailable and unchanged, without reading refresh settings, calling fetch or publishing credentials. Environment keys, API keys and OAuth outside that window keep their normal precedence. Both options default to the previous behavior; they do not revoke credentials, clear the command cache or prevent an explicit later online resolution. Core never infers these options from a CLI environment variable.

CLI/RPC compose these explicit policies through [offline startup](../cli/startup-and-authentication.md#offline-startup-policy); the environment is captured before trusted extension imports and CLI flags come from the definitive parse. Public Core declarations and actual locally installed consumers exercise the additive booleans. `providers/offline-policy.test.ts` retains encrypted byte identity, real bounded command controls, inert refresh-config getters and positive online refresh/discovery controls. This is startup policy, not a transport firewall or complete offline model catalogue.

## Single model versus plural scope

Core `providers/model-catalog.ts` resolves one model without treating catalogue order as provider authority: exact IDs/names and fuzzy aliases use a sole available configured provider, otherwise shared references remain ambiguous. Alias/date ordering stays provider-local. CLI startup refuses ambiguity before its custom-model/default-provider fallback; explicit qualification and full-ID-first native colon handling remain unchanged.

Non-glob scope entries are intentionally plural: resolve independently within each provider, preserve explicit qualification and deduplicate with first position/thinking pin. Existing glob behavior remains separate. CLI/RPC adapters publish each unresolved scope diagnostic as a fixed stderr warning, including alongside explicit startup `--model`; no new protocol record, persisted setting or public Core API is introduced. See [model selection](../cli/startup-and-authentication.md#model-catalogue-and-selection). Owning Core/CLI ambiguity/startup/process leaves and the genuine installed consumer cover credential states, catalogue permutations, scopes/cycling, trailing commas, native colons and channel purity.

## Numeric reasoning budgets

**Native allocation boundary:** the six original Anthropic numeric profiles use the private simple-allocation policy, not the legacy compatible-transport formula below. Enabled thinking requires at least 1,024 thinking tokens and 1,024 final answer tokens after context clamping, including when a configured zero budget falls back to 1,024. Insufficient space refuses before transport in both facades and private preflight. The zero-budget reserve correction binds the 1,024/1,025/2,047/2,048 boundaries using one shared-policy representative; existing six-profile reference tests remain. This is not a vendor tokenizer, media-preparation or whole-MOD-03 certificate.

Core exports readonly `ThinkingBudgets` for `ChatOptions`, `StreamProviderTurnOptions` and `StartAgentRunRequest`, plus the validating `copyThinkingBudgets(unknown)` helper; existing `AgentSettings` budget maps remain mutable and structurally compatible. Its four optional fields are `minimal`, `low`, `medium` and `high`. Settings merge global then trusted-project fields; CLI interactive/print/JSON and RPC read that snapshot at each model call. Interactive `/reload` refreshes it; RPC file changes still require restart. Shared provider-turn admission copies inert own fields before `before:provider`, so hook mutation cannot mutate the source settings. Undefined fields are omitted; inherited fields are ignored. Arrays, unknown keys, accessors and unsafe/negative/fractional/nonfinite values fail with a fixed value-free error. Enabled numeric requests revalidate after hooks.

Legacy compatible Anthropic chat/stream use the selected override, clamped to 1,024–32,768, omit temperature with enabled thinking and preserve the existing `max_tokens >= budget + 1024` expansion. The old invalid 512-token minimal default consequently becomes 1,024. Legacy Gemini/Vertex share one body builder: 2.5-Pro budgets clamp to 128–32,768, 2.5-Flash to 0–24,576, and other model names to 0–8,192. Private original Google/Vertex profiles instead preserve valid explicit overrides down to zero in `google-profiles.ts`, with independent numeric/discrete/default policies. These are provider-owned policies, not complete model capability discovery. Missing overrides retain defaults; direct Core `xhigh`/`max` keep their distinct legacy defaults, while CLI capability clamping may instead select `high`. Absent/off thinking is not enabled by a budget. Effort-only APIs do not consume numeric overrides.

Detached Web runs now compose the same budgets through administrator-scoped configuration, trusted-file fallback and an EN/FR Settings JSON control. Whole scoped maps replace lower maps; `{}` selects provider defaults, `null` restores inheritance, and prompt bodies cannot override the policy. See the [native configuration map](./configuration-and-hosts.md#reasoning-host-composition) and real-browser wire fixture. Child-agent inheritance and ordinary HTTP/compact/WebSocket host-only map composition are also delivered; see the current MOD-03 requirement review for their separate evidence. This does not implement total-token spending limits or complete model/media profiles. The separately qualified adaptive profile below does not consume numeric overrides. Owning proofs: Core `providers/thinking-budgets.test.ts` captures real loopback HTTP chat/stream payloads and negative admission; CLI `cli/thinking-budgets-process.test.ts` covers emitted print/JSON/RPC hooks and HTTP, trust merge, genuine PTY reload and a strict outside-checkout public-declaration consumer. No live vendor credentials are used.

## Bounded ordinary request admission

Shared `agent/provider-turn.ts` captures the selected streaming method and redactor bindings before callbacks. Own model-bearing input before extensible JSON redaction and own its result again; reprepare after awaited start observers and on each retry. Mutable hook arrays remain mutable without aliasing the dispatched request. Recognized fields require own data or genuine absence; unrelated legacy getters/serializers are ignored. Keep authentic signal and opaque unused thinking maps outside JSON redaction. Initial malformed hook payloads refuse quietly; later local refusal pairs with the admitted error lifecycle and is not retried unchanged.

Optional `StreamProviderTurnOptions.contextBudget` owns positive safe-integer `contextWindow` and nonnegative `reserveTokens`. Its canonical policy is bounded JSON UTF-8 bytes/4 over projected messages/system/tools,not historical billed usage or vendor tokenization. Reserve the maximum of configured reservation,pre-redaction explicit output and final effective output. Output alone greater than the window refuses before provider work. Core `AgentRuntime` captures an existing known manager policy;private checks revalidate current window/reservation at the guard. Equivalent values/title changes conserve admission,recognized reservation accessors refuse unread and unrelated settings getters remain unused.

Exact first-party `AnthropicProvider` instances and explicit `MiniMaxProvider`/`MiniMaxCnProvider` instances register their own native output preparation;structural/extension providers gain no mandatory capability. MiniMax uses its own selected thinking-added/context-clamped allocation described above,not Anthropic's expansion;its canonical qualification remains held. Capture the configured fallback model before callbacks;prepare used numeric maps after awaited observers without freezing caller maps. For Anthropic,reuse actual `applyAnthropicThinking` and native defaults:1024 without thinking,low budget2048 expands explicit64 to3072,and adaptive high without an explicit maximum produces9216 while explicit64 stays64. Off/adaptive effort-only modes leave unused numeric maps opaque.

[WARNING] Unknown manager windows retain legacy behavior and currently lose later-known ceilings. This is not full effective-model/native-dialect/media admission:unknown media is unmeasured,the current guard only checks independently known non-message overhead in that case,and post-hook model capacity,useful compaction/rebuild/overflow,CLI/RPC budget composition,general lifetime authority and actual-settled accounting remain separate. Do not infer a zero media cost,live-vendor proof or complete compaction from a refusal.


## Common Changes

- Change a contract here only after inspecting its named implementation and colocated tests; use the [overview](./providers.md) for shared entry points.
- For a cross-host change, follow the package boundaries in [project-map.md](../../project-map.md) and retain distinct CLI, HTTP and browser evidence.

## Associated Tests

Use the test paths named in the sections above and the [shared evidence inventory](./provider-tests.md#associated-tests). Historical counts do not replace running the relevant current tests.

## Related Domains

- [Domain overview](./providers.md) — shared contracts and entry points.
- [Sessions](../sessions/sessions.md) — related domain contracts and cross-package ownership.
