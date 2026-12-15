# Reachable attachment removal in the main composer — 2026-12-11

**Frozen candidate:** `e2096d358e1c5d906ee2077ca4cdf29684ef8cc3`, repository test image `sha256:b62d9bb774a2ac0cd32c42dce7eceb323e73affb93da097f31b61513579aec97`. VIS-03, VIS-09, VIS-10 and QA-01 remain PARTIAL. The native, named removal button is at least 44 × 44 CSS px for coarse pointers. Aligning the badge to the thumbnail corner keeps it inside the preview scrollport instead of partly above or beyond the row. The same compact fine-pointer button moves 4 px inward, without changing the preview size or editor. No JS, draft storage, attachment limit, warnings or admission change. `ChatView` still removes only the clicked attachment ID from the selected session.

## Candidate-bound verification

- The [baseline](./receipts/red.exit) measures 36 px on both phone profiles. The [candidate](./receipts/e2096d35-display.exit) scrolls a row of five distinct synthetic images to `résumé.svg`, checks that the 44 px native button is fully in view, and taps 2 px inside the hit area. Both phones and both keyboard-operated desktops retain the other four names in order and the exact unsent text. No request dispatches a model or command. The nine responsive cases also exercise warning dismissal and direct Stop.
- Frozen build/typecheck, 49 source owner checks, two [intercepted image cases](./receipts/e2096d35-portal.exit), eight [no-update agent-controls cases](./receipts/e2096d35-visual.exit) and two [real Server cases](./receipts/e2096d35-native.exit) pass. The latter use disposable Git and loopback transport and retain the same PNG and independent draft in explicit checkout handoff/reopen, alongside targeted Stop. They are neighboring ownership checks, not a second touch test. No golden was changed.
- Three earlier frozen builds [184,335](./receipts/e89bdf59-build.exit), [184,330](./receipts/05f47562-build.exit) and [184,322](./receipts/eb34f6dd-build.exit) exceed the unchanged eager limit. The final build is within 184,320 B gzip with 49 JS chunks; the explicit small dimensions that were always below the shared icon button minimum are no longer needed.

## Visual review

| Profile | Before → after | Observed composition |
| --- | --- | --- |
| FR/light 320 × 844 | [before](./before/fr-320-light.png) → [after](./after/fr-320-light.png) | One horizontal row, last filename still readable. The larger badge covers more of its thumbnail but neither the caption nor the editor. Earlier items can scroll back into view. |
| EN/dark 390 × 844 | [before](./before/en-390-dark.png) → [after](./after/en-390-dark.png) | Same row and contrast; four complete thumbnails fit at the right end, with the older one outside the scrolled region. |
| EN/light 1440 × 900 | [before](./before/en-1440-light.png) → [after](./after/en-1440-light.png) | Five compact badges align inside their thumbnails; no vertical movement. |
| FR/dark 1440 × 900 | [before](./before/fr-1440-dark.png) → [after](./after/fr-1440-dark.png) | Same compact labels and model controls; only badge pixels change. |

The [decoded bounds](./receipts/decoded-comparison.txt) confine the differences to the attachment band (desktop to the badges). The pinned Pi Web [composer references](../2026-12-10-pi-composer/README.md) show quieter inline controls without a matching attached-image row; they are contextual, not a touch equivalence claim. The transient attachment warning remains a different native action and can still cover the first transcript entry. Mobile keyboard, physical touch, mobile AT and whole-product qualification are not established by this slice.

Replay the exact archive with pinned offline PlantUML, `make build-test IMAGE_TEST=ai-harness:v013-e2096d35 PLANTUML_OFFLINE=1` and `make typecheck`. Copy [the browser config](./notice-touch.config.ts) and [native config](./settled.config.ts) into `e2e/` inside disposable containers; see [replay commands](./run.sh) and [checksums](./SHA256SUMS).
