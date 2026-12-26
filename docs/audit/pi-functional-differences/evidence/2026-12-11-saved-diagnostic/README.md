# Keep saved reply diagnostics readable without filling the transcript — 2026-12-11

**Frozen candidate:** `2c96fa23a19cd0ea2ef9eb1419929eb0fa48589a`, repository test image `sha256:db16242576fd1e289afb93c0eddea79f9f5e764998e441c06ea7ec259f63aa8b`. VIS-04, VIS-09, VIS-10 and QA-01 remain PARTIAL. The native main transcript keeps the literal persisted `outputError` as a note under its own partial reply. Its scrollport shares the existing 4.5 rem diagnostic height limit and is keyboard-focusable. The reply, note role, text, stored journal and draft ownership are unchanged. This does not change the separate output-limit warning or add a new retry action.

## Candidate-bound verification

- The [baseline](./receipts/red.exit) uses `789c7bd6`. The captured saved note measures 1,462.78 px at FR 320, 1,228.78 px at EN 390 and 508.78 px on both desktops. The [candidate](./receipts/2c96fa23-display.exit) keeps the saved reply visible and the note bounded on all four profiles. After focusing the note, End reaches its own scrollport bottom; a text-range check verifies the literal final marker is visible. The exact diagnostic is still in the note, the draft stays in view, the chat address stays exact, and no model or command is dispatched. Four additional retry profiles in the same lane retain the existing retry banner behavior.
- Frozen build/typecheck, nine [source checks](./receipts/2c96fa23-owners.exit) and two [intercepted neighbors](./receipts/2c96fa23-neighbors.exit) pass. Earlier builds [184,329 B](./receipts/2f63d505-build.exit), [184,333 B](./receipts/cede27c7-build.exit) and [184,324 B](./receipts/ffdb3dcd-build.exit) exceeded the unchanged 184,320 B eager budget. The final candidate reuses the bounded diagnostic rule and consolidated reply-note styling. The first [visual invocation](./receipts/2c96fa23-visual.exit) exited 139. The [same-image replay](./receipts/2c96fa23-visual-replay.exit) passes all 16 metadata and agent-controls cases without updating references.
- Six [real Server neighbors](./receipts/2c96fa23-native.exit) separately cover partial errors across reconnect/reload and later side output, and four light/dark rich-reader profiles. These use disposable journals and loopback transport. The synthetic long-diagnostic geometry and real persistence evidence are distinct.

## Visual review

| Profile | Before → after | Observed composition |
| --- | --- | --- |
| FR/light 320 × 844 | [before](./before/fr-320-light.png) → [after](./after/fr-320-light.png) | The partial reply is visible above a compact note instead of being offscreen above a long error block. |
| EN/dark 390 × 844 | [before](./before/en-390-dark.png) → [after](./after/en-390-dark.png) | The warning stays separate from the answer and footer; the draft remains visible. |
| EN/light 1440 × 900 | [before](./before/en-1440-light.png) → [after](./after/en-1440-light.png) | More than 430 px of vertical transcript space returns. The existing message footer is directly below the note again. |
| FR/dark 1440 × 900 | [before](./before/fr-1440-dark.png) → [after](./after/fr-1440-dark.png) | The note retains its error surface and localized fixture text without filling the reading column vertically. |

See the [decoded comparison](./receipts/decoded-comparison.txt). Pinned Pi Web `0.21.0` has a quieter unbroken reply and terse metadata in its [mobile-dark history](../2026-12-06/pi-web/captures-remaining-profile/mobile-dark-history.png) and [desktop-light history](../2026-12-06/pi-web/captures/desktop-light-history.png); these are unmatched healthy examples, not saved error evidence. AiHarness keeps the partial answer distinct from the bounded diagnostic. Overlay scrollbars may not be visible until interaction and the bottom edge can cut a line while scrolling; this is not physical touch, mobile AT or whole-product qualification.

Replay the exact archive with pinned offline PlantUML, `make build-test IMAGE_TEST=ai-harness:v013-2c96fa23 PLANTUML_OFFLINE=1` and `make typecheck`. Copy [the browser config](./notice-touch.config.ts) and [native config](./settled.config.ts) to `e2e/` inside disposable containers. See [validation commands](./run.sh) and [checksums](./SHA256SUMS).
