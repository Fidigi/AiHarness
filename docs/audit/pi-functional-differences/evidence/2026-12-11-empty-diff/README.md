# Localize the unchanged-file diff feedback — 2026-12-11

**Frozen candidate:** `483beb6befb10989537234661f5d1dd12dfd5d91`; test image `sha256:a3e183862b593eb80a86354df1b620e38e8ecaf2776694191403f8b91178ad82`. VIS-05, VIS-10 and QA-01 remain PARTIAL. The existing empty text-diff view uses the lazy file reader dictionary. It keeps `No changes` in English and displays `Aucune modification.` in French. It changes no file admission, diff content, binary status, error branch, markup or actions.

## Verification

- Both French cases [fail on baseline `1ed16310`](./receipts/red.exit) because the note says `No changes`; both English cases pass. The [four candidate profiles](./receipts/483beb6b-display.exit) verify the localized note after one Diff request for `notes.txt`. Enter on Source returns the exact loaded text, with the selected file tab, address and unsent draft unchanged and no model or command POST. This geometry and copy evidence uses emitted Web with intercepted synthetic files.
- Frozen [build](./receipts/483beb6b-build.exit), [typecheck](./receipts/483beb6b-typecheck.exit), [15 source/HTTP cases](./receipts/483beb6b-owners.exit), [12 reader neighbors](./receipts/483beb6b-neighbors.exit) and [16 no-update controls](./receipts/483beb6b-visual.exit) run separately. [Four emitted-Server preview cases](./receipts/483beb6b-native.exit) exercise adjacent real file paths including an actual nonempty Git diff; they do not prove French empty-diff copy. No references were updated.

## Visual review

| Profile | Before → after | Composition |
| --- | --- | --- |
| FR/light 320 × 844 | [before](./before/fr-320-light.png) → [after](./after/fr-320-light.png) | One readable line directly below the selected mode. The explorer, source/preview controls and footer do not move. |
| EN/dark 390 × 844 | [before](./before/en-390-dark.png) → [after](./after/en-390-dark.png) | Identical pixels in the stacked explorer and reader. |
| EN/light 1440 × 900 | [before](./before/en-1440-light.png) → [after](./after/en-1440-light.png) | Identical pixels in the separate right reader, narrowed chat and draft. |
| FR/dark 1440 × 900 | [before](./before/fr-1440-dark.png) → [after](./after/fr-1440-dark.png) | Only the note changes, with no added line or reflow. |

The [decoded comparison](./receipts/decoded-comparison.txt) bounds both French changes to the status text. Pinned Pi Web `0.21.0` [dark desktop Files](../2026-12-06/pi-web/captures/desktop-dark-files.png) and [dark phone Files](../2026-12-06/pi-web/captures-remaining-profile/mobile-dark-files.png) show an unmatched Markdown preview, not an unchanged diff. Pi places its controls and file actions in a compact header and reserves nearly the full phone view for reading. AiHarness retains the explorer above the reader on phone, a separate Diff mode, and a quiet note rather than a warning or blank pane. No broader reader parity, accessibility or whole-product claim is made. Failed-diff presentation is separate: `WorkspacePanel.openFile` currently puts `diffResult.error` into the same string state as diff text, while the watcher only replaces that state on a successful refresh. This lot does not reinterpret either branch or add a retry policy.

Replay the exact archive with pinned offline PlantUML, `make build-test IMAGE_TEST=ai-harness:v013-483beb6b PLANTUML_OFFLINE=1` and `make typecheck`. See [commands](./run.sh), [display config](./written-files.config.ts), [native config](./reader-controls.config.ts) and [checksums](./SHA256SUMS). For the red, copy just the candidate `e2e/files.spec.ts` into a disposable `1ed16310` container and use the same display filter.
