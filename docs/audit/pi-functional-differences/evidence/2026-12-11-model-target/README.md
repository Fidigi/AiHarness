# Phone composer model touch target — 2026-12-11

**Frozen candidate:** `877de2b6279ef6b534b51efbb444f34498f6d2eb`; repository test image `sha256:2a94568c50b47e7aa6a2773ea77b0616f82be355e62b0baa78e6c5589a33db4b`. VIS-03, VIS-09, VIS-10 and QA-01 remain PARTIAL. The native model input has a 44 CSS px minimum height on coarse viewports through 420 px wide. The field keeps its existing datalist, accessible name, focus-time catalogue read and settings owner. This change does not alter model selection, effective defaults, authorization or dispatch.

## Verification

- Both coarse [baseline `7782d1f6` cases](./receipts/red.exit) measure a 34.375 px-high input instead of 44 px. Both fine desktop controls pass. In the [four candidate profiles](./receipts/877de2b6-display.exit), each phone field is in view, meets the minimum in both dimensions, and focuses on a tap two pixels inside the lower edge. The exact model value, unsent draft and checkout URL remain unchanged, with no PATCH, run POST or command POST. Desktop cases exercise focus and the same value preservation. The new geometry and tap verification use intercepted APIs and Chromium touch emulation.
- Frozen [build](./receipts/877de2b6-build.exit), [typecheck](./receipts/877de2b6-typecheck.exit), [27 source tests](./receipts/877de2b6-owners.exit), [10 responsive and attachment/Queue neighbors](./receipts/877de2b6-neighbors.exit), [five composer-defaults cases](./receipts/877de2b6-details.exit) and [14 no-update Information and agent-control visuals](./receipts/877de2b6-visual.exit) passed. Two [emitted-Server neighbors](./receipts/877de2b6-native.exit) separately verify checkout draft handoff with the selected model and the real pending-queue controls alongside a held model run; neither measures the model target. No golden or budget changed.
- A host-only PNG inspection helper [exited 127](./receipts/host-file.exit) because `file` is unavailable. The PNGs were identified by their headers and reviewed directly. This did not affect the browser commands or evidence bytes.

## Visual review

| Profile | Before → after | Composition |
| --- | --- | --- |
| FR/light 320 × 844 | [before](./before/fr-320-light.png) → [after](./after/fr-320-light.png) | The taller field fits the existing control row without moving the draft or More. The model value can still be visually clipped by the native field width; its exact value is preserved. |
| EN/dark 390 × 844 | [before](./before/en-390-dark.png) → [after](./after/en-390-dark.png) | The field aligns with the attachment and terminal controls, while the draft remains the primary surface. |
| EN/light 1440 × 900 | [before](./before/en-1440-light.png) → [after](./after/en-1440-light.png) | The compact desktop model field and inline selectors are pixel-identical. |
| FR/dark 1440 × 900 | [before](./before/fr-1440-dark.png) → [after](./after/fr-1440-dark.png) | The composer is unchanged; the comparison has minor paint differences in the Sidebar only. |

The [decoded bounds](./receipts/decoded-comparison.txt) confine the phone differences to the model input. The pinned Pi Web `0.21.0` [phone](../2026-12-10-pi-composer/paired-mobile.png) and [desktop](../2026-12-10-pi-composer/paired-desktop.png) composer comparisons show a quieter model trigger under the editor, with extra options kept behind More on the phone. AiHarness retains an editable native input and grows only its target to use the height already reserved by adjacent controls; this is not a custom picker or a parity claim. OS keyboard transitions specifically from this field, physical touch, and actual AT speech remain outside the evidence.

Freeze the exact archive with pinned offline PlantUML, `make build-test IMAGE_TEST=ai-harness:v013-877de2b6 PLANTUML_OFFLINE=1` and `make typecheck`. See [commands](./run.sh), [display config](./written-files.config.ts), [defaults config](./composer-defaults.config.ts), [native config](./settled.config.ts) and [checksums](./SHA256SUMS). To reproduce the red, copy the candidate `e2e/keyboard-responsive.spec.ts` into disposable `7782d1f6` and select `composer model target` with the display config, one worker and zero retries.
