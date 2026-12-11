# Localize the Markdown metadata disclosure in the file reader — 2026-12-11

**Frozen candidate:** `f5ff1f4fb47096fa19a0ae1ff096401dd2dca873`, test image `sha256:2859fa7c04dddfb39f160301dbf7b01961570b7cb09c004a3e8c435fb275a1fd`. VIS-05, VIS-09, VIS-10 and QA-01 remain PARTIAL. The lazy reader uses its existing preview dictionary for the native disclosure's label: `Métadonnées YAML` in French and the retained `Frontmatter` in English. The YAML, reader state and contents, disclosure behavior and file operations are unchanged.

## Verification

- On [baseline `bf7cc13f`](./receipts/red.exit), both French cases fail the exact accessible-name assertion: `Frontmatter` instead of `Métadonnées YAML`. Both English cases pass. The [four candidate display cases](./receipts/f5ff1f4f-display.exit) pass; the same native summary remains at least 44 px on coarse pointers. Edge tap or desktop Enter reveals the exact two-line YAML, including `Été`, with no additional `/api/files/content` read, URL change, lost draft or run/command POST. These are emitted Web and intercepted synthetic API data.
- Frozen [build](./receipts/f5ff1f4f-build.exit), [typecheck](./receipts/f5ff1f4f-typecheck.exit), [15 source/HTTP tests](./receipts/f5ff1f4f-owners.exit), [10 reader neighbors](./receipts/f5ff1f4f-neighbors.exit) and [16 no-update controls](./receipts/f5ff1f4f-visual.exit) are separate lanes. The [four native file previews](./receipts/f5ff1f4f-native.exit) exercise adjacent real read/preview paths with disposable files, not a physical touch or screen-reader measurement of this disclosure. No golden was updated.

## Visual review

| Profile | Before → after | Composition |
| --- | --- | --- |
| FR/light 320 × 844 | [before](./before/fr-320-light.png) → [after](./after/fr-320-light.png) | The longer French label stays on one line beside the disclosure triangle. The 44 px summary, preview body and footer do not move. |
| EN/dark 390 × 844 | [before](./before/en-390-dark.png) → [after](./after/en-390-dark.png) | Pixel-identical tab, disclosure, body and footer. |
| EN/light 1440 × 900 | [before](./before/en-1440-light.png) → [after](./after/en-1440-light.png) | Pixel-identical right reader; chat and draft keep their narrowed column. |
| FR/dark 1440 × 900 | [before](./before/fr-1440-dark.png) → [after](./after/fr-1440-dark.png) | Only the label pixels change, without changing row height or the position of `Notes`. |

The [decoded comparison](./receipts/decoded-comparison.txt) shows that the change adds no vertical cost. In pinned Pi Web `0.21.0` [phone Files](../2026-12-06/pi-web/captures/mobile-light-files.png), the document starts immediately below the compact file header and occupies almost the full height. AiHarness retains an explorer above a smaller reader and a separate disclosure before the Markdown body. In the [desktop Files reference](../2026-12-06/pi-web/captures/desktop-light-files.png), Pi gives the reader a wider right column and puts file utilities near the mode buttons; AiHarness keeps its footer actions. These are unmatched Pi fixtures without YAML frontmatter. This lot resolves one label, not the narrow reader's allocation of space, wider localization or whole-product qualification.

Replay the exact archive with pinned offline PlantUML, `make build-test IMAGE_TEST=ai-harness:v013-f5ff1f4f PLANTUML_OFFLINE=1` and `make typecheck`. See [commands](./run.sh), [display config](./written-files.config.ts), [native config](./reader-controls.config.ts) and [checksums](./SHA256SUMS). To reproduce the red, copy only the candidate `e2e/files.spec.ts` into a disposable `bf7cc13f` container and use the same display filter and container network.
