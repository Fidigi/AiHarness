# Keep keyboard focus after clearing Files search — 2026-12-11

**Frozen candidate:** `294adf54a90eb36cf68cbda626850517e5e0f800`; repository test image `sha256:64ee0ed9cf659a3c124ded63cdb10ea6b09280abfac3b058dc42f3e61c072f85`. VIS-05, VIS-10 and QA-01 remain PARTIAL. The native Clear search button returns focus to the search field in its own explorer before the button disappears. It requests no scroll and leaves search semantics, file reads, draft state, navigation and trust unchanged.

## Verification

- Four [baseline `08cfbe1d` cases](./receipts/red.exit) clear the query and remove the button but leave the search input inactive after keyboard activation. Four [candidate browser cases](./receipts/294adf54-display.exit) use intercepted disposable notes. With `notes.txt` already open, they search for `other`, Tab to Clear search, press Enter, then type `notes` without calling `focus()` again. The current result, selected reader tab, original source, exact route and unsent draft survive; there is still only one file-content GET and no run or command POST.
- Both ref-based builds, [`3a7f56ff`](./receipts/3a7f56ff-build.exit) and [`78043e81`](./receipts/78043e81-build.exit), produced 184,323 B eager gzip against the unchanged 184,320 B cap. The final candidate reuses the already scoped explorer ref and passes the gate. A separate [host capture-helper attempt](./receipts/host-copy.log) lacked `python3`; the review uses unchanged PNGs copied with the shell.
- Frozen [build](./receipts/294adf54-build.exit), [typecheck](./receipts/294adf54-typecheck.exit), [15 source/HTTP cases](./receipts/294adf54-owners.exit), [12 reader/search neighbors](./receipts/294adf54-neighbors.exit), [six dock layout neighbors](./receipts/294adf54-dock.exit), [16 no-update controls](./receipts/294adf54-visual.exit) and [four real Server previews](./receipts/294adf54-native.exit) pass. The native and dock runs cover neighboring paths, not the new clear-focus oracle. No golden was updated.

## Visual review

| Profile | Before → after | Composition after clearing |
| --- | --- | --- |
| FR/light 844 × 390 | [before](./before/fr-844-light.png) → [after](./after/fr-844-light.png) | Focus ring returns within the narrow explorer column; the localized placeholder still clips. The source and partially visible draft do not move. |
| EN/dark 390 × 844 | [before](./before/en-390-dark.png) → [after](./after/en-390-dark.png) | The ring identifies the empty field above the restored tree, with the selected source still visible beneath it. |
| EN/light 1440 × 900 | [before](./before/en-1440-light.png) → [after](./after/en-1440-light.png) | The compact sidebar field receives focus, leaving chat and reader in their existing columns. |
| FR/dark 1440 × 900 | [before](./before/fr-1440-dark.png) → [after](./after/fr-1440-dark.png) | The ring remains distinct from the selected file. The draft and reader remain visible. |

The [decoded comparison](./receipts/decoded-comparison.txt) shows the focus treatment in all four captures, plus minor unrelated paint differences. Pinned Pi Web `0.21.0` [desktop Files](../2026-12-06/pi-web/captures/desktop-light-files.png) uses a compact search icon rather than a persistent field; the [phone Files](../2026-12-06/pi-web/captures/mobile-light-files.png) capture prioritizes a full-page reader. AiHarness retains its labeled search field and tree without reallocating reader or composer space. Neither reference shows Pi clearing a query. This is Chromium keyboard evidence including touch-layout emulation, not real software keyboard, physical touch, screen-reader speech or product parity.

Freeze the exact archive with pinned offline PlantUML, `make build-test IMAGE_TEST=ai-harness:v013-294adf54 PLANTUML_OFFLINE=1` and `make typecheck`. See [commands](./run.sh), [display config](./written-files.config.ts), [native config](./reader-controls.config.ts) and [checksums](./SHA256SUMS). To reproduce the red, copy the candidate `e2e/files.spec.ts` into a disposable `08cfbe1d` image and run the display lane with one worker and zero retries. To replay [dock checks](./dock.sh), copy the pinned [config](../2026-12-11-dock-search/landscape-dock.config.ts) and [spec](../2026-12-11-dock-search/landscape-dock.spec.ts) next to the script and run `bash dock.sh 294adf54 dock`.
