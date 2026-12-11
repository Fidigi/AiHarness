# Read long retry diagnostics in the main transcript — 2026-12-11

**Frozen candidate:** `f198690a136ddebcdd1341fb65ba47a524951462`, repository test image `sha256:20a4aa0bd244d0a78efabfe4ee153877541eccdedcc5157caa408d762702f511`. VIS-09, VIS-10 and QA-01 remain PARTIAL. The existing main-chat retry live region keeps the same attempt label and literal diagnostic. Its detail now wraps in a scrollport capped at 4.5 rem and can receive keyboard focus while the notice is present. It does not open a dialog or change retry policy, Stop, queue, draft or notification ownership.

## Candidate-bound verification

- The [baseline](./receipts/red.exit) uses `c1069c83` with a synthetic long diagnostic. In all four profiles the detail is present in the DOM but extends beyond its visible width; the banner shows just an ellipsis. The [four localized candidate checks](./receipts/f198690a-display.exit) verify no horizontal overflow in the diagnostic and a banner under 96 CSS px; Tab from Stop reaches the scrollport, End scrolls it to the bottom, and a range check confirms the literal final marker is within the visible scrollport. The draft stays exact and in view and Stop remains hit-testable. The original held run is not stopped or duplicated. The fifth case is the short-landscape attached-editor neighbor, not a simultaneous short-landscape retry test.
- Frozen [build](./receipts/f198690a-build.exit) and [typecheck](./receipts/f198690a-typecheck.exit) pass. Earlier builds [184,327 B](./receipts/d669c10f-build.exit) and [184,333 B](./receipts/2032c6bc-build.exit) fail the unchanged 184,320 B eager gzip cap; the final projection reuses the same retry snapshot. Nine [provider-turn/composer source checks](./receipts/f198690a-owners.exit) and two [intercepted browser neighbors](./receipts/f198690a-neighbors.exit) pass. The [eight agent-controls cases](./receipts/f198690a-visual.exit) retain the short-retry layout with no golden updates. Two [native loopback cases](./receipts/f198690a-native.exit) exercise retry reconnect and the Server's existing three-retry default with exactly one successful reply. No external account or service is used.

## Visual review

| Profile | Before → after | Observed composition |
| --- | --- | --- |
| FR/light 320 × 844 | [before](./before/fr-320-light.png) → [after](./after/fr-320-light.png) | The truncated opening phrase becomes the beginning of a wrapped diagnostic. The notice grows roughly 44 px down into the reading area, not over Stop or the editor. |
| EN/dark 390 × 844 | [before](./before/en-390-dark.png) → [after](./after/en-390-dark.png) | The text gains multiple readable lines; the attempt count still wraps in a narrow left strip. |
| EN/light 1440 × 900 | [before](./before/en-1440-light.png) → [after](./after/en-1440-light.png) | The warning band now supports end-to-end keyboard reading; the pre-existing duplicate green toolbar status still makes the desktop header tall. |
| FR/dark 1440 × 900 | [before](./before/fr-1440-dark.png) → [after](./after/fr-1440-dark.png) | The same bounded band and literal text in a localized shell; repeated detail in the header remains a separate density problem. |

Pinned Pi Web `0.21.0` has a much quieter [desktop-light](../2026-12-06/pi-web/captures/desktop-light-history.png) and [mobile-dark](../2026-12-06/pi-web/captures-remaining-profile/mobile-dark-history.png) reading shell, without a corresponding active retry diagnostic. This slice favors complete access to the existing warning over an ellipsis, not a claim of visual equivalence. The unbounded duplicate phase text, simultaneous keyboard/offline retry layout, physical keyboard/touch and mobile AT remain unqualified. Whole-product QA-01 is separate.

Replay the exact archive with pinned offline PlantUML, `make build-test IMAGE_TEST=ai-harness:v013-f198690a PLANTUML_OFFLINE=1` and `make typecheck`. Copy [the browser config](./notice-touch.config.ts) and [native config](./settled.config.ts) to `e2e/` inside disposable containers. See [validation commands](./run.sh) and [checksums](./SHA256SUMS).
