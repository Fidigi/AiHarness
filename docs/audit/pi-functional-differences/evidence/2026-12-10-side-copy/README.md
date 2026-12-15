# Scoped side transcript copy — 2026-12-10

**Candidate:** `5ed699351017dd7fd492048eff2a686d70162e0f`, archive-built image manifest `sha256:e172604a9c4f5b979119d1d1f24cf4c73286d36f861121897431f816bfddb622`. PAR-03 stays PARTIAL. The comparison is the same pinned Pi Web chat input/output owner in [AUDIT-2](../../AUDIT-2.md); this lot only addresses copying a loaded message as text.

## Boundary and verification

- Exact persisted, nonempty message text (Markdown included) is supplied directly to the clipboard. No copy of an image-only message, no fetching other pages or copying a live partial, no changing the draft, parent, journal, tool execution, Send or Stop. Separate localized name distinguishes message copy from embedded code copy. Status reports clipboard success or refusal; keyboard focus stays on the button. The existing process copy reuses the same clipboard hook but still supplies the complete process payload.
- Frozen archive with pinned `build-inputs/plantuml.jar`: `make build-test IMAGE_TEST=ai-harness:v013-5ed69935 PLANTUML_OFFLINE=1` and repository `make typecheck` succeeded. The build checked unchanged bundle budgets.
- Emitted browser: use the [settled config](../2026-12-09/settled.config.ts) and `e2e/conversation-live.spec.ts e2e/chat.spec.ts -g 'reads inherited tool output|native /side stays|regroupe raisonnement et outils'`. Three passed. The two native side journeys use loopback provider fixtures; the separate intercepted chat case checks process output including ANSI and complete copy/download. Clipboard was simulated: the native history journey denies the first copy, then verifies exact original text after a second keyboard activation, without a new dispatch.
- Review: place the [fixture](./side-history-display.spec.ts) in `e2e/` with the [existing history config](../2026-12-10-side-history/side-history-display.config.ts) and select that config. These four intercepted views deny the clipboard, assert the localized status and preserved draft, and check 44px touch targets on mobile. Reviewed [desktop light EN](./5ed69935/side-copy-desktop-light.png), [desktop dark FR](./5ed69935/side-copy-desktop-dark.png), [mobile light FR](./5ed69935/side-copy-mobile-light.png) and [mobile dark EN](./5ed69935/side-copy-mobile-dark.png): status stays adjacent to copy, keyboard focus is visible on desktop, no clipping or overlap with paging or editor. No golden replacement or fresh native AT claim.
- Browser commands used `node --no-maglev --no-turbofan node_modules/@playwright/test/cli.js test … --workers=1 --retries=0 --reporter=list` on an isolated Docker bridge. [Checksums](./SHA256SUMS) cover four screenshots, fixture and unmodified command logs/exit receipts.

## Retained failed attempts

- Baseline `dae06a60`, first `red`: nested locator wrongly scoped the target; `corrected-red` found the embedded code Copy instead. Both exit 1, neither sufficient as evidence of the missing control.
- `a954e0e3`: build exit 0; browser exit 1 (two pass, one fails because `Copy` matches both the code and message buttons). This led to the more specific localized name rather than a masked test locator.
- `specific-red` on `dae06a60`: exact `Copy message` is absent, browser exit 1. Its exit receipt was collected from Docker terminal state. These attempts are kept separately from final passing checks.

Open: broader side process and live progress presentation, applicable queue/interaction qualification and secondary-pane parity.
