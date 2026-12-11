# Two ordered follow-ups above a live PTY in the reduced phone viewport — 2026-12-11

**Frozen test candidate:** `a2d30b0d76d65c9b419abc5bcbf41ffd7dee73e1`; test image `sha256:5396b2a3d93d9bd5aa90ff3a016ad16353fa11198d5abe29f3c6582491add07f`. VIS-03, VIS-05, VIS-09, VIS-10 and QA-01 remain PARTIAL. The [preceding journey](../2026-12-11-dock-keyboard-actions/README.md) verified Clear and model Stop with a single item. This is a test-only extension to `e2e/conversation-live.spec.ts`; [all 140 emitted Web paths and hashes](./receipts/web-manifest-comparison.txt) match `996fecb0`.

## Verification

- The browser enqueues two distinct follow-ups on the same held model run in a disposable workspace. The emitted Server snapshot gives their exact order. Tapping the second Recall and then the first restores each exact string and leaves the two-item snapshot unchanged; the first draft is focused as the viewport shrinks.
- At FR/light 320 × 640 reduced to 400 px and EN/dark 390 × 844 reduced to 505 px (both offset 16 px), the draft, both Recall controls and Stop are within the reduced viewport vertically and pass center hit tests. Clear is below the visible queue slice. Explicit test focus brings it fully into view, and Enter clears both items without stopping the model. This does not prove a specific Tab sequence, discovery by touch alone, or that the keyboard remains open as Clear receives focus.
- Refocusing the draft restores the reduced layout before the targeted Stop tap. The exact write sequence is two queue POSTs, one queue DELETE and one Stop POST for the original run ID. One loopback model call, the recalled draft, chat address and original running PTY ID and connected xterm survive; the fixture explicitly deletes only its own PTY in teardown. Queue draining on normal completion is not tested.
- Frozen [build](./receipts/a2d30b0d-build.exit), [typecheck](./receipts/a2d30b0d-typecheck.exit), [five conversations](./receipts/a2d30b0d-models.log), [24 mobile-keyboard cases](./receipts/a2d30b0d-responsive.log), [50 source/HTTP/runtime cases](./receipts/a2d30b0d-owners.exit), [13 terminal controls](./receipts/a2d30b0d-controls.exit), [two PTY lifetime cases](./receipts/a2d30b0d-native.exit) and [eight no-update visual controls](./receipts/a2d30b0d-visual.exit) passed. The [earlier test overlay](./receipts/probe.log) did not yet activate the second Recall and is not frozen evidence.

## Visual review

| Profile | One-item reference → two items → cleared |
| --- | --- |
| FR/light 320 × 640 | [Previous](../2026-12-11-dock-keyboard-queue/captures/fr-light-320-reduced.png) → [two](./captures/fr-light-320-pending.png) → [cleared](./captures/fr-light-320-cleared.png). Both exact labels and Stop fit, but the additional row displaces Clear below the visible queue slice. |
| EN/dark 390 × 844 | [Previous](../2026-12-11-dock-keyboard-queue/captures/en-dark-390-reduced.png) → [two](./captures/en-dark-390-pending.png) → [cleared](./captures/en-dark-390-cleared.png). The two follow-ups remain separate from the editor, and Clear likewise is not immediately visible. |

These are different interaction states, not a pixel comparison. Pinned Pi Web `0.21.0` [light](../2026-12-06/pi-web/captures/mobile-light-history.png) and [dark](../2026-12-06/pi-web/captures-remaining-profile/mobile-dark-history.png) give the compact editor a separate row below the transcript. The [desktop held-response workflow](../2026-12-06/pi-web/workflows/parallel-runs-targeted-stop-both-running.png) separates Steer, Follow-up and Stop; none of those views matches this pending queue with a PTY and reduced viewport. The screenshots do not simulate OS keyboard paint. Immediate Clear discoverability, physical keyboard and touch, AT speech and whole-product qualification remain open.

Freeze with pinned offline PlantUML, `make build-test IMAGE_TEST=ai-harness:v013-a2d30b0d PLANTUML_OFFLINE=1` and `make typecheck`. See [commands](./run.sh), [conversation config](./settled.config.ts) and [checksums](./SHA256SUMS).
