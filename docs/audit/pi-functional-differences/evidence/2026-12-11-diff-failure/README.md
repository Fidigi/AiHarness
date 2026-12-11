# Report a failed diff separately from diff content — 2026-12-11

**Frozen candidate:** `05c79b82827377f2ed2ebb3624fc7c825b54c458`; test image `sha256:187fd7d03943be90d933e86cf517d61af6ebec698c773935325b1fec6fa4d653`. VIS-05, VIS-10 and QA-01 remain PARTIAL. The native reader distinguishes a failed explicit diff GET from empty, binary and textual results. The lazy reader dictionary provides a localized inline alert instead of painting a transport error as source. The existing Diff control is the explicit retry; there is no new retry request or policy. The existing successful watcher refresh clears the local failure, while watcher failure behavior and checkout/read guards are unchanged.

## Verification

- On [baseline `483beb6b`](./receipts/red.exit), three profiles show the synthetic error as plain diff text without an alert. The EN 390 worker exited with `SIGSEGV`; the [separate baseline run](./receipts/red-en390.exit) establishes the same missing-alert failure in that profile. All [eight candidate display cases](./receipts/05c79b82-display.exit) pass. Four cases check a synthetic 503 for exact `notes.txt` and `/workspace`, localized alert, no transport text or empty diff masquerading as success, Source still available, and recovery via the existing Diff control. The separate four empty-diff cases keep their original result. URL, file tab and draft stay exact; no model or command POST is introduced.
- Frozen [build](./receipts/05c79b82-build.exit), [typecheck](./receipts/05c79b82-typecheck.exit), [15 source/HTTP cases](./receipts/05c79b82-owners.exit), [12 reader neighbors](./receipts/05c79b82-neighbors.exit), [16 no-update controls](./receipts/05c79b82-visual.exit) and [four real Server previews](./receipts/05c79b82-native.exit) run separately. The preview cases cover adjacent real file paths including a nonempty Git diff. The synthetic 503 and its UI recovery use intercepted data; native failure, binary-diff geometry, watcher recovery and screen-reader announcement are not directly measured. No references were updated.

## Visual review

| Profile | Before → after | Composition |
| --- | --- | --- |
| FR/light 320 × 844 | [before](./before/fr-320-light.png) → [after](./after/fr-320-light.png) | Three readable lines replace the raw monospace diagnostic below the existing Diff mode; file header and footer do not move. |
| EN/dark 390 × 844 | [before](./before/en-390-dark.png) → [after](./after/en-390-dark.png) | One line names the failure and retry action without adding a separate button or bottom bar. |
| EN/light 1440 × 900 | [before](./before/en-1440-light.png) → [after](./after/en-1440-light.png) | The alert stays in the right reader. The chat, draft and navigation column remain separate. |
| FR/dark 1440 × 900 | [before](./before/fr-1440-dark.png) → [after](./after/fr-1440-dark.png) | The retry instruction wraps onto a second line inside the reader without shifting the header, mode selector or footer. |

The [decoded comparison](./receipts/decoded-comparison.txt) bounds changes to the status region. Pinned Pi Web `0.21.0` [dark desktop Files](../2026-12-06/pi-web/captures/desktop-dark-files.png) and [dark phone Files](../2026-12-06/pi-web/captures-remaining-profile/mobile-dark-files.png) show unmatched healthy Markdown previews. Pi's compact header keeps its document near the top and the explorer out of the phone reading view. AiHarness retains separate controls and the stacked explorer, with the local failure immediately below the selected mode rather than an overlay on the document or draft. No Pi failed-diff or whole-product equivalence is inferred.

Replay the exact archive with pinned offline PlantUML, `make build-test IMAGE_TEST=ai-harness:v013-05c79b82 PLANTUML_OFFLINE=1` and `make typecheck`. See [commands](./run.sh), [display config](./written-files.config.ts), [native config](./reader-controls.config.ts) and [checksums](./SHA256SUMS). To obtain the red, copy the candidate `e2e/files.spec.ts` into a disposable `483beb6b` container and select `reports and explicitly retries a failed diff` with one worker and zero retries.
