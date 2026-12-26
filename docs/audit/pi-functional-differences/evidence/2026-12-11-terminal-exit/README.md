# Report the exact terminal exit code in the active locale — 2026-12-11

**Frozen candidate:** `0d25744e9443b4c64832ad2a60da63d93556ac4b`; repository test image `sha256:293c1ddb3c5610f4b43fc5cddf526e177e57fe96a8c4ee429aae6dc70a9b3304`. VIS-10 and QA-01 remain PARTIAL. The terminal selector adds the reported exit code to its localized status description, even when the narrow layout hides the header metadata. The wide header uses the same translated exit label. A missing code adds no label, and `0` is not treated as missing. Process events, selection, trust and shell output are unchanged.

## Verification

- Four [baseline `f5612250` cases](./receipts/red.exit) omit the reported `0` from the description even though the fixture has delivered it. Four of the [13 candidate browser controls](./receipts/0d25744e-controls.exit) verify the localized description with `0`, status alone while running, and the localized wide-header suffix. On both phones the wide metadata remains hidden. Existing scoped axe, running-state snapshot, retained-output and last-Close checks remain in the same lane. These tests use intercepted terminal transport and do not measure screen-reader speech.
- Both [native PTY lifetime cases](./receipts/0d25744e-native.exit) run on the emitted Server with disposable workspaces. They verify the exact `7` in the failed terminal's metadata and localized selector description, and the unchanged literal `[process exited 7]` in the terminal surface. Selecting the second terminal keeps its running description free of an exit code, while the first retains its own result. Existing reconnect, close and checkout isolation checks are preserved.
- Frozen [build](./receipts/0d25744e-build.exit), [typecheck](./receipts/0d25744e-typecheck.exit), [18 source/HTTP/runtime cases](./receipts/0d25744e-owners.exit) and [eight neighboring no-update visuals](./receipts/0d25744e-visual.exit) passed. No golden or budget changed.

## Visual review

| Profile | Before → after a reported `0` | Composition |
| --- | --- | --- |
| EN/light 390 × 844 | [before](./before/en-390-light.png) → [after](./after/en-390-light.png) | Pixel-identical. The exit code is in the selector description, not new narrow header text. |
| FR/dark 390 × 844 | [before](./before/fr-390-dark.png) → [after](./after/fr-390-dark.png) | Pixel-identical. The hollow marker and disabled keypad remain unchanged. |
| EN/dark 1440 × 1000 | [before](./before/en-1440-dark.png) → [after](./after/en-1440-dark.png) | The visible `exit 0` label and header geometry are unchanged. The decoded difference is outside the dock. |
| FR/light 1440 × 1000 | [before](./before/fr-1440-light.png) → [after](./after/fr-1440-light.png) | `Code de sortie : 0` extends the existing right-hand metadata leftward on the same row. The focused theme and Hide remain in place. |

The [decoded comparison](./receipts/decoded-comparison.txt) bounds the French desktop change to the metadata. Pinned Pi Web `0.21.0` [dark desktop Files](../2026-12-06/pi-web/captures/desktop-dark-files.png) places its launcher in a compact Files strip; [light phone Files](../2026-12-06/pi-web/captures/mobile-light-files.png) dedicates the surface to reading. Neither reference depicts an exited PTY. AiHarness retains an independent lower dock and adds no phone chrome. This is not a matched terminal parity, a new visible narrow exit label, physical touch, or whole-product qualification.

Replay the exact archive with pinned offline PlantUML, `make build-test IMAGE_TEST=ai-harness:v013-0d25744e PLANTUML_OFFLINE=1` and `make typecheck`. See [commands](./run.sh), [terminal config](./terminal-dock.config.ts), [visual config](./written-files.config.ts) and [checksums](./SHA256SUMS). To reproduce the red, copy the candidate `e2e/terminal-controls.spec.ts` and `e2e/fixtures/terminal-controls.ts` into disposable `f5612250` and select `independent native terminal presentation` with the same terminal config, one worker and zero retries.
