# Name the exact Changes-row mention without moving selection

**Bounded VIS-10 / QA-01 witness.** Frozen `6b5f773c706d255a1ae42d537212e1f996eb5073`, image `sha256:a67d52e6ef060d2973bd0146e90f0854ff84a072d178e9303554c57b9e4785df`. The Changes view reuses the existing localized `Mention` / `Mentionner` action label with the exact relative path; the visible `@` and its existing handler are unchanged. No new read, write, configuration, permission or execution authority.

The [previous explorer evidence](../2026-12-13-explorer-current-forced-colors/README.md) verified the file-tree marker, not a row selected in Changes. The extended `e2e/file-tabs.spec.ts` case admits the exact `second.txt` Diff, then independently focuses the `first.txt` row and Tabs to its named mention action. It checks the existing 3 px selected edge while the first row has the focus outline, one `second.txt` Diff GET and no `first.txt` Diff GET, unchanged Unicode draft and address and no file writes or agent runs. The mention is focused, not activated. In the [test-only predecessor overlay](./receipts/test-overlay.diff) on `89fb9ff4`, all four reach the new selection and distinct-focus checks, then fail finding `Mention first.txt` / `Mentionner first.txt`: the two row actions are exposed only as `@`. The product change corrects the name, not the existing selection marker.

| Chromium forced colors | Before | Retained |
| --- | --- | --- |
| EN/dark 1440×844 | [PNG](./captures/before-en-1440-dark.png) | [PNG](./captures/en-1440-dark.png) |
| FR/light 1440×844 | [PNG](./captures/before-fr-1440-light.png) | [PNG](./captures/fr-1440-light.png) |
| EN/dark 320×844 | [PNG](./captures/before-en-320-dark.png) | [PNG](./captures/en-320-dark.png) |
| FR/light 390×844 | [PNG](./captures/before-fr-390-light.png) | [PNG](./captures/fr-390-light.png) |

All four reviewed pairs are [byte-identical](./receipts/forced-comparison.txt): `second.txt` remains selected and its literal diff visible while `first.txt` has the separate focus outline. The frame is taken before Tab into the mention, so the exact name and tab destination are asserted, not inferred from the image. Phone-shaped viewports cover the draft with Files; the unchanged value is asserted. The small stacked Changes controls remain visually unchanged; no coarse-target, physical-device, system-wide contrast or spoken AT qualification.

## Verification and replay

- [Predecessor report](./receipts/before.json.gz): **0/4** only at the new named-focus assertion. [Frozen emitted](./receipts/emitted.json.gz): **4/4** marker/name cases and **6/6** ordinary Files comparisons, unchanged references. [Standard full file](./receipts/standard.json.gz): **13/13**. One Chromium worker, zero retries, no real filesystem or API writes; browser responses use the existing synthetic fixture.
- Five ordinary full frames match the preceding PDF candidate byte-for-byte; the [sixth decoded comparison](./receipts/pixels.txt) finds four differing pixels in the top navigation band, outside the file list and its action. The existing [no-update comparison](./receipts/gallery-comparison.txt) passes; no image was regenerated as a baseline.
- [Build and types](./receipts/build-types.log.gz) exit 0. Exact eager footprint **184,320 / 184,320 B** and 49 JS chunks under the unchanged budget.

Freeze by `git archive 6b5f773c` and `tar --touch`; stage the [pinned offline PlantUML](../2026-12-13-virtual-anchor-wheel/README.md#replay). In the archive run `make typecheck IMAGE_TYPECHECK=ai-harness:v013-6b5f773c PLANTUML_OFFLINE=1` and `make build-test IMAGE_TEST=ai-harness:v013-6b5f773c PLANTUML_OFFLINE=1`. For the browser, use the internal bridge and `--init --shm-size=1g -e CI=1`. In `/app` run `node --no-maglev --no-turbofan node_modules/@playwright/test/cli.js test e2e/file-tabs.spec.ts --workers=1 --retries=0 --reporter=list,json` for standard. For the emitted review copy [changes.config.ts](./changes.config.ts) and use `--config=e2e/changes.config.ts --grep 'forced colors distinguish|garde fichiers, Git et aperçu lisibles'` instead of the filename. The predecessor copies only the test overlay and selects `forced colors distinguish`.

[Checksums](./SHA256SUMS). No criterion promotion or whole-product qualification.
