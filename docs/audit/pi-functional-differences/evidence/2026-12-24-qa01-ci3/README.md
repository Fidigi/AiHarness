# QA-01 — hosted qualification of `b464b245`

**2026-12-24.** Maintainer push of `b464b245fea3d938f98a75b1d3811f7148043021` triggered [PR #8 CI attempt 1](https://github.com/Fidigi/AiHarness/actions/runs/51633959267). All 12 checkout logs name merge `e7e3f95a0a3b2dbf24b3e865dff281d73f8b01c4`, with the exact head tree `56dd129cdf63be0c3a45a9518af99f34ac633401`. The run ended **failed**, 17:24:36–18:32:23 UTC. PlantUML, production, TypeScript and architecture passed. Nine report archives were digest-verified after 14 five-minute read-only observations. See the [terminal reconciliation](./receipts/hosted-review.txt) and [receipt hashes](./SHA256SUMS). Raw workspace: `/tmp/aih-qa01-b464b245.PEUyMu/`. No rerun or new dispatch.

## Browser and unit outcomes

| Partition | Standard | Other browser owners | Unit |
|---|---:|---|---:|
| 1 | 261/262 | Interactions 70/70 | 3,170/3,170 |
| 2 | 261/262 | Pane 19/19, Linked 45/45 | 3,534/3,534 |
| 3 | 261/261 | Locale 11/11, Workspace 17/17, Title 3/3 | 3,693/3,693 |
| 4 | 261/261 | Progress 37/37, Demo 8/8 | 2,544/2,545 |

**Browser: 1,254 passed, two failed. Unit: 12,941 passed, one failed across 708 modules.** No unreported cases or retries; all four browser exports contain the expected 12 JSON and HTML reports in aggregate, and both failed cases have traces. The four unit exports are complete. All 532 prior local Parity identities passed within these unit partitions, not a separate `make test-parity` invocation. Shard 1 emitted exactly 262 begin/end pairs, each reconciled to native JSON by ID, retry, status and duration: 261 passed, one failed, no truncation. Interactions passed independently.

The [newly hosted corrections](../2026-12-24-qa01-ci2/README.md) passed their owning jobs: exact Settings palette lease, both split native dialect HTTP groups and Cloudflare PhoneLLM (all seven cases in the owning HTTP file). The 390px English selection variant that failed previously also passed on this attempt. That pass is not a diagnosis of the earlier initial-scroll failure.

### Failures retained

- Browser partition 1, `chat.spec.ts:479`, manual compaction: completion status appeared, but the old history text remained visible instead of becoming hidden. The failing assertion does not identify the refresh cause.
- Browser partition 2, `keyboard-responsive.spec.ts:1007`, French 320px selection variant: initial distance from the bottom was **306px**, against `<1px`, before any selection. This is the same pre-selection check as the [prior English 390px failure](../2026-12-24-qa01-ci2/README.md#new-browser-incidents), under a different profile. No quote-action placement failure was recorded.
- Unit partition 4, `github-copilot-transport.test.ts`, Claude Fable 5.2 owned-session replay case: its **5,000ms** deadline expired. The fixture uses mocked fetch and disposable credentials. No specific stalled phase, live-service failure or child signal was established.

The [follow-up receipt](./receipts/follow-up.txt) includes exact case IDs, durations, bounded failure messages and trace hashes. Neither the deadlines nor the visual references changed.

## Coverage and disposition

The native merged function count is **10,602/15,400 (68.84%)**, against an unchanged **70%** requirement. The [comparison by source and declaration/body spans](./receipts/follow-up.py.txt) finds exactly five newly executed functions in `packages/web/src/services/api.ts`, none lost, with the same denominator. **178 more functions** are needed at that denominator. Statements (70.38%), branches (66.54%) and lines (74.45%) meet their thresholds. Counters are valid; the merge is diagnostic because the unit producer failed, and the functions gate also failed with native exit 1.

**QA-01 remains PARTIAL.** This attempt attests the focused fixes and a measurable coverage gain. It does not supply a green browser, unit or coverage gate, and is not combined with earlier attempts for closure.

## Local follow-up of the three failures

On frozen `b464b245`, the owning Copilot file passed 184/184 under focused instrumentation and five selected source-browser cases passed. The previously timed-out body took 4,024ms. These separate local passes do not erase the hosted findings. The [bounded control and candidate receipts](./receipts/local-corrections.txt) are separate from the run above.

- **Initial reading position:** holding the real Markdown renderer in the source host leaves the original phone styles **105px** off the bottom on both phone profiles. Force no user scroll in this phase. Taking the first tail position immediately rather than animating from the previous history position passes all four cases with that hold. A separate prototype with a restoration lease also passed; the smaller immediate jump suffices, so no extra lease or timeout was adopted. The French 320px case retains a delayed-render witness before all existing keyboard, wheel and selection placement assertions. Later smooth tail-follow, saved position restoration and owned older reading remain unchanged. The local geometry is not the exact 306px hosted measurement.
- **Compaction:** the old synthetic state response continued to name sequence 0 after its completion event at 1. Adding a post-completion state assertion catches that inconsistency even on a run where the transcript happened to update. The mock now advances the durable revision and reports the emitted sequence on later canonical reads. This is a demonstrated fixture defect, not proof it caused every historical lost refresh. No production compaction guards were changed.
- **Copilot deadline:** retain all base model cases, including Claude Fable 5.2, and exercise three focused synthetic journeys for request authority, journal/branch scope and replay bounds. The former 4,024ms local covered body becomes a 567ms base case and three fresh fixtures at 2,220ms, 1,195ms and 1,254ms. The original 5,000ms test deadline remains; no assertion or transport relaxed.

Fresh local candidate: workspace and parity types, **187/187** Copilot bodies in the instrumented selection, **8/8** Vite browser cases and **9/9** emitted cases, including the combined worktree journey and the four rich-reading references. The focused coverage command still fails global thresholds (as expected for one test file), not a green coverage gate. Eager gzip is **184,299 / 184,320 bytes**. No snapshot update.

### In-process component coverage

Existing browser scenarios cover owned Stop, project detours and retired file reads; store tests cover forged/cross-scope snapshots. Two additional source-unit tests mount the actual [conversation](../../../../../packages/web/src/components/chat-view-ownership.test.tsx) and [explorer](../../../../../packages/web/src/components/workspace-panel-ownership.test.tsx) components. They exercise foreign-run frame rejection, stream retirement and exact Stop after navigation, plus a deliberately late file reply after changing to a checkout with the same relative path. The file watcher and draft mention are bound to the second checkout. Fetch is mocked, interactions use the native React DOM, and no browser layout or accessibility qualification is inferred from this profile. `jsdom` is pinned as a dev-only dependency and selected only by those two files; the Docker-generated lock adds 36 dev packages without upgrading or removing an existing package. No source glob, threshold, reporter or CI routing defaults change.

Both tests passed in the unchanged instrumented runner. The [native counter comparison](./receipts/dom-coverage.txt) finds **204 previously zero functions now executed**, including 114 in `ChatView.tsx` and 67 in `WorkspacePanel.tsx`. The [diagnostic checker](./receipts/dom-coverage-compare.py.txt) matches unchanged function spans and verifies the unchanged function count for the previously unexecuted `ChatView.tsx`. It keeps 609 sources and 15,400 functions; no artifact merge or assumed gate pass. The focused command still fails the original global thresholds. On the final frozen test image `87c2ec48`, workspace/parity types, architecture and strict types for the two new files passed. The [desktop derivative](./receipts/desktop.txt) passed **7/7**, including native 200% zoom, real Orca synthesis, targeted Stop and Settings focus return. The candidate code is committed as `50f42bf8`. No desktop waiver or coverage claim from these focused runs.

### Complete local coverage attempt and next qualification

The unfiltered `make test-coverage` on `87c2ec48` ran 21:52:13–23:02:34 UTC. A separate exact `3af2539b` Git archive (after the test-only and documentation commits) matched the frozen non-doc hashes, including the nested SDK README and staged PlantUML JAR. Its cached test build reproduced the same image. All 330 tracked Playwright PNGs are unchanged. The [terminal and identity receipt](./receipts/local-root.txt) retains the full result, behavior witnesses and comparisons.

**Root failed:** 12,935 passed, six failed, six unreported across the 710 planned modules. Four failed modules recorded `SIGSEGV` in six owned children (two installed probes, two nested MiniMax lifecycle children, OpenCode RPC and Vertex RPC). A distinct Vitest fork `SIGSEGV` left `provider-usage-http.test.ts` pending; no case is treated as entered or completed there. Root exited 1 (Make 2), Docker retired normally with no OOM, and the report export was complete but accounting was incomplete. All six failed case identities and all six unreported identities passed on the earlier hosted `b464b245` run. This does not classify the common cause. All 187 revised Copilot cases and both component tests passed in this local Root attempt.

The native report shows **10,772/15,400 functions (69.94% by the native threshold message)**, eight short on incomplete evidence; all other numerical thresholds pass. The single missing owner was then selected separately on the same image: **6/6 test bodies passed**, with complete exports and the focused command still failing the original global thresholds. Its counters execute **35 functions that were zero in Root** at identical function spans. This is diagnostic only: [the checker](./receipts/local-root-compare.py.txt) neither merges reports nor supplies a green coverage gate. Do not retry the unchanged local full suite or change native settings to hide the failure. The next qualification is the independent Linux PR run on a maintainer push of the corrected candidate, with all thresholds and browser owners intact. **QA-01 remains PARTIAL.**
