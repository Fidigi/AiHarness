# Copilot CLI

> **Navigation:** Read [project-map.md](../../project-map.md) first, then the [subscription-providers overview](./subscription-providers.md) for shared entry points and contracts.

## Overview

Owns Copilot CLI login, runtime lifetime, request budgets and private continuation. Account discovery and Server/Settings publication are separate host boundaries. Historical evidence does not replace current-checkout validation.

## Critical Flows

### Standalone CLI login and inference

```text
ai-harness auth login github-copilot --issuer github-copilot
  -> reserve one-shot encrypted publication
  -> explicit device authorization and GitHub grant
  -> Copilot inference-token exchange and account catalogue
  -> compare generation/document revision; persist encrypted credential
  -> later CLI invocation constructs native provider from canonical label
  -> each turn resolves credential again and routes its actual model/API
```

`GITHUB_COPILOT_ENTERPRISE_DOMAIN` is optional explicit configuration. `AI_HARNESS_MASTER_KEY` is required for login/logout persistence. Arbitrary storage labels remain passive; only `github-copilot` is composed automatically. CLI offline startup disables refresh and does not advertise account models from a static fallback. The native interactive and emitted print/JSON/RPC fixture evidence below is separate from real-account and complete profile qualification.

`prepareOAuthLogin` returns a one-shot publisher. A later in-process mutation or **any** encrypted-document write rejects publication, including unrelated credential changes. This deliberately conservative document-wide check avoids adding durable per-provider tombstones. Even deleting an absent store key publishes a new encrypted document revision, so logout during first login cannot be lost. Cancellation after a write rolls back only that exact value; it cannot replace a newer writer's credential. The encrypted document format remains version 1 and files remain owner-only. This guard is wired to standalone Copilot login and the native Copilot branch of Server OAuth. Generic Server OAuth remains a separate path; it does not gain subscription authority.

### Interactive CLI and runtime lifetime

`/login <storage-label> --issuer github-copilot` uses the same explicit public client and guarded publisher. Equal-form issuer syntax is also accepted; naming a label `github-copilot` alone does not select this issuer. Encrypted storage is required before transport. The five-minute operation limit is shortened to the issuer's device lifetime. Caller cancellation reaches both response bodies and uncooperative pending fetch promises without replacing process-global fetch; late response bodies are abandoned. User codes altered by terminal formatting, UTF-8 or credential redaction are refused.

Successful canonical-label login makes the native provider available in the current registry, but retains the current selected provider/model. Other storage labels remain passive. Model selection remains explicit, and account/model-policy mutation is never part of login. Escape owns pending native login in both regular and fullscreen terminals. Runtime closure, replacement and parent shutdown retire subscription resolution/refresh; successful login does not bind future turns to the already-finished foreground login signal. Already committed login is removed by explicit logout, not remote revocation.

RPC now passes the subscription runtime to native provider composition, rather than only its ordinary credential map. An owned startup-refresh abort preserves SIGINT/SIGTERM disposition; unrelated initialization failures still fail. Normal EOF continues to drain accepted prompt work before runtime cleanup.

Owning command/client/runtime tests reuse the Core grant/catalogue boundaries. The same TLS/PTY probe is used for emitted and genuinely outside-checkout installed regular/fullscreen CLI: explicit login, held-catalogue Escape, native Responses inference/journal, logout and shutdown during a held subsequent login. Its installed print/JSON/RPC branches use standalone login, native Responses inference/journal and post-logout refusal without new vendor calls. A bounded overlapping privacy window checks all PTY bytes without retaining every fullscreen redraw. The existing standalone inference scenario separately covers emitted print/JSON/RPC; RPC additionally stops a held startup refresh without renewing the encrypted record. These journeys use disposable local TLS/vendor responses and one Responses model, not real GitHub consent, all-35-profile host coverage or complete A/C/R lifecycle qualification.

### Private A/C/R CLI Lifecycle Subset

