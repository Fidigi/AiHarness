# Reconcile the Files gallery on its standard browser host

Frozen `3fa80a687fb06003b8ab0cdfa8a519714d0faa3f`, Docker `ai-harness:v013-3fa80a68`, [exact image ID](./receipts/image.txt). Test-only: the gallery now explicitly checks the selected row's full path and visible `M` badge before taking the existing full-frame and selected-row captures. Only two desktop crop references change. No product, mask, tolerance or deadline change.

## Reconciliation

- The [previous production/network-none gallery](../2026-12-12-file-tabs-forced-colors/README.md) had five failures on each image. Those runs remain failed and have a visible offline notice; they are not the standard gallery's browser environment.
- On the frozen `781cb74f` image, using the actual `playwright.config.ts` Vite development host and the internal bridge, the [standard baseline](./receipts/standard-before.log.gz) has **four passes, two failures**. All full-frame screenshots pass; only the desktop selected-row crops differ. Their measured size is 181×33 rather than the old 201×33. The 20-pixel delta matches the earlier Sidebar width change from 280 to 260 px at `42fce08e`. Both the filename and distinct `M` marker remain legible: [light previous](./baseline/workspace-selected-row-desktop-light-expected.png) / [current](./baseline/workspace-selected-row-desktop-light-actual.png), [dark previous](./baseline/workspace-selected-row-desktop-dark-expected.png) / [current](./baseline/workspace-selected-row-desktop-dark-actual.png).
- The isolated [proposal](./receipts/proposal-before.log.gz) copies only the strengthened spec into that image before start and uses `--update-snapshots=changed` with the same configuration and gallery filter. Playwright changes exactly the two crop PNGs, each byte-identical to the corresponding baseline actual. The six full-frame references are unchanged. The frozen no-update replay reproduces all six proposal review frames [byte for byte](./receipts/proposal-comparison.txt).

## Candidate verification

Use `git archive 3fa80a68` with `tar --touch`; stage the pinned `build-inputs/plantuml.jar`. `make build-test IMAGE_TEST=ai-harness:v013-3fa80a68 PLANTUML_OFFLINE=1` and `make typecheck IMAGE_TYPECHECK=ai-harness:v013-types-3fa80a68 PLANTUML_OFFLINE=1` both pass ([build](./receipts/build.log.gz), [types](./receipts/typecheck.log.gz)). The [140 dist paths and hashes](./receipts/web-assets.txt) match [the preceding product image](../2026-12-12-file-tabs-forced-colors/receipts/candidate-web-assets.txt); the shipped cap is unchanged.

[Runner](./run.sh), internal bridge without published ports, one worker and zero retries:

| Scope | Terminal result |
|---|---|
| Gallery, actual standard configuration | **6/6**, exit 0, [native report](./receipts/standard.json.gz), no update flag. |
| File tabs, same configuration | **11/11**, exit 0, [native report](./receipts/controls.json.gz). Includes keyboard, reflow, retirement and both forced-color controls. |

Reviewed EN desktop [light](./captures/design-workspace-desktop-light.png)/[dark](./captures/design-workspace-desktop-dark.png), tablet [light](./captures/design-workspace-tablet-light.png)/[dark](./captures/design-workspace-tablet-dark.png), and 390 px [light](./captures/design-workspace-mobile-light.png)/[dark](./captures/design-workspace-mobile-dark.png): selected row, complete reader path, Preview and Git marker remain inspectable. The two forced-color cases retain separate [EN/dark desktop](./captures/en-dark-1440-forced.png) and [FR/light narrow](./captures/fr-light-390-forced.png) captures. Those are not French ordinary gallery cases or physical-device/AT results. These tests use intercepted APIs; they do not prove Git or file authority.

**Disposition:** the six-case standard gallery passes without updating references at replay. The older production/network-none failures and aggregate QA-01 failures are not waived. Neither VIS-10 nor QA-01 is fully qualified; no criterion promotion.
