# Keep PDF page text open while paging — 2026-12-11

**Frozen candidate:** `08cfbe1d66af8958f976f227cf471c8b6f4f0d74`; repository test image `sha256:d396c541de0e9e14a01fb0f6b0595ce3486d03b6ccb076720dcb8ee0438af34d`. VIS-05, VIS-07, VIS-10 and QA-01 remain PARTIAL. The native page-text disclosure keeps its open or closed state between pages of the currently mounted PDF. It is hidden during rendering, and its text node is absent until the new page is ready. This is not a new preference: changing the file/view keeps the original unmount boundary. Page admission, worker ownership, limits and existing pagination focus guards are unchanged.

## Verification

- All four [baseline `c037c156` cases](./receipts/red.exit) render the exact page-two text into a newly closed disclosure. All four [candidate emitted-Server preview journeys](./receipts/08cfbe1d-native.exit) use the existing two-page PDF in a disposable checkout. They verify that the page-two text is visible without reopening the disclosure, then explicitly close it and verify that it stays closed when returning to page one. The existing focus and page-boundary assertions pass in both directions. The original preview/export and scoped accessibility checks remain in the same lane. Hiding stale content while pending is a source contract here, not a held-PDF-render measurement.
- Frozen [build](./receipts/08cfbe1d-build.exit) and [typecheck](./receipts/08cfbe1d-typecheck.exit), [15 source/HTTP cases](./receipts/08cfbe1d-owners.exit), [eight display neighbors](./receipts/08cfbe1d-display.exit) and [16 no-update controls](./receipts/08cfbe1d-visual.exit) pass. The first [reader neighbor invocation](./receipts/08cfbe1d-neighbors.exit) passed 11 cases with a rose-theme worker `SIGABRT`; its [same-image replay](./receipts/08cfbe1d-neighbors-replay.exit) passed all 12 without changing assertions, budgets, references or retry settings. No golden was updated.

## Visual review

| Profile | Before → after | Composition on page 2 of 2 |
| --- | --- | --- |
| FR/light 390 × 900 | [before](./before/fr-light-390.png) → [after](./after/fr-light-390.png) | One extracted-text line remains visible below the canvas and above the footer. The file tab, pagination and focus ring do not move. |
| EN/dark 390 × 900 | [before](./before/en-dark-390.png) → [after](./after/en-dark-390.png) | The disclosure shows the same page as the canvas, without an extra activation. The added line fits the remaining reader height for this fixture. |
| EN/light 1280 × 900 | [before](./before/en-light-1280.png) → [after](./after/en-light-1280.png) | The open disclosure stays below the unchanged wide canvas. The focused pager and separate chat/reader columns remain in place. |
| FR/dark 1280 × 900 | [before](./before/fr-dark-1280.png) → [after](./after/fr-dark-1280.png) | Extracted text and the localized summary remain distinct from the white page and the footer. |

The [decoded comparison](./receipts/decoded-comparison.txt) bounds both phone changes to the disclosure; desktop pairs also contain disposable checkout text and minor unrelated paint differences. Pinned Pi Web `0.21.0` [dark phone Files](../2026-12-06/pi-web/captures-remaining-profile/mobile-dark-files.png) and [light desktop Files](../2026-12-06/pi-web/captures/desktop-light-files.png) show unmatched Markdown previews. Pi's compact top strip leaves the phone view largely to the document. AiHarness retains explicit pagination, an explorer and footer, plus a native text disclosure; keeping it open saves interaction, not screen space. These fixtures do not establish parity, full-height or long-text PDF composition, screen-reader speech or physical touch.

Freeze the exact archive with pinned offline PlantUML, `make build-test IMAGE_TEST=ai-harness:v013-08cfbe1d PLANTUML_OFFLINE=1` and `make typecheck`. See [commands](./run.sh), [native config](./reader-controls.config.ts) and [checksums](./SHA256SUMS). To reproduce the red, copy the candidate `e2e/file-previews-live.spec.ts` into a disposable `c037c156` container and run the native lane with the same configuration, one worker and zero retries.