`cli/fixtures/copilot-interactive-probe.mjs` adds nine `private-{a|c|r}-{print|json|rpc}` paths without replacing its five public modes. They use actual standalone device login, canonical encrypted native credentials and an explicitly loaded `echo` extension, not an API-key/provider-registration shortcut. The selected profiles are `claude-fable-5.1` (A), `gemini-3.5-flash` (C details) and `gpt-5-mini` (R). Each private path has seven CLI invocations, three inference POSTs, one tool effect, two standalone JSON exports and two complete conversational-array comparisons. Generated C/R instruction items remain outside that comparison; A explicitly retains the host's final-user short-cache annotation, not the fixture's `cache:none` option. Tool-free final SSE is derived from seed events; no new SDK capture/default-policy claim follows.

Tool/final private blocks, exact call IDs, credential-bearing carrier redaction and0600 journals survive a fresh-process `--session` continuation. The third assistant's `ok` and actual owner/API/model are checked. Default versus explicit complete0600 exports leave source bytes unchanged. Public print/JSON/RPC channels omit opaque fields; credentials remain absent from public channels, journals, encrypted-store bytes and exports. Explicit logout removes the canonical credential, and subsequent resume refuses before new vendor traffic or a repeated effect. The probe retains the existing verified local TLS helper, child bounds and deadlines.

The bounded CLI receipt separates fresh product build/workspace/parity types/five strict roots/172 focused cases from the selected outside-checkout installed campaign: fourteen public PATH-bin journeys (five retained/nine private), not the full parity suite. The emitted owning process file has eleven cases (two retained terminals/nine private); prior standalone emitted public-mode evidence remains separate. No product/schema/default change, new SDK/HTTP/browser/production or all35-profile/media/context/compaction/fork/error/terminal/live-account qualification is claimed. Historical failures, the three-incident waiver and MOD-03 PARTIAL/MOD-01 IN PROGRESS/audit37/43 keep their independent scopes.

A later production CLI receipt qualifies the same nine private paths in a freshly built minimal production image: Node26.13.1/npm12.1.0, UID/GID999 and Docker `--network none`. It runs the documented compiled CLI entry, not an installed PATH-bin or the Web launcher. Each path retains its real verified loopback TLS, native encrypted login, three inference calls, one effect, fresh-process replay, two exports and logout refusal; no compiled product overlay or runtime dependency is added. TypeScript/Vitest are absent from that runtime. A qualification-only TLS adapter reads a disposable certificate generated by the existing helper in the test image, because production intentionally lacks OpenSSL. Two preparation failures (missing OpenSSL, then an assumed `ai-harness` PATH bin) remain retained; neither executed protocol cases nor justifies a product/package change. The second is corrected to the documented compiled entry, not a new public launcher. Nine production passes do not repair historical builds or establish live accounts, all profiles/lifecycles, Web/launcher or distribution qualification.

### Private CLI Refresh Across Fresh Processes

The existing nine private A/C/R print/JSON/RPC paths now expire only their disposable encrypted access credential after the first tool/final turn and two exports, before the fresh-process `--session` resume. The original GitHub grant is retained. Exactly one refresh repeats the fixed GET grant exchange and account catalogue, rotates the inference token and moves Individual→Business. The resumed private history must use the new Business endpoint/Bearer; the TLS fixture rejects stale-tier routing or credentials. Fresh durable readback checks the rotated token, unchanged grant, finite future expiry and exact issuer/model catalogue. There is no device re-login, generic refresh-token POST or policy enablement.

The same paths retain two complete conversational-array comparisons, one tool effect, private journal/redaction/0600 checks, two unchanged-source exports, native third-assistant attribution and logout refusal without additional traffic/effect. Each still has seven CLI invocations and three inference POSTs; vendor requests increase from seven to nine because refresh adds its exchange/catalogue pair (six issuer/catalogue requests total). Both original and rotated tokens are checked absent from public output, journals, encrypted-store bytes and exports. Public regular/fullscreen and standalone modes retain their earlier lifetimes; no private-terminal refresh claim follows.

