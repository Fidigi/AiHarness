# Settle one side run behind another live tab

PAR-03 remains **PARTIAL**. Test-only candidate `d95dd40c40dd22a24f8a03b9d69874fe640a2659` ([Docker image](./receipts/d95dd40c-image.txt)) adds the simultaneous side-run case not covered by [late history on A/B/A](../2026-12-11-late-side-history/README.md) or [parent and side Stop with the phone dock](../2026-12-11-visible-phone-side-dock/README.md). It uses the emitted Server/Web, a disposable workspace and two independently held replies from the existing synthetic loopback provider. Neither the provider nor a network intercept writes the UI state.

1. Start A, park its draft, select B and start B. Confirm distinct run IDs and that A is still streaming.
2. Release A while B remains selected. Wait for A's Server state to become completed. B keeps its own sent message, draft, focus and visible Stop, with none of A's completed reply in its transcript.
3. Select A: its exact saved reply and draft return, with no Stop. Select B: its original stream and draft return. Activate Stop on B and verify the POST names only B's run ID; A stays completed and the parent has no run. The two explicit Sends are the only dispatches, with one upstream call each. No tab selection creates a session or writes history.

| Chromium profile | B still streaming after A has completed | Return to A's settled reply |
| --- | --- | --- |
| FR/light 320×640, coarse tap | [PNG](./captures/fr-light-320-b-streaming.png) | [PNG](./captures/fr-light-320-a-settled.png) |
| EN/dark 1440×900, keyboard tab activation and Stop | [PNG](./captures/en-dark-1440-b-streaming.png) | [PNG](./captures/en-dark-1440-a-settled.png) |

Both profiles show the exact selected tab, focused draft and Stop for B, and the canonical reply with Send back for A. The parent stays beside the panel on desktop and behind it at 320 px. This does not qualify side unread badges/receipts, tool progress, side queue mutation, physical touch, assistive technology or broader Pi Web parity. The [pinned Pi Web side pane](../2026-12-06/pi-web/workflows/side-chat-draft-restoration-side-pane.png) is an adjacent draft comparison, not the simultaneous side-run scenario.

## Verification

The first [overlay](./receipts/probe.log) failed during fixture setup: side creation from an empty parent returned 409. With a saved parent message, the [second overlay](./receipts/probe-seeded.log) reached the UI but inherited Mock rather than the held loopback provider. The [corrected overlay](./receipts/probe-loopback.log) explicitly sets the synthetic provider/model on the parent fixture and passes both profiles. No product, deadline or assertion change was made to address these setup failures.

Freeze with `git archive` and `tar --touch`; copy the pinned offline PlantUML input and use `make build-test IMAGE_TEST=ai-harness:v013-d95dd40c PLANTUML_OFFLINE=1`, then `make typecheck` on the same archive. The [runner](./run.sh) uses an unexposed Docker bridge, one browser worker and zero retries. The [frozen build](./receipts/d95dd40c-build.log), [workspace/parity types](./receipts/d95dd40c-typecheck.log), [two focused cases](./receipts/d95dd40c-focused.log), [five native neighbors](./receipts/d95dd40c-neighbors.log), [14 owner checks](./receipts/d95dd40c-owners.log) and [eight unchanged visuals](./receipts/d95dd40c-visual.log) passed. The [140 emitted Web asset hashes](./receipts/web-manifest-comparison.txt) match `ebd30ed1`; [eager gzip](./receipts/d95dd40c-budget.log) is unchanged at 184,310 B / 184,320 B. [Checksums](./SHA256SUMS) bind captures and receipts.
