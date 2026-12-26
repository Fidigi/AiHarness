# VIS-02 — active top-panel feedback on narrow toolbars

**Bounded change, VIS-02 remains PARTIAL.** On a narrow toolbar, More used to look and sound the same whether a top panel was open or not. A small outlined panel mark and localized accessible description now identify the active overflow-owned panel even after the overflow menu closes. `aria-expanded` still describes the overflow menu, not the selected top panel. Desktop direct actions retain their own expanded state. The family/side shortcuts are not silently counted as an open overflow panel. No change to navigation ownership, run controls, Stop or panel-exclusivity policy.

## Candidate-bound results

- The [negative case on `b4032e75`](./commands/red.log.gz) passed tablet/desktop but failed both narrow profiles after opening Information: the More button exposed no accessible description. Existing tests had checked opening, Escape and focus restoration but not feedback while the menu was closed.
- `cf07f7a633f29d94b56e45fae5893fe3ec0a2c9f`, image `sha256:ad1d3522024f83549aa8cda31f6f2e229a8e301e288282cf5188e987a8430118`: [frozen build](./commands/cf07f7a6-build.log.gz), [official typecheck](./commands/cf07f7a6-typecheck.log.gz), [seven keyboard/responsive cases](./commands/cf07f7a6-responsive.log.gz) and [four composer/run-control regressions](./commands/cf07f7a6-running.log.gz) passed. 320/360px More exposes Information while remaining collapsed, and clears both the mark and description on Escape, returning focus. With a held synthetic run, the existing owner tests still hit-test Stop and check there is no replacement request or unintended Stop when changing project defaults.
- [Four intercepted display profiles](./commands/cf07f7a6-display.log.gz) passed. Reviewed [desktop light](./cf07f7a6/history-desktop-light.png), [desktop dark](./cf07f7a6/history-desktop-dark.png), [mobile light](./cf07f7a6/history-mobile-light.png) and [mobile dark](./cf07f7a6/history-mobile-dark.png). On both phones the rectangle is discrete and separate from the ellipsis. The named pane remains visible without reopening More. EN/FR descriptions and focus return were asserted under actual touch media on mobile, and direct Branches state was checked on desktop. These are not new snapshots or native assistive-technology qualification.

## Replay

Freeze the named candidate via `git archive` and use the pinned offline PlantUML input with `make build-test IMAGE_TEST=ai-harness:v013-cf07f7a6 PLANTUML_OFFLINE=1`. All Chromium runs used `node --no-maglev --no-turbofan node_modules/@playwright/test/cli.js test … --workers=1 --retries=0 --reporter=list`, the project's internal test bridge and synthetic fixtures, no real accounts and no snapshot updates.

- Copy [row config](./row.config.ts) to `e2e/` inside the image. Select `-c e2e/row.config.ts e2e/keyboard-responsive.spec.ts` (negative filter: `-g 'layout.*sans débordement'`).
- Copy the [composer defaults config](../2026-12-09-ui/composer-defaults.config.ts) and select `-c e2e/composer-defaults.config.ts -g 'warns about project precedence'`.
- Copy the [history display fixture](../2026-12-10-branches/history-display.spec.ts) and [its config](../2026-12-10-branches/history-display.config.ts) to `e2e/`, apply [the display delta](./active-panel-review.patch) from `/app` with `patch -p0`, then run `-c e2e/history-display.config.ts`.