The bounded CLI refresh receipt separates a fresh Node24.15.0 test-image build/workspace/parity types/five strict roots/172 focused cases, fourteen genuine installed PATH journeys (nine private plus five public;385 unselected/399 inventory), and nine compiled-CLI production journeys. The latter reuse the previously built minimal Node26.13.1 image under UID/GID999/network-none, with the established verified certificate adapter and no compiled overlay or added dependency. Ten bounded emitted files/modes match the fresh test image; that is not whole-image/clean-context/distribution equivalence or a new production build. Initial eleven-case development success remains separate. No new SDK acquisition, HTTP/browser, remote-model-removal/full-profile/private-terminal or real-account acceptance, and no historical hold/waiver change.

### Late transport response ownership

Cancellation also retires HTTP response bodies returned later by an uncooperative fetcher. Server device authorization/token polling and Core inference-token exchange/account discovery cancel those late bodies instead of retaining unread streams. This does not await the abandoned transport, publish credentials, retry, or change any deadline. The existing held-login fixture now checks all four stages; it previously checked withdrawal but not late stream release. Two additional device/exchange controls cover cancellation interleaved with promise settlement, so disposal and response ownership transfer use the same handler. See the bounded follow-up for four stage/two settlement RED cases, strict types and103 Core/service/HTTP cases. Earlier CLI/browser/production and failed full-root campaigns keep their original scopes; this follow-up does not rerun or repair them.

### Native protocol and continuation

The selected model routes to `/v1/messages?beta=true`, `/chat/completions` or `/responses`. All use Copilot Bearer/intent headers. Logical history determines initiator and vision before synthetic tool-image lowering. Both Core facades consume SSE, await callbacks and require successful protocol completion. Private-only redacted/signature/encrypted output is not a successful producer.

Exact facade/private delegate membership admits native replay; mutable labels, forged fields and subclasses do not. Ordered foreign visible thoughts survive as text without private fields. The continuation fixture preserves an explicit privacy divergence: Core omits a data-less `redacted_thinking` block emitted by the reference after expurgation. Across both facades, 738 continuation requests comprise **716 exact bodies and 22 deliberate omissions**, not 738 exact parity matches.

### Copilot request budgets and logical efforts

Explicit output caps on A/C/R must be safe positive integers within the selected immutable model ceiling. The numeric Messages profile keeps the exact cap, requires room for at least 1,024 thinking plus 1,024 answer tokens, and clamps its numeric override accordingly; it does not borrow original-Anthropic cap expansion. Explicit non-off levels use the published supported-level clamp and A/R physical mappings (for example `minimal` → `low` where declared). Omitted/off requests retain their previous omission/disabled behavior, not a promise that a mandatory-thinking service can disable reasoning. Numeric maps remain irrelevant to adaptive/effort-only dialects.

The request-budget correction records five old-product REDs and current both-facade pre-inference refusals/boundaries, while preserving all existing captured bodies and private continuation tests. Credential resolution may occur before a local request refusal; no authentication, entitlement, replay, endpoint or generation authority changes. No new SDK/vendor, full-context/default/media or account qualification is implied.


## Common Changes

- Change a contract here only after inspecting its named implementation and colocated tests; use the [overview](./subscription-providers.md) for shared entry points.
- For a cross-host change, follow the package boundaries in [project-map.md](../../project-map.md) and retain distinct CLI, HTTP and browser evidence.

## Associated Tests

Use the test paths named in the sections above and the [shared evidence inventory](./subscription-providers.md#associated-tests-and-evidence). Historical counts do not replace running the relevant current tests.

## Related Domains

- [Domain overview](./subscription-providers.md) — shared contracts and entry points.
- [Sessions](../sessions/sessions.md) — related domain contracts and cross-package ownership.
