# Pending follow-up above a live PTY in the reduced phone viewport — 2026-12-11

**Frozen test candidate:** `35fda625e6df6287787ca6ba936bc83321d130a6`; test image `sha256:ae7a5221de6daec967a44433bddb8de40d632ed9846fbc6f2e9d67db9b320eb3`. VIS-03, VIS-05, VIS-09, VIS-10 and QA-01 remain PARTIAL. The [preceding real PTY journey](../2026-12-11-dock-keyboard-native/README.md) covered an unsent draft without a model run or pending queue. All 140 Web asset paths and hashes [match `2d848829`](./receipts/web-manifest-comparison.txt); no product, snapshot, policy or budget change.

## Verification

- The existing emitted-Server phone conversation journeys use expressly trusted disposable workspaces, a held loopback model stream and real PTYs. They now reuse the controlled visual viewport fixture. After tapping Recall on one pending follow-up, the FR/light 320 × 640 viewport is reduced to 400 px and the EN/dark 390 × 844 viewport to 505 px, both with 16 px offset. The recalled draft retains its exact value and focus. The editor, Stop, Recall and Clear are fully inside the reduced viewport vertically and their centers are independently hit-testable. These are geometry checks, not activations of those actions under the reduced viewport.
- Restoring the viewport retains the same connected xterm and adds no agent/command write. The later Clear and targeted Stop keep the existing request sequence (enqueue POST, queue DELETE, exact Stop POST), draft, address, one upstream call and original running PTY ID. The test tears down the PTY explicitly. The [passing preflight](./receipts/probe.log) used only a test overlay on `2d848829`; it is not the frozen build.
- Frozen [build](./receipts/35fda625-build.exit), [typecheck](./receipts/35fda625-typecheck.exit), [five conversation cases](./receipts/35fda625-models.log), [24 mobile-keyboard cases](./receipts/35fda625-responsive.log), [50 keyboard/terminal source, HTTP and runtime cases](./receipts/35fda625-owners.exit), [13 terminal controls](./receipts/35fda625-controls.exit), [two PTY lifetime cases](./receipts/35fda625-native.exit) and [eight no-update visual controls](./receipts/35fda625-visual.exit) passed.

## Visual review

| Profile | Full viewport before Recall → reduced viewport after Recall |
| --- | --- |
| FR/light 320 × 640 | [Full](./captures/fr-light-320-full.png) → [reduced](./captures/fr-light-320-reduced.png). The queue stacks, with Clear below the follow-up. Stop and the focused draft paint above the covered terminal header; the title and checkout are truncated. |
| EN/dark 390 × 844 | [Full](./captures/en-dark-390-full.png) → [reduced](./captures/en-dark-390-reduced.png). The reply, pending follow-up and recalled draft remain distinct under the compact header. The dock is still mounted underneath Chat. |

These are different interaction states, not a pixel comparison. The screenshot includes layout-viewport pixels outside the controlled visual viewport; it is not a painted OS keyboard. Pinned Pi Web `0.21.0` [light](../2026-12-06/pi-web/captures/mobile-light-history.png) and [dark](../2026-12-06/pi-web/captures-remaining-profile/mobile-dark-history.png) place a compact editor below the transcript, with no matched pending queue or PTY in a reduced viewport. AiHarness retains separate Chat and terminal owners. Physical keyboard and touch, AT speech, actions activated during reduction, and multiple pending items are not qualified.

Freeze with pinned offline PlantUML, `make build-test IMAGE_TEST=ai-harness:v013-35fda625 PLANTUML_OFFLINE=1` and `make typecheck`. See [commands](./run.sh), [conversation config](./settled.config.ts) and [checksums](./SHA256SUMS).
