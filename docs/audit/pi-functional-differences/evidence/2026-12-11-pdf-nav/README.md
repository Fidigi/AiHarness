# Keep PDF pagination focused at document boundaries — 2026-12-11

**Frozen candidate:** `c037c1566ba34132db397962fb511a48e9131fa3`; repository test image `sha256:8cf08cbb853b590067fc77b387313958a95411d419d9962981be2d27b4dfd92a`. VIS-05, VIS-07, VIS-10 and QA-01 remain PARTIAL. The native pagination buttons keep focus when they become unavailable during rendering or at a document boundary. They expose `aria-disabled`, subdued text and a disabled cursor without overriding focus. Guarded activation prevents movement outside the document or during a pending page render. Both controls remain in the tab order; neither the PDF worker nor the file admission, content, layout or page limits change.

## Verification

- On [baseline `42d0daaf`](./receipts/red.exit), all four profiles render page two but lose focus on Next as it becomes disabled. The [four candidate real Server journeys](./receipts/c037c156-native.exit) use the existing two-page PDF in a disposable Git checkout. Enter on Next and Previous retains focus and exposes the disabled state at the last and first pages; Enter again at either boundary leaves the page unchanged. Both page texts, the neighboring page-text disclosure check and the original preview/export and scoped accessibility checks pass. The new paging oracle uses keyboard input even in the phone-width profiles; it does not claim physical touch, screen-reader speech or an arbitrary long render failure.
- Frozen [build](./receipts/c037c156-build.exit) and [typecheck](./receipts/c037c156-typecheck.exit), [15 source/HTTP cases](./receipts/c037c156-owners.exit), [eight display neighbors](./receipts/c037c156-display.exit), [12 reader cases](./receipts/c037c156-neighbors.exit) and [16 no-update controls](./receipts/c037c156-visual.exit) pass. No golden was updated.

## Visual review

| Profile | Before → after | Composition on page 2 of 2 |
| --- | --- | --- |
| FR/light 390 × 900 | [before](./before/fr-light-390.png) → [after](./after/fr-light-390.png) | The focus ring remains around `Page suivante`; the page counter, canvas and page-text row stay in place below the active file tab. |
| EN/dark 390 × 900 | [before](./before/en-dark-390.png) → [after](./after/en-dark-390.png) | The unavailable Next remains visibly focused without looking like an enabled action. The explorer and footer do not move. |
| EN/light 1280 × 900 | [before](./before/en-light-1280.png) → [after](./after/en-light-1280.png) | The ring and subdued label fit in the existing pagination row. The wider canvas and independent chat/reader columns remain separate. |
| FR/dark 1280 × 900 | [before](./before/fr-dark-1280.png) → [after](./after/fr-dark-1280.png) | The translated label and outline fit without wrapping or adding another action. |

The [decoded comparison](./receipts/decoded-comparison.txt) bounds both phone differences to the Next control; the desktop pairs also contain disposable checkout text and minor unrelated paint differences. Pinned Pi Web `0.21.0` [dark phone Files](../2026-12-06/pi-web/captures-remaining-profile/mobile-dark-files.png) and [light desktop Files](../2026-12-06/pi-web/captures/desktop-light-files.png) show unmatched Markdown previews. Pi's compact top strip leaves the phone view largely to the document. AiHarness retains the explorer, modes and footer plus a separate numbered pagination row; the focus cue adds no layout height. This is not a Pi PDF comparison or whole-product qualification.

Freeze the exact archive with pinned offline PlantUML, `make build-test IMAGE_TEST=ai-harness:v013-c037c156 PLANTUML_OFFLINE=1` and `make typecheck`. See [commands](./run.sh), [native config](./reader-controls.config.ts) and [checksums](./SHA256SUMS). To reproduce the red, copy the candidate `e2e/file-previews-live.spec.ts` into a disposable `42d0daaf` container and run the native lane with the same configuration, one worker and zero retries.
