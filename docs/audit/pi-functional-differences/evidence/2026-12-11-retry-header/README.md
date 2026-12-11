# Keep retry diagnostics out of the conversation toolbar — 2026-12-11

**Frozen candidate:** `cc4a9dfdac6caf41eb56e41a6b8c5fe5c4c48590`, repository test image `sha256:952a190dfdb6b9758833e5bd692cef7dfddd7868709b2eb6ad41b920d3e9d252`. VIS-02, VIS-09, VIS-10 and QA-01 remain PARTIAL. The native main-chat retry banner is the single presentation of the diagnostic and attempt count. The normal toolbar phase status returns when the retry clears. The existing bounded scrollport, `role="status"`, phase-specific Stop and exact draft/run owners are unchanged. Side-chat status is not changed.

## Candidate-bound verification

- The [baseline](./receipts/red.exit) uses `f198690a`, which already made the diagnostic readable in its banner. All four strengthened profiles still find the same final marker in the toolbar DOM; on desktop the duplicate also forces Stop onto a second row. The [four candidate profiles](./receipts/cc4a9dfd-display.exit) verify the full diagnostic only in the banner, toolbar height no greater than before the retry, Tab from Stop and End to the exact final marker, and a hit-testable Stop. Clearing the retry restores the translated streaming phase and removes the banner. The exact draft remains visible and the mocked model is neither stopped nor dispatched again. The fifth case is the existing short-landscape neighbor.
- Frozen [build](./receipts/cc4a9dfd-build.exit) and [typecheck](./receipts/cc4a9dfd-typecheck.exit) retain the existing limits. Nine [provider-turn/composer source checks](./receipts/cc4a9dfd-owners.exit), two [intercepted browser neighbors](./receipts/cc4a9dfd-neighbors.exit) and eight [no-update agent-controls cases](./receipts/cc4a9dfd-visual.exit) pass. This last result is within the existing visual thresholds, not a byte-identical desktop short-retry claim. Two [native loopback cases](./receipts/cc4a9dfd-native.exit) separately retain retry reconnect, draft, existing Server retry defaults and one successful reply. No external service or account was used.

## Visual review

| Profile | Before → after | Observed composition |
| --- | --- | --- |
| EN/light 1440 × 900 | [before](./before/en-1440-light.png) → [after](./after/en-1440-light.png) | Stop, title, checkout and navigation return to one row; the first message moves up about 170 px in this long-diagnostic fixture. |
| FR/dark 1440 × 900 | [before](./before/fr-1440-dark.png) → [after](./after/fr-1440-dark.png) | The longer French header also returns to one row; the first message moves up about 185 px without shrinking the warning. |
| FR/light 320 × 844 | [before](./before/fr-320-light.png) → [after](./after/fr-320-light.png) | Exact decoded match. The toolbar already hid the redundant phase text visually. |
| EN/dark 390 × 844 | [before](./before/en-390-dark.png) → [after](./after/en-390-dark.png) | Exact decoded match, including the warning and draft. |

See the [decoded comparison](./receipts/decoded-comparison.txt). Pinned Pi Web `0.21.0` has a quieter single-row toolbar in its [desktop-light history](../2026-12-06/pi-web/captures/desktop-light-history.png); its [mobile-dark history](../2026-12-06/pi-web/captures-remaining-profile/mobile-dark-history.png) also keeps the shell compact. Neither is a matching active retry state. AiHarness keeps a visible warning band rather than hiding diagnostics behind the toolbar. Its attempt label can still wrap; simultaneous retry with the reduced visual viewport, physical keyboard/touch, screen reader announcements and whole-product qualification remain outside this slice.

Replay the exact archive with pinned offline PlantUML, `make build-test IMAGE_TEST=ai-harness:v013-cc4a9dfd PLANTUML_OFFLINE=1` and `make typecheck`. Copy [the browser config](./notice-touch.config.ts) and [native config](./settled.config.ts) to `e2e/` inside disposable containers. See [validation commands](./run.sh) and [checksums](./SHA256SUMS).
