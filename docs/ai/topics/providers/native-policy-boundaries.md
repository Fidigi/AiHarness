# Native Policy Boundaries

> **Navigation:** Read [project-map.md](../../project-map.md) first, then the [providers overview](./providers.md) for shared entry points and contracts.

## Overview

Native construction intent and Bedrock prompt-cache hints have independent admission rules. Keep owner identity distinct from mutable labels and public metadata. Historical evidence does not replace current-checkout validation.

### On-demand account usage in Web Settings

Settings → Models → AI Provider → Account usage and balances reads provider-reported balances, credits and quota/renewal windows. These are not chat token or cost estimates. Supported integrations: OpenAI Codex, DeepSeek, OpenRouter, Moonshot AI and Moonshot AI CN, MiniMax and MiniMax CN, Vercel AI Gateway, OpenCode Go, and Kimi Coding. Regional variants are separate recipients. Multiple configured connections must stay separately selectable; a matching display name alone never grants eligibility.

The API uses the exact stored native Codex subscription or a configured registry connection with the corresponding dialect and official HTTPS origin. Kimi Coding also supports its unexpired official native OAuth grant. Missing, disconnected, expired, custom-proxy and incompatible grants are unavailable. This read does not refresh OAuth, read browser/provider caches, execute key commands, use environment provider keys or advance inference/usage accounting. No provider request runs until the user checks the selected connection. Reports are transient in the panel: local age over five minutes or a failed refresh marks the previous result stale; an unavailable result withdraws it. Changing selection or leaving discards the result and cancels pending work. See [the Server route contract](../server/workspace-and-transport.md#on-demand-provider-account-usage).

### Native construction intent boundaries

The Google/Vertex/Bedrock intent receipt, baseline `b7a1af9`, fixes three demonstrated private-policy promotions. `GeminiProvider.nativeScope` and `BedrockProvider.ownsNativeProfiles` were TypeScript-private own properties, not immutable runtime authority. Their construction values and reads now use readonly ECMAScript-private fields in `packages/core/src/providers/index.ts`: genuine instances cannot be downgraded by former-name getters, and derived transports cannot acquire native schema/header/price/routing behavior through them. This changes no model defaults, credential source/priority/exchange/cache, public option, SDK/host field or dependency. It is not a general sandbox against privileged Node code.

`packages/core/src/providers/native-owner-intent.test.ts` adds three compiled public-Core cases: Google/Vertex JSON-SSE schema/auth preservation and zero forged getter evaluation in both directions; derived Bedrock unsupported strict/choice refuses before transport, while genuine JSON/binary requests keep native controls despite a downgrade getter. Three predecessor REDs retained; first candidate build/types/one strict root/85 runtime (three new+82 reused)/one equal product witness PASS,832 unselected. Existing private defaults/signed replay/cancellation/static profile/Bearer-SigV4/Vertex key controls remain source-specific. No new account/CLI/API/browser/installed/production campaign, auth-file execution, automatic warming, accepted incident or MOD-03 claim;01b/04a remain PARTIAL pending remaining owner/default reconciliation.

The Azure follow-up, baseline `6d8da97`, likewise makes direct C prepared-default/catalogue intent and mixed-facade catalogue intent truly private. It does not change the separate `nativeAzureCompletions` delegate/runtime grants. Two added cases in the same compiled-public-Core test cover direct C JSON/SSE caps/deployment/catalogue and mixed45-model publication, with zero old-name getter evaluation for genuine/derived consumers. Two genuine predecessor REDs (after correcting one missing synthetic endpoint) precede first build/types/one strict root/21 runtime (two new+19 reused)/one equal product witness PASS;68 Azure cases unselected. No new caller/host/auth/default value or account/global/installed/browser campaign. Remaining01b/04a work is six-family default/sampling/capability source-contract reconciliation, not these delivered field guards.

### Native Bedrock prompt-cache hints

The cache-policy receipt, baseline `694212f`, closes a real default gap: observed cache accounting existed, but `cacheRetention` emitted no hints. `applyBedrockProfilePromptCache` in `packages/core/src/providers/bedrock-profiles.ts` now operates on fresh original/exact-profile bodies before serialization/signing:82 pinned Claude4/5 profiles append a default point after nonempty system content and the terminal user/tool-result message; none disables hints, omitted/short stay short, long adds `ttl: '1h'`. Assistant/tool-use prefixes and tool definitions get no point. Nova, unknown/derived consumers, display names/public fields, model ARNs and ambient force-cache labels cannot acquire that policy. No warming request, cache-hit/cost-saving promise, new public option or journal mutation.

`packages/core/src/providers/bedrock-cache.test.ts` covers JSON/binary defaults/retention, terminal-prefix/tool adjacency, actual10-token usage, immutability and negative authority. Existing `bedrock-converse-stream.test.ts` compares full saved replay arrays plus the independently specified final short hint for the agent default; no fixture/result filtering or cache disabling. Two predecessor REDs/one negative control, then29 runtime (three new+26 reused)/one new strict root/build-types/two equal product witnesses PASS;637 unselected. Existing replay test root's10 diagnostics reproduce identically on predecessor/candidate; it is not a strict-root pass or repaired failure. No new host/installed/browser/account campaign, foreign SDK execution, MOD-03/global acceptance or01b/04a closure.


## Common Changes

- Change a contract here only after inspecting its named implementation and colocated tests; use the [overview](./providers.md) for shared entry points.
- For a cross-host change, follow the package boundaries in [project-map.md](../../project-map.md) and retain distinct CLI, HTTP and browser evidence.

## Associated Tests

Use the test paths named in the sections above and the [shared evidence inventory](./provider-tests.md#associated-tests). Historical counts do not replace running the relevant current tests.

## Related Domains

- [Domain overview](./providers.md) — shared contracts and entry points.
- [Sessions](../sessions/sessions.md) — related domain contracts and cross-package ownership.
