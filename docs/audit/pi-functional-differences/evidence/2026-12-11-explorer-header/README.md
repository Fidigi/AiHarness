# Single-row Files explorer controls at 320 CSS px — 2026-12-11

**Frozen candidate:** `7782d1f6bd52a32704ba98d3e1a1aafd54614023`; repository test image `sha256:3b00b600ade403e6db4666974a1d068c38f5ae4ff034b82c7956e069206c631e`. VIS-05, VIS-07, VIS-09 and QA-01 remain PARTIAL. The lazy Files stylesheet reduces inline padding and the column gap in the explorer header on coarse viewports through 360 CSS px. It keeps both full tab labels, all three actions and the 44 px target minima. The header can still wrap when it cannot fit. The tabs, refresh, upload consent and options retain their existing owners.

## Verification

- On [baseline `1999ba09`](./receipts/red.exit), the FR 320 × 640 checkpoint puts Refresh, Upload and Options below Files and Changes. The EN 320 checkpoint and both desktop journeys pass. In the [four candidate emitted-Server journeys](./receipts/7782d1f6-native.exit), both coarse 320 × 640 checkpoints verify that all five controls share the same top edge, fit in the explorer, measure at least 44 × 44 CSS px and pass a center hit test. The browser resizes the same read-only PDF preview from 390 px with one modified Git file. The previous pager and visible extracted-text assertions still pass. This does not activate the five controls at 320 px; the original upload collision refusal and exact-file journeys continue at their original viewport.
- Frozen [build](./receipts/7782d1f6-build.exit), [typecheck](./receipts/7782d1f6-typecheck.exit), [15 source/HTTP cases](./receipts/7782d1f6-owners.exit), [eight display neighbors](./receipts/7782d1f6-display.exit), [12 reader neighbors](./receipts/7782d1f6-neighbors.exit) and [16 no-update controls](./receipts/7782d1f6-visual.exit) passed. The native journeys retain the existing explorer/reader axe checks; those checks are not a 320 px or AT speech review. No golden, transport, limits or budget changed.

## Visual review

| Profile | Before → after | Composition |
| --- | --- | --- |
| FR/light 320 × 640 | [before](./before/fr-light-320.png) → [after](./after/fr-light-320.png) | `Modifications (1)` fits beside all three actions. Search and tree move up; `data.csv` is visible as a third complete row, while the PDF tab, pager and footer stay fixed. |
| EN/dark 320 × 640 | [before](./before/en-dark-320.png) → [after](./after/en-dark-320.png) | Files and Changes already fit. The tighter header changes spacing, not the height of the search and tree region. |
| EN/light 1280 × 900 | [before](./before/en-light-1280.png) → [after](./after/en-light-1280.png) | The fine-pointer Files header, tree and PDF reader retain their layout. |
| FR/dark 1280 × 900 | [before](./before/fr-dark-1280.png) → [after](./after/fr-dark-1280.png) | The narrower Sidebar still wraps its French header; this lot does not compress its fine-pointer controls. |

The [decoded bounds](./receipts/decoded-comparison.txt) confine the phone differences to the explorer. Desktop differences are in the chat column, not the explorer or file reader. Pinned Pi Web `0.21.0` [light](../2026-12-06/pi-web/captures/mobile-light-files.png) and [dark](../2026-12-06/pi-web/captures-remaining-profile/mobile-dark-files.png) phones show a document-first Markdown reader without an expanded tree above it. Its [light](../2026-12-06/pi-web/captures/desktop-light-files.png) and [dark](../2026-12-06/pi-web/captures/desktop-dark-files.png) desktops put the compact Files controls and tree in the Sidebar. AiHarness retains an expanded mobile tree above its reader and recovers one tree row in the tested French layout. There is no matched 320 px Pi explorer or PDF capture. Larger change counts, zoom, dock/notice combinations, physical touch and actual AT speech remain outside this lot.

Freeze the exact archive with pinned offline PlantUML, `make build-test IMAGE_TEST=ai-harness:v013-7782d1f6 PLANTUML_OFFLINE=1` and `make typecheck`. See [commands](./run.sh), [reader config](./reader-controls.config.ts) and [checksums](./SHA256SUMS). To reproduce the red, copy the candidate `e2e/file-previews-live.spec.ts` into disposable `1999ba09` and select `native file previews` with the native config, one worker and zero retries.
