# QA-01 — first ordinary 4+6 pull-request qualification

**2026-12-25.** The maintainer pushed `68921721a231326b2a4093b14dd3f144f4bf890c`. [PR #8 CI attempt 1](https://github.com/Fidigi/AiHarness/actions/runs/51739990178) ran 06:30:42–07:21:26 UTC and ended **failed**. The actual checkout `d8529448ce488c891fc27c422bc528f927feab84` matches the head tree `48c44f05b052b6191d2de104dd3afdcd036b660a` in all 14 checkout logs. Four unit and six browser jobs use the ordinary required gate, not a comparison dispatch. PlantUML, production, TypeScript and architecture passed. Eleven report archives were digest-verified, along with the exact native logs. The original local observer made three complete read-only observations and stopped before the fourth; a later terminal-only collector on the same attempt retained the [terminal reconciliation](./receipts/hosted-review.txt). The observation gap is not a CI failure. [Receipt hashes](./SHA256SUMS). Raw workspace: `/tmp/aih-qa01-68921721.LEhcRJ/`. No rerun or new dispatch.

## Six browser partitions and original admission limit

| Partition | Standard | Other owners |
|---|---:|---|
| 1 | 211/211 | — |
| 2 | 208/209 | Title 3/3, Demo 8/8 |
| 3 | 208/208 | — |
| 4 | 209/209 | Locale 11/11, Pane 19/19 |
| 5 | 209/209 | Interactions 70/70, Workspace 17/17, Linked 45/45 |
| 6 | — | Progress 37/37 |

**1,255 passed, one failed.** All 13 native JSON and HTML reports exported, with complete accounting and zero retries. The first job finished before the unchanged 70-minute step deadline; its 211 Standard cases took 43m19.55s. All 422 first-shard callbacks match the native JSON exactly, with no truncation. Job 6 ran only Progress. This establishes current routing and a complete browser disposition, not a controlled workflow speedup. It does not erase the [earlier first-shard timeout](../2026-12-25-qa01-ci/README.md#browser-and-first-standard-shard).

The sole browser failure is `83a872871e75b357f392-b8f31a120f47a9ad078b` (`keyboard-responsive.spec.ts`, EN 1440 history paging). The earlier-history button never entered the viewport before clicking (`ratio 0`, existing 5s limit). The retained trace records a wheel command of −9,622 and snapshots of the nonvirtual log moving from scrollTop 8,323 to 8,929 instead of reaching the top. It shows no earlier-history fetch. This is a startup reading-position failure before the paging action, not an observed duplicate page, focus/draft loss, or incorrect return-to-tail. The [bounded incident receipt](./receipts/incidents.txt) retains the trace hash, assertion and timeline.

## Four unit partitions and coverage

**12,947 passed, one failed, no unreported cases across 710 modules.** All four exports are complete. Both formerly timed-out installed cases pass (`989839312_0_379`, `989839312_0_396`), as do the two split CLI trust cases. All 532 prior local Parity identities pass as part of these hosted unit results, not a separate `make test-parity` invocation. See the [outcome comparison](./receipts/hosted-follow-up.txt).

The unit failure is `1089057090_0_28` (`web-server.test.ts`, Git worktree API). After the shell status became `completed`, the attempted dirty removal returned **409 `worktree-occupied`**, not **409 `force-required`**. The response protects the checkout while work retires; the test was asserting the post-retirement result too early. The [incident receipt](./receipts/incidents.txt) preserves the exact hosted assertion difference.

The merge retains **10,803/15,400 functions (70.14%, threshold 70%)** with valid counters across 609 sources. Statements 71.78%, branches 67.71% and lines 76.10% also meet their numerical thresholds. The merge is still **diagnostic**, native and final exit 1, because the unit producer failed. Do not mark the gate or QA-01 green from percentages or assemble passing results from different attempts.

## Local follow-up of the two test boundaries

- **Worktree:** a disposable 900ms delay in command journal publication reproduces `worktree-occupied` after `completed` on the original test. The changed [HTTP owner](../../../../../packages/server/src/web-server.test.ts) checks for the exact `409 force-required` response after lease settlement, using the existing polling assertion pattern and preserving the explicit forced removal, occupied, locked and no-force checks. With the same control it passes. Without the control, the full HTTP owner passes **43/43**; the selected covered body passes and exports, while the unchanged global coverage thresholds fail the one-case selection. No production API or lease policy changed.
- **History paging:** the held Markdown control measures 524px from the bottom before the original gesture versus 0px with a settled starting position. Both executions pass; this does not reproduce the original lost gesture. In a separate no-hold contrast, requiring final render and settled tail *after* hovering failed in all four profiles (423–625px remaining). Requiring both *before* targeting the log passed all four. An extra proposed product-side restoration lease passed only three of four and was discarded. The final [browser change](../../../../../e2e/keyboard-responsive.spec.ts) changes test ordering only. It retains the actual wheel and the single read, URL, draft and bottom-return assertions, with no delay injection or timeout increase.

The [local terminal receipts](./receipts/local-follow-up.txt) preserve every attempt. On the final frozen inputs, Docker types pass, all 151 emitted Web files match the previous qualified image, and all **eight** paging and selection cases pass. The same nine-case command remains **failed** after a distinct browser worker `SIGSEGV` on the adjacent virtualized restoration case; a separate selection of that case passes. No inferred pre-crash body entry, green aggregate or unchanged full retry. The combined HTTP fixture bytes are identical across the compared local candidates. Both corrections are test-only and await a new maintainer-pushed hosted gate. **QA-01 remains PARTIAL.**
