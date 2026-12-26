# Full-height phone dock: Clear with two follow-ups blocked by the eager bundle cap

**Retained candidate:** `878e11b12ef6a4127ac9f43f2d5e79812e7a32c7` (`sha256:ae58e9c52fc6d499b2d1339f8b9de34fa2f9cd1b9c5abc4ab65f32070acb173f`). VIS-03, VIS-04, VIS-05, VIS-09, VIS-10 and QA-01 remain PARTIAL. The [reduced viewport fix](../2026-12-11-dock-keyboard-clear-visible/README.md) is not evidence for the ordinary full-height phone dock.

## Reproduction

A test overlay on the retained image extends the existing native normal-delivery journey to FR/light and EN/dark 390 × 844 Chromium. The exact browser route, held loopback model, two queued follow-ups, third unsent draft and real PTY are unchanged. Before activating or scrolling to anything, the overlay checks Clear, both Recall controls, at least 64 CSS px of log height, and the still-focused draft above the dock. In both profiles the **first** check fails on Clear: see [exit 1](./receipts/red.exit) and [Playwright receipt](./receipts/red.log). Later assertions were not reached. [FR/light](./before/fr-light-390.png) and [EN/dark](./before/en-dark-390.png) show both labels above the unsent draft, but no visible Clear. The French capture exposes very little transcript; the English capture still shows the live line. Exact baseline log heights are not asserted by those failed commands.

Pinned Pi Web `0.21.0` [light](../2026-12-06/pi-web/captures/mobile-light-history.png) and [dark](../2026-12-06/pi-web/captures-remaining-profile/mobile-dark-history.png) show a bottom editor with substantially more reading space, but neither shows a comparable live dock plus pending queue. The native dock, run and queue remain independent.

## Blocker and disposition

| Frozen attempt | Change tested at build time | Eager gzip bytes / unchanged 184,320 B cap |
| --- | --- | ---: |
| `9d88d5cd` | Compact dock when any queue is pending at 361–420 px width and ≥800 px height; Clear beside multiple follow-ups | [184,325](./receipts/9d88d5cd-build.log) |
| `d777e49b` | Compact dock and adjacent Clear only with multiple follow-ups | [184,330](./receipts/d777e49b-build.log) |
| `240784b3` | Reuse the existing narrow dock rules on tall phones up to 420 px | [184,328](./receipts/240784b3-build.log) |

All three `make build-test` commands exit 2 with the Web budget failure; browser and typecheck gates were not run on those candidates. No after screenshots or budget exceptions. `f5b506e2` restores original source and test bytes (`git diff --exit-code abb0fd21 -- packages e2e`). The retained test-only normal completion still supports ordered delivery and final transcript reconciliation; it does not fix this initial layout. Immediate Clear visibility and a sufficiently tall readable log in this full-height 390 px dock remain open. No policy, threshold, trust or process change.

Reproduce the baseline failure by copying `e2e/conversation-live.spec.ts` from `9d88d5cd` and [the scope config](./settled.config.ts) into disposable `878e11b1`, then selecting `native dock queue delivery .*390` with one worker and zero retries. To reproduce any budget failure, use its archived checkout, pinned offline PlantUML, and `make build-test IMAGE_TEST=ai-harness:v013-<short-commit> PLANTUML_OFFLINE=1`. [Checksums](./SHA256SUMS).
