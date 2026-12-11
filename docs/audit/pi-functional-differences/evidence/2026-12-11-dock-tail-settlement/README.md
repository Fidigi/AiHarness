# Tap Return after the docked phone transcript finishes scrolling

**Frozen test candidate:** `7e869623e49bc87af8239999768b4540620b6daa`; test image `sha256:72e233df6fd574364eafbbf1a666e18ad523d6d22092511527b7f122df518ac9`. VIS-04, VIS-05, VIS-09, VIS-10 and QA-01 remain PARTIAL. The [previous candidate's FR/320 conversation](../2026-12-11-dock-latest-file-link/receipts/3d426efa-models.log) remained non-green: after the tap, Return was still mounted. A [bounded trace extract](./receipts/previous-tap-trace.txt) shows Playwright found a visible and stable 44 × 44 px button and sent the tap at its center. It does not show whether a DOM click reached the handler or establish that a fling caused the failure.

## Verification

- `e2e/conversation-live.spec.ts` now observes the transcript's native `scrollend` event before treating the CDP swipe and the subsequent Return tap as separate actions. The test still requires actual scroll movement. No fixed sleep, extra tap, changed timeout, scroll policy, test budget or golden. [All 140 emitted Web paths and SHA-256 digests](./receipts/web-manifest-comparison.txt) match `3d426efa`.
- The FR/light 320 × 640 journey still taps Return once, asserts it leaves the DOM and reaches the exact tail within 1 CSS px, and requires the live reply and Copy to be fully in view. It still checks the exact clipboard/refusal feedback and the exact later queue and targeted Stop writes over the same native PTY. No write results from Return. The emitted Server uses a held loopback model and disposable workspace.
- The [retained-image probe](./receipts/probe.log) passed. Frozen [build within unchanged budget](./receipts/7e869623-build.log), [typecheck](./receipts/7e869623-typecheck.exit), [five conversations](./receipts/7e869623-models.log), [two native PTY lifetimes](./receipts/7e869623-native.exit), [nine selected Files asset cases](./receipts/7e869623-assets.exit), [67 owner checks](./receipts/7e869623-owners.exit), [13 terminal controls](./receipts/7e869623-controls.exit) and [eight no-update visual controls](./receipts/7e869623-visual.exit) passed. These are new passes on the bounded post-settlement sequence, not a retroactive pass for `3d426efa` or a diagnosis of in-flight touch handling.

## Visual review

| Profile | Native captures | Finding |
| --- | --- | --- |
| FR/light 320 × 640 | [After swipe settles](./captures/fr-light-320-swipe.png) → [after Return](./captures/fr-light-320-return.png) | The inline arrow leaves its row and the held reply plus Copy become visible. The queued follow-up, direct Stop and terminal remain separate. |
| EN/dark 390 × 844 | [Reading neighbor](./captures/en-dark-390-tail.png) | The live line remains above the queue and dock. This existing case uses reader-local scripted scrolling, not the new native settlement oracle. |
| Desktop | [FR/light 1060](./captures/fr-light-1060-desktop.png), [EN/dark 1440](./captures/en-dark-1440-desktop.png) | The held reply, ready file and terminal retain distinct regions. These are independent desktop wheel/reading controls. |

Pinned Pi Web `0.21.0` [phone light](../2026-12-06/pi-web/captures/mobile-light-history.png), [phone dark](../2026-12-06/pi-web/captures-remaining-profile/mobile-dark-history.png) and [desktop with Files](../2026-12-06/pi-web/captures/desktop-dark-files.png) show an uninterrupted reading area above a compact editor, not a matched pending queue over a real dock. No physical touch, speech, long/virtualized reply or tap-during-fling qualification.

Build from the frozen archive with pinned offline PlantUML, `make build-test IMAGE_TEST=ai-harness:v013-7e869623 PLANTUML_OFFLINE=1` and `make typecheck`. See [commands](./run.sh), [conversation config](./settled.config.ts) and [checksums](./SHA256SUMS).
