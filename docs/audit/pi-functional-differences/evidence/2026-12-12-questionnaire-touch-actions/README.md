# Reach native questionnaire actions on a coarse pointer

VIS-10 and EXT-01 remain **PARTIAL**. Candidate `8d479d93ded4eb0f40ab9d0fa37c137b8bdd751d` ([image ID](./receipts/8d479d93-image.txt)) changes only the lazy interaction-dialog stylesheet for coarse pointers. The footer buttons now have a minimum inline and block size of 44 CSS px. Field controls, submit/cancel semantics, keyboard focus and the extension's authority are unchanged.

The [test overlay](./baseline.patch) on `38b0cb65` finds 19 px targets on both phones ([two failures, two passing desktop controls](./receipts/baseline.log)). The frozen [native questionnaire](../2026-12-12-native-tool-questionnaire/README.md) test now checks the full viewport bounds of Cancel and Submit, at least 44 px on both axes, and hit ownership two CSS px from their bottom edge. A real emulated tap at that point on Submit sends exactly one response to the original request ID. The tool result and next provider request contain the exact same answer; the unsent draft and route survive. Desktop still submits by Enter. Cancel geometry is tested here; this is not a new native cancel journey.

| Chromium profile | Before | Verified form |
| --- | --- | --- |
| FR/light 320×640 | [PNG](./before/fr-light-320.png) | [PNG](./captures/fr-light-320.png) |
| EN/dark 390×844 | [PNG](./before/en-dark-390.png) | [PNG](./captures/en-dark-390.png) |
| EN/light and FR/dark desktop, 1440×900 | — | [EN](./captures/en-light-1440.png), [FR](./captures/fr-dark-1440.png) |

The reviewed captures show the taller buttons without covering the focused note. Host action labels are localized; the fixture-authored form title and fields remain English. Playwright's emulated coarse pointer and tap are not a physical touchscreen or OS keyboard check. No inline guest card, package-author entry point, screen-reader qualification or new Pi Web equivalence claim.

## Verification

The first [physical-axis variant](./receipts/ffe83b70-build.log) failed the unchanged eager cap at 184,325 B. The logical-axis candidate [builds](./receipts/8d479d93-build.log) at [184,318 / 184,320 B eager gzip](./receipts/8d479d93-budget.log). [Four focused native cases](./receipts/8d479d93-focused.log), [four native neighbors](./receipts/8d479d93-neighbors.log), [44 Core/HTTP owner checks](./receipts/8d479d93-owners.log) and [three production-asset cases](./receipts/8d479d93-assets.log) passed. The asset cases independently show no idle dialog assets, one on-demand stylesheet, and unchanged coarse-focus and delayed-CSS cancellation behavior.

The [first visuals](./receipts/8d479d93-visual.log) retain a worker `SIGBUS` on tablet light; a [separate same-image invocation](./receipts/8d479d93-visual-replay.log) passes six with no snapshot change. The [first typecheck](./receipts/8d479d93-typecheck.log) retains a Web TypeScript `SIGSEGV`; the [same-archive typecheck](./receipts/8d479d93-typecheck-replay.log) passes. Rebuild from `git archive` and the pinned offline PlantUML input with `make build-test IMAGE_TEST=ai-harness:v013-8d479d93 PLANTUML_OFFLINE=1`; use `make typecheck` on the same archive. The [runner](./run.sh) uses an unexposed Docker bridge, one browser worker and zero retries. The asset command uses `e2e/interaction-asset-load.config.ts` and `-g 'production JS/CSS stay absent|coarse form mounts|delayed CSS is real'`. [Checksums](./SHA256SUMS) bind captures and receipts.
