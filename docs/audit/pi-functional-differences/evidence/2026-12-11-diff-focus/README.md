# Keep Diff focused while the current file read is pending — 2026-12-11

**Frozen candidate:** `e100fa73292d377ec1f9d591bc136cad638a15c8`; repository test image `sha256:9ae42ac95095e2d9ec8ea9c9cdfb7d71f3609ba8cba69b5dc989bb9ec1a855d0`. VIS-05, VIS-10 and QA-01 remain PARTIAL. A Diff read for the already loaded exact file keeps the reader header and the native Diff control mounted. While pending, the content area shows the existing localized Loading message instead of old bytes; source actions are not rendered, and mode activation cannot repeat the pending Diff. No focus-restoration call is needed, and closing or switching file retains the existing cancellation/epoch owner. This is not a change to the read or retry contract.

## Verification

- The [baseline `05c79b82`](./receipts/red.exit) fails in all four profiles: after Enter and an intercepted held GET, the focused Diff control is no longer in the DOM. All [eight candidate cases](./receipts/e100fa73-display.exit) pass. The four held-failure cases assert the localized loading status, retained Diff focus, disabled admission while pending and absence of old source bytes. Once the synthetic failure settles, Diff still owns focus and is enabled. The existing localized alert, explicit retry, exact file/checkout, Source result, URL and draft assertions remain. The four ordinary empty-diff cases run separately in the same lane.
- Frozen [build](./receipts/e100fa73-build.exit), [typecheck](./receipts/e100fa73-typecheck.exit), [15 source/HTTP cases](./receipts/e100fa73-owners.exit), [12 reader neighbors](./receipts/e100fa73-neighbors.exit), [16 no-update controls](./receipts/e100fa73-visual.exit) and [four real Server previews](./receipts/e100fa73-native.exit) run separately. The first successful Make build printed a timestamp warning; the [same-archive clock check](./receipts/e100fa73-build-clock-check.exit) returned the same image without the warning. The emitted Server preview lane includes actual Git changes in disposable checkouts; the held 503 and its focus witness use intercepted synthetic files. No reference was updated.

## Visual review

| Profile | Before → after | Composition during the held GET |
| --- | --- | --- |
| FR/light 320 × 844 | [before](./before/fr-320-light.png) → [after](./after/fr-320-light.png) | The file modes and clearly outlined `Diff` stay above `Chargement du fichier…`; old contents and footer actions do not appear. |
| EN/dark 390 × 844 | [before](./before/en-390-dark.png) → [after](./after/en-390-dark.png) | The selected Diff mode is not replaced by a bare loading line. The tree and active tab remain separate from the pending body. |
| EN/light 1440 × 900 | [before](./before/en-1440-light.png) → [after](./after/en-1440-light.png) | The focused mode, path and metadata keep the compact header on the right, with status beneath it rather than where the header was. The central draft stays untouched. |
| FR/dark 1440 × 900 | [before](./before/fr-1440-dark.png) → [after](./after/fr-1440-dark.png) | The outline and localized status remain separately readable in the same column, without expanding the reader into the chat. |

The [decoded comparison](./receipts/decoded-comparison.txt) reflects the retained header, focus ring and local status. The pinned Pi Web `0.21.0` [dark desktop](../2026-12-06/pi-web/captures/desktop-dark-files.png) and [dark phone](../2026-12-06/pi-web/captures-remaining-profile/mobile-dark-files.png) Files views show compact modes in the document header and allocate more of the phone view to the document. AiHarness retains its stacked explorer and separate toolbar, but no longer collapses that toolbar while this read is pending. These Pi views are not loading or Diff fixtures. Native AT announcement, physical keyboard/touch, simultaneous source refusal, and whole-product qualification are not shown by this lot.

## Replay

Freeze the exact archive with pinned offline PlantUML, `make build-test IMAGE_TEST=ai-harness:v013-e100fa73 PLANTUML_OFFLINE=1` and `make typecheck`. See [commands](./run.sh), [display config](./written-files.config.ts), [native config](./reader-controls.config.ts) and [checksums](./SHA256SUMS). The [capture-only overlay](./capture.sh) inserts a screenshot after the Loading assertion and before the focus check, keeping the oracle intact. It takes the image revision and the frozen candidate's `e2e/files.spec.ts` as arguments. The [baseline capture exits 1](./receipts/05c79b82-pending.exit) on the focus assertion and the [candidate capture exits 0](./receipts/e100fa73-pending.exit).
