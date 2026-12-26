# Virtual history: persist and restore a reader-selected position

**Bounded QA-01 / VIS-10 witness.** Frozen `38b31dee362b8b4f1d5666086631ae64f47e9172`, image `sha256:1a11f98be03fdad925dab716d3c81b4716712e2e5a36f0a7921b094957c8b4f5`. Only the existing `e2e/sessions.spec.ts` case changes. Offline `make build-test` passes; all [1,426 emitted Web/Core/Server paths and hashes](./receipts/assets-comparison.txt) match `a66b712f`. No product, storage, scroll policy, timeout, tolerance or snapshot change.

The [original whole-file failure](../2026-12-13-history-edit-references/README.md#review-and-disposition) captures a different virtual anchor than the stored one after injecting `scrollTo` without a user input. The amended case waits for the real `message-50` deep link to be visible, directs a Chromium wheel input into the history log and verifies scrolling moves upward. This lets actual reader input retire the layout-settling lease. It still measures the first intersecting article and independently expects its exact ID in storage before and after navigation, then the same offset within the existing 35 CSS px limit on return and reload. The 24-entry storage bound and waits are unchanged. The witness verifies the actual wheel journey, not arbitrary scripts modifying scrollTop or an all-device fix.

Test-only [overlay](./receipts/wheel.diff): **1/1 development, 1/1 emitted** on `a66b712f`, with separate Docker states and logs. A separate [measurement and bilingual frame overlay](./receipts/review.diff) on the same emitted image gives **1/1 EN/light and 1/1 FR/dark**, desktop 1280×720. Both record initial scrollTop **3,594 px**, reader position **2,874 px**, saved `scroll-session-message-43` at **−92 px**, and **0 px** observed drift after reload on the same session and checkout with the hash removed by normal conversation navigation. Reviewed [EN](./captures/en.png) and [FR](./captures/fr.png): same surrounding literal transcript and localized Return to bottom/composer. The FR frame has a still-loading Sidebar; neither qualifies Sidebar restoration, touch scrolling or AT. The anchor article is partially above the reading edge by design and the visible fixture label is zero-based, so the exact stored ID comes from measurements, not the screenshot text.

The [frozen emitted selector](./receipts/frozen-emitted.json.gz) passes **1/1**, exit 0. The [full frozen standard file](./receipts/frozen-standard.json.gz) is **44/45**, exit 1, with no skipped/flaky cases and the selected virtual-history test passing. The one failure is the existing [deep-linked Sidebar row clipped by late Files layout](../2026-12-13-sidebar-reflow-blocked/README.md), still ratio 0 after 5,000 ms; the browser report and console retain it. These receipts do not make the standard owner green or supersede its 39/45 and 43/45 predecessors.

## Replay

Freeze by `git archive 38b31dee`, `tar --touch`, and stage the [same offline PlantUML](../2026-12-13-canonical-title-settled/README.md#replay). Run `make build-test IMAGE_TEST=ai-harness:v013-38b31dee PLANTUML_OFFLINE=1` in the archive. On the internal Docker bridge, `--init --shm-size=1g -e CI=1`, copy [map-touch.config.ts](./map-touch.config.ts) to `/app/e2e/map-touch.config.ts` before start. In `/app`:

```sh
node --no-maglev --no-turbofan node_modules/@playwright/test/cli.js test e2e/sessions.spec.ts \
  --config=e2e/map-touch.config.ts --workers=1 --retries=0 --reporter=list,json \
  --grep 'restaure la position de lecture virtualisée'
```

For the full standard owner omit the config and grep overrides. For the capture overlay set `AIH_MAP_LOCALE=fr` or `en` in separate disposable containers. The fixtures intercept synthetic APIs; no network provider, combined workspace, or full-release qualification. [Checksums](./SHA256SUMS).
