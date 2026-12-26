# QA-01 — hosted qualification of `8627229e`

**2026-12-24.** Maintainer push of `8627229ee69df668ccf0c54744ed5cdd8270c0bd` triggered [PR #8 CI attempt 1](https://github.com/Fidigi/AiHarness/actions/runs/51585445214). The merge commit `b618b88b193f5d4291cff48194c17f1f54154069` uses the exact head tree `f6945646253f2b701269c828eb417da37914d642`. Twelve job checkout logs name that merge commit. The run ended **failed** at 13:40:34 UTC. Fourteen five-minute read-only observations, nine report archives (four unit, four browser and coverage), and their [SHA-256 and terminal reconciliation](./receipts/hosted-review.txt) are retained. The PlantUML, production, TypeScript and architecture jobs passed. No rerun or new dispatch. Compare the [previous PR run](../2026-12-24-qa01-ci/README.md#independent-linux-ci) separately. Raw workspace: `/tmp/aih-qa01-8627229e.5AQAbR/`. [Receipt hashes](./SHA256SUMS).

## Browser and first-shard progress

| Partition | Standard | Other owners |
|---|---:|---|
| 1 | 262/262 | Interactions 70/70 |
| 2 | 261/262 | Pane 19/19, Linked 45/45 |
| 3 | 260/261 | Locale 11/11, Workspace 17/17, Title 3/3 |
| 4 | 261/261 | Progress 37/37, Demo 8/8 |

**1,254 passed, two failed, no unreported cases.** All four browser invocations have terminal accounting and exports; all twelve JSON and HTML reports are present. The [four trust-dependent cases, Baseten and the restored scroll case](./receipts/browser-incidents.txt) passed. This is a new one-attempt result, not a retrospective pass or a diagnosis of Baseten's earlier cleanup error.

The first shard's [callback comparison](./receipts/first-shard-timing.txt) matches 262 pairs to the JSON report by native case ID, retry, status and duration, with no truncation. Standard took 61.33 minutes. Callback spans sum to 60.68 minutes, reporter case durations to 20.74 and attached quota measurements to 8.77; these are not independent additive phases. The 101 `conversation-live.spec.ts` cases contributed 2,204.88 callback seconds versus 336.50 reported case seconds, with 1.05 seconds visible in the generic quota attachment. The dedicated owned-host quota fixture is not included in that attachment. This points to a useful next measurement; it does not prove a single source of the residual or explain the prior 70-minute timeout. The [read-only checker](./receipts/first-shard-verify.py.txt) does not count an unmatched begin as an outcome.

### New browser incidents

- `selection edge en 390` failed before selection: 194px from the bottom versus the required <1px. The retained nonvirtual log snapshot shows scrollTop 1,309 and a visible Back to bottom action. All four related profiles passed once in the local focused replay on `42911b44`. No initial-scroll cause was proved and no quote geometry or test threshold was changed.
- `Pending palette Escape` observed no lease POST by the final assertion. Both lazy modules received HTTP 200; no lease request is present in the trace. In [disposable controls](./receipts/palette-local.txt), delaying the real `SessionRead.tsx` response by 3s reproduced zero leases. Waiting for the exact POST while the admitted conversation is still displayed allowed the unchanged draft, focus, URL and empty-body checks to pass. The [owning test](../../../../../e2e/settings-drafts.spec.ts) now observes that lease before navigating away, using its existing assertion deadline. No held transport was added to the tracked test. A fresh local build/types and four focused cases passed. Raw workspace: `/tmp/aih-qa01-palette-lease.Ty23fV/`.

## HTTP and coverage

**12,936 unit passes, two failed, no unreported cases across 708 modules.** All 532 local Parity identities occur and pass in the four covered partitions; this is not a new local Parity gate. Partition 2 failed only in [native dialect HTTP](./receipts/http-hosted.txt): the mixed 26-profile case timed out at its 30s limit (29.34s in the previous passing run); the following PhoneLLM case received 403 on fixture trust admission in 37ms. The order is consistent with overlapping fixture retirement, but neither a late writer nor the specific reason for the 403 was verified.

The [test-only split](../../../../../packages/server/src/api/native-dialects-http.test.ts) separates mixed A/G/C/R from token plans and AI gateways. The 26 profiles, protocol variants, loopback transport, key rotation/restart assertions and 78 calls remain (42 plus 36); both journeys use the original 30s deadline with distinct disposable fixtures. Added exact per-model counts. [Local `9bd36715`](./receipts/http-local.txt) passed workspace/parity types, all 7 plain HTTP cases and all 7 covered case bodies, including PhoneLLM. The two profiled covered groups took 11.95s and 11.17s. The focused coverage command still exited 1 (Make 2) under global thresholds; those percentages are not comparable to the complete merge. No hosted result on either local correction. Raw workspace: `/tmp/aih-qa01-native-http-next.jlneut/`.

Hosted merged function coverage remains **68.81% (70% required)**, with valid counters. The merge is diagnostic because the producer has two failed cases. Neither correct fixture setup nor splitting the HTTP test increases the coverage gate by itself. QA-01 remains partial: two historic invocations and the current red CI remain separate, and the next full candidate must meet the existing coverage and browser gates.

### Focused Web API coverage

The hosted gate counted **10,597 of 15,400 functions**, 183 short of the unchanged threshold. Three tests in the [Web API owner](../../../../../packages/web/src/services/api.test.ts) exercise bounded and cancellable extension completions, explicit recovery scope and refusal, and the distinction between passive release-note reads and explicit scoped writes. They use mocked fetch and disposable values, with no production code or coverage configuration changes. Workspace and parity typechecks and all **46/46** Web API cases passed in Docker. The three selected instrumented cases passed with **43 skipped**, but Vitest correctly failed the global thresholds on that selection. Exports were complete in both lanes.

The [counter comparison](./receipts/api-coverage.txt) matches the [unchanged API source's 202 function identities](./receipts/api-coverage-compare.py.txt) by native declaration/body spans. It finds **five previously unexecuted functions** now exercised in the selected tests. This is diagnostic, not a merge, an updated global percentage, or proof that the next full gate passes. The largest remaining gaps are in the CLI entry point and the Web conversation, Settings and workspace components; many are exercised by emitted-process or browser tests but uncounted in these source-unit counters. Keep those test boundaries distinct rather than excluding source or counting unrelated evidence. The two isolated receipts preserve the earlier test fixture and the final one separately.
