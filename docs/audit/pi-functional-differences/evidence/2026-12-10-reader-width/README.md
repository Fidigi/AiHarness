# Chat narrowed by the desktop file reader — 2026-12-10

**Test-only candidate:** `dc741fef1d3543def09e11cae1ef5ba7f38fc102`, archive-built image manifest `sha256:220ec20895161ee88fc957a0eded5d7c8a78630665465f0764d1a14b6f1a7b3d`. VIS-09 remains PARTIAL. No product behavior changed in the two reader qualification commits.

- Initialized a loopback browser with intercepted files/run API. In the 1060×720 desktop window the keyboard `End` command maximizes the reader's docked width, leaving at most 360 CSS px for chat. The journey checks the real separator focus, checkout label, no document overflow, and fully visible and hit-testable Stop, draft, submit and terminal launch. It activates Stop by keyboard (one request after one original dispatch, no accidental Queue), then closes the reader using its named tab action. The unsent draft survives in both cases. This is emitted Chromium layout with mocked transports, not a native PTY/file/run claim.
- Frozen archive with pinned `build-inputs/plantuml.jar`: `make build-test IMAGE_TEST=ai-harness:v013-dc741fef PLANTUML_OFFLINE=1` and repository `make typecheck` passed with unchanged bundle budgets. With the [owner config](./reader-width-owner.config.ts), `e2e/keyboard-responsive.spec.ts e2e/files.spec.ts -g 'desktop file reader|layout |compact file layout|short landscape'` passed eight cases, including the existing 390px file layout and 320px-high landscape regressions.
- Place the [display fixture](./reader-width-display.spec.ts) and [config](./reader-width-display.config.ts) in `e2e/` and select that config. All four passed. Reviewed desktop [light EN](./dc741fef/reader-width-en-light.png), [dark EN](./dc741fef/reader-width-en-dark.png), [light FR](./dc741fef/reader-width-fr-light.png) and [dark FR](./dc741fef/reader-width-fr-dark.png): the main toolbar wraps and remains dense, but the Stop ring, file path, draft and reply remain visible without overlap. This increment is desktop-only; mobile screenshots do not simulate this docked reader. No golden replacement or fresh native AT claim.
- Browser commands used `node --no-maglev --no-turbofan node_modules/@playwright/test/cli.js test … --workers=1 --retries=0 --reporter=list` on an isolated Docker bridge. [Checksums](./SHA256SUMS) cover fixtures, screenshots and command receipts.

## Retained outcomes

- Preliminary narrower-column assertions passed on `3c3d5a35` before strengthening to include Stop and Close.
- `1f0e1a5f` failed the stronger test with exit 1: the fixture requested `Close notes.md`, whereas the native tab action is `Close file notes.md`. The first config also excluded `files.spec.ts`, yielding five other passes; the corrected owner config yielded seven other passes and the same selector failure on that image. Neither counts as the final eight-case check.

Open: visual compactness at this width, actual 200% browser zoom, and physical keyboard/OS integration; no full VIS-09 promotion.
