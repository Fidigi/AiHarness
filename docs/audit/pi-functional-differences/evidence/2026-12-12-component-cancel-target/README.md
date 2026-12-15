# Verify the installed component's own Cancel control

**Bounded VIS-10 / EXT-01 evidence.** The installed component test previously clicked Cancel and checked that the command settled and the dialog disappeared. It did not bind the exact cancellation request, the coarse-pointer target, or the parent draft and focus. This test-only lot qualifies the existing control, not a change to component admission, keyboard forwarding, or focus policy.

## Exact boundary

The existing native package opens an idle command component over an unsent Unicode draft. A page reload restores the same component, and the existing explicit resize changes the frame to 100 columns. The replay verifies two presentations:

| Profile | Cancel target | Returned draft |
|---|---|---|
| EN dark 1440×900, desktop keyboard | [Focused Cancel](./captures/en-dark-1440-target.png) | [Composer focus](./captures/en-dark-1440-return.png) |
| FR light 390×844, coarse-pointer emulation | [Touchable Annuler](./captures/fr-light-390-target.png) | [No unsolicited editor focus](./captures/fr-light-390-return.png) |

On desktop, focus the named Cancel button and activate it with Enter. On the phone profile, assert the whole button is visible and at least 44×44 CSS px, hit-test two CSS px above its bottom edge, then dispatch a Chromium touch at that exact point. The browser POST addresses only the owned component and sends exactly its post-resize revision plus `cancelled: true`, with no input keys. The command returns its exact cancelled result and drops the dialog. The parent address and draft survive. Desktop restores the editor focus; the coarse-pointer case leaves it inactive until explicitly clicked. The reviewed FR capture still shows the component keyboard focused before tapping because touch is emulated only for the cancellation step. The EN frame shows focus on Cancel. Both returned captures show the draft and the network-none fixture's offline banner despite working loopback requests. The existing final trace and session assertions still bind disposals, key counts, no model dispatch, and an empty journal. Desktop activation is not a full Tab-order claim. Chromium touch does not establish a physical-device, actual OS keyboard, or AT-speech result.

## Candidate verification

`bc8218fe0279e7bbd3ca6da9046f02c9d086e108`, `ai-harness:v013-bc8218fe`, [image ID](./receipts/image.txt). Extract `git archive bc8218fe` with `tar --touch`; stage the pinned offline PlantUML JAR and run `make typecheck IMAGE_TYPECHECK=ai-harness:v013-bc8218fe PLANTUML_OFFLINE=1`. All [140 Web dist path/hash pairs](./receipts/web-assets.txt) match `23cfeab8`; no product assets, budget or visual reference changed.

The first [two-case overlay](./receipts/overlay.log.gz) on `23cfeab8` copies only the spec and historical emitted-host config before startup, with `-g 'real native headless component package'` and list reporting. EN passes. FR reaches the successful edge cancellation and exact draft check, then fails the incorrect expectation that the composer must automatically take focus. The existing coarse-pointer focus owner avoids unsolicited editable focus when the user has not chosen to type into the modal. The frozen test verifies that distinct policy rather than changing the dialog.

The [existing runner](../2026-12-12-settings-reload-rejection/run.sh) selects the complete `interaction-live-boundary.spec.ts` on the emitted Server, one worker, zero retries and private loopback. Frozen build and types pass; [Playwright](./receipts/browser-report.json.gz) has six expected, zero unexpected, flaky or skipped cases. The owner command separately passes 36 source HTTP, 17 Core component and seven Web locale cases. No new CLI result.

No criterion status changes. The additional Cancel evidence does not qualify every component surface, extension isolation, or the combined acceptance matrix.
