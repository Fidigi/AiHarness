# Keep the current terminal visible in a narrowed dock — 2026-12-11

**Frozen candidate:** `e366e1272ed4da3815cae30258da9851addeda0d`; repository test image `sha256:b8675c7d590b1e9a58266dcf56e8c3e5afa2bdb1e5f61a8a079a31d9c003a047`. VIS-05, VIS-09, VIS-10 and QA-01 remain PARTIAL. The dock uses its own horizontal strip to reveal the selected terminal and its Close button. A layout effect and strip-local `ResizeObserver` make the smallest scroll adjustment needed when the selected row falls outside the strip. This does not move focus, select another terminal, remount the terminal surface, or change process or trust behavior.

## Verification

- The [baseline `02a6cf06`](./receipts/red.exit) passes the two wide controls but clips the active terminal entirely at both phone widths. Four [candidate profiles](./receipts/e366e127-controls.exit) create four mock terminals at a wide viewport and narrow to 320 or 390 px, or remain wide as controls. The exact fourth selector and its Close are fully in view, the focused xterm input stays focused in the same xterm instance, and the document does not scroll horizontally. The mock records four explicit creations and no DELETE or input POST. The invocation passes all 13 selected cases, including nine existing terminal controls and four unchanged running-state references.
- Frozen [build](./receipts/e366e127-build.exit), [typecheck](./receipts/e366e127-typecheck.exit), [18 source/HTTP/runtime cases](./receipts/e366e127-owners.exit) and [two native PTY lifetimes](./receipts/e366e127-native.exit) pass. The native journeys check adjacent real Server lifecycle, checkout and focus behavior, not four-tab narrowing. The first [agent-control visual invocation](./receipts/e366e127-visual.exit) exited 139 before producing test results; the [same-image replay](./receipts/e366e127-visual-replay.exit) passed all eight without changing references, assertions, tolerances or retry settings. No golden changed.

## Visual review

| Profile | Before → after | Composition |
| --- | --- | --- |
| FR/light 320 × 844 | [before](./before/fr-320-light.png) → [after](./after/fr-320-light.png) | Terminal 4 and its Close appear in the existing strip, beside the separate theme and Hide controls. Part of the preceding tab (including its Close) is still visible; New still needs horizontal scrolling. |
| EN/dark 390 × 844 | [before](./before/en-390-dark.png) → [after](./after/en-390-dark.png) | The previous row and current row are readable. The dock, focused terminal and keypad stay at the same positions. |
| EN/light 1440 × 900 | [before](./before/en-1440-light.png) → [after](./after/en-1440-light.png) | All four rows and New fit without a scroll adjustment. |
| FR/dark 1440 × 900 | [before](./before/fr-1440-dark.png) → [after](./after/fr-1440-dark.png) | The wide strip and independent terminal theme remain unchanged. |

The [decoded comparison](./receipts/decoded-comparison.txt) bounds each phone change to the strip and finds both desktop pairs identical. Pinned Pi Web `0.21.0` [dark desktop Files](../2026-12-06/pi-web/captures/desktop-dark-files.png) and [light phone Files](../2026-12-06/pi-web/captures/mobile-light-files.png) show the compact top strip of the shared reader, not a comparable four-terminal overflow state. AiHarness retains an independent lower dock and scrolls inside its existing strip rather than allocating another row. Overlong terminal names, physical gestures, screen-reader speech and whole-product qualification remain outside this evidence.

Freeze the exact archive with pinned offline PlantUML, `make build-test IMAGE_TEST=ai-harness:v013-e366e127 PLANTUML_OFFLINE=1` and `make typecheck`. See [commands](./run.sh), [terminal config](./terminal-dock.config.ts), [visual config](./written-files.config.ts) and [checksums](./SHA256SUMS). To reproduce the red, copy the candidate `e2e/terminal-controls.spec.ts` into disposable `02a6cf06` and select `current terminal strip` using the same terminal config, one worker and zero retries.
