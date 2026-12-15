# Focused Settings plugin catalogue gallery — 2026-12-13

**Bounded QA-01 / VIS-06 evidence on `563acbd2850d4d81d5e161d8cb71ee5a06c05308`.** Existing gallery, no implementation or fixture changes. All **6/6** comparisons pass on the standard Docker host with the original 0.02 tolerance and no updates. This is a separate command using the [same frozen image and build/type evidence](../2026-12-13-stale-family-undo/README.md); it does not retry or reconcile the stale Undo browser failure.

| Viewport | EN light | FR dark |
| --- | --- | --- |
| Desktop 1440×900 | [Catalogue and detail](./captures/plugin-catalog-state-desktop-light.png) | [Catalogue and detail](./captures/plugin-catalog-state-desktop-dark.png) |
| Tablet 820×1180 | [Catalogue](./captures/plugin-catalog-state-tablet-light.png) | [Catalogue](./captures/plugin-catalog-state-tablet-dark.png) |
| Phone 390×844 | [Catalogue](./captures/plugin-catalog-state-mobile-light.png) / [detail](./captures/plugin-detail-mobile-light.png) | [Catalogue](./captures/plugin-catalog-state-mobile-dark.png) / [detail](./captures/plugin-detail-mobile-dark.png) |

Reviewed the wide split layout, constrained list and phone detail. The catalogue marks the selected global package and distinguishes project/global/standalone inventory. The phone detail puts Back ahead of package actions, with a clear Remove focus outline; standalone source strings truncate at this width and author text stays literal. The scenario verifies keyboard selection and focus on Back/return, selection persistence for the exact workspace on reload, existing contrast checks and no plugin or model writes while browsing. No execution or permission is inferred from Active. This is intercepted catalogue presentation, distinct from the [installed command component](../2026-12-13-component-before-install/README.md), not a live package check, an empty-catalogue comparison, a physical device or headed AT result.

Replay in `ai-harness:v013-563acbd2` on the isolated test network `aih-v013-composer-2057`, with `CI=1`: `node --no-maglev --no-turbofan node_modules/@playwright/test/cli.js test e2e/visual.spec.ts -g 'Régression visuelle du catalogue de plugins' --config=playwright.config.ts --workers=1 --retries=0 --reporter=list,json`. The [container receipt](./receipts/container.txt), exit, native report and console log are retained. No full gallery, fresh Pi Web pair or promotion.
