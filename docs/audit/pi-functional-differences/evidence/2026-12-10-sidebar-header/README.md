# Responsive sidebar heading — 2026-12-10

**Candidate:** `4fdd86205bb11ce2521a55b4dd2f4c90d7af2333`, archive-built image manifest `sha256:51e9e2e4c915d361fcbca716d1408e38fc96f0ce7a9a330ef5ed5d5319272d9a`. VIS-01 and VIS-09 stay PARTIAL. The native language selector, New chat and dialog ownership are unchanged.

- At 320px the navigation drawer can wrap the brand and controls without clipping New chat. Both language and New chat retain 44px coarse-pointer targets. The 260px desktop sidebar keeps them on one row with room for the visible keyboard focus ring. No navigation, project, permissions or persistence changes.
- Frozen archive with pinned `build-inputs/plantuml.jar`: `make build-test IMAGE_TEST=ai-harness:v013-4fdd8620 PLANTUML_OFFLINE=1` and `make typecheck` passed; bundle budgets unchanged. The [responsive config](../2026-12-10-overflow/row.config.ts) and `e2e/keyboard-responsive.spec.ts` passed eight cases. The new assertions check element bounds at 320/360 and that Escape restores focus to Toggle navigation.
- Intercepted display: copy the [fixture](./sidebar-header-display.spec.ts) and [config](./sidebar-header-display.config.ts) into `e2e/`, then select that config. Four passed. Tab from Language reaches New chat with focus clearance; the mobile case asserts both 44px targets, and desktop explicitly checks a single heading row. Reviewed [desktop light EN](./4fdd8620/sidebar-header-desktop-light.png), [desktop dark FR](./4fdd8620/sidebar-header-desktop-dark.png), [320px light FR](./4fdd8620/sidebar-header-mobile-light.png) and [320px dark EN](./4fdd8620/sidebar-header-mobile-dark.png): no clipped control or focus ring, localized hint and intact checkout context. No golden replacement or fresh native AT claim.
- Browser commands used `node --no-maglev --no-turbofan node_modules/@playwright/test/cli.js test … --workers=1 --retries=0 --reporter=list` on an isolated Docker bridge. [Checksums](./SHA256SUMS) cover fixtures, screenshots and command receipts.

## Prior attempts

- Baseline `dae06a60`: exit 1, 320px header controls extended beyond their owning header, while 360px passed.
- `ec366350`: build, eight responsive cases and four initial display profiles passed, but review showed clipped desktop focus and existing undersized touch targets.
- `a130eb7e`: build, typecheck, eight responsive cases and four refined display profiles passed. [Review crop](./intermediate/a130eb7e-review.png) showed both desktop languages now wrapped unnecessarily; the final candidate keeps the focus clearance and touch targets without that desktop regression. The earlier outputs are not used in final acceptance.

Open: complete compact-shell states and owner workflows, reader/zoom/real keyboard qualification, and integrated screenshots.
