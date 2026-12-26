# VIS-04 — compact process output actions and truthful copy feedback

**Bounded lot; VIS-04 remains PARTIAL.** Copy, expand/collapse, and download keep distinct, named icon controls inside their own output block. Expand exposes its actual expanded state. A failed/missing clipboard reports a localized error instead of reporting success or rejecting without feedback; success is announced only after the clipboard write resolves. Download and copy still receive the complete available `fullContent` (not only the displayed preview), with original ANSI bytes. This lot does not change redaction, transcript data, file permissions, truncation limits or provider dispatch.

## Candidate-bound results

- On `cf07f7a6`, [the strengthened process test](./commands/red.log.gz) opened a real rendered synthetic tool result and exercised a denied clipboard operation. There was no announced failure status; the case failed before the later download and expansion assertions.
- `4bc1ca71d1643b8bc04dd5320112fc28906d4dac`, image `sha256:dffd016f2b444709eeb58679138fc165966f74fabb697043198ec9ce7d2fc688`: first [frozen build](./commands/4bc1ca71-build.log.gz) failed in a `.docker/unit-inventory.mjs` child (`SIGSEGV`). The [unchanged build replay](./commands/4bc1ca71-rebuild.log.gz) and [official typecheck](./commands/4bc1ca71-typecheck.log.gz) passed. No cause inferred and no limits changed. Styles load with the existing lazy process block.
- [Two emitted chat cases with intercepted data](./commands/4bc1ca71-chat.log.gz) passed. Keyboard activation first denies clipboard access, then captures the exact whole output on retry, with no browser exception. A real Chromium download event yields the identical bytes including ANSI. Expansion/collapse preserves its accessible state, and the MCP tool/result naming case still passes.
- [A real emitted side-pane journey](./commands/4bc1ca71-side.log.gz) independently passed with native durable history and loopback fixtures: inherited tool and image output still renders without tool dispatch, changing the parent, or re-running a prompt.
- [Four intercepted display profiles](./commands/4bc1ca71-display.log.gz) passed with an unavailable clipboard. Reviewed [desktop light](./4bc1ca71/process-desktop-light.png), [desktop dark](./4bc1ca71/process-desktop-dark.png), [mobile light](./4bc1ca71/process-mobile-light.png) and [mobile dark](./4bc1ca71/process-mobile-dark.png): visible keyboard focus, 44px coarse-pointer targets, no horizontal overflow, translated failure intact, ANSI preview and final answer visually distinct. No baseline PNGs changed; no actual native-reader speech or whole-transcript visual qualification is implied.

## Replay

Freeze the named revision via `git archive` and use the pinned offline PlantUML input with `make build-test IMAGE_TEST=ai-harness:v013-4bc1ca71 PLANTUML_OFFLINE=1`. All Chromium runs used `node --no-maglev --no-turbofan node_modules/@playwright/test/cli.js test … --workers=1 --retries=0 --reporter=list`, the project's internal test bridge and synthetic fixtures, no real accounts and no snapshot updates.

- Copy the [settled config](../2026-12-09/settled.config.ts) to `e2e/` in the image. Use `-c e2e/settled.config.ts e2e/chat.spec.ts -g 'regroupe raisonnement et outils|identifie les appels MCP'`; for the live case select `e2e/conversation-live.spec.ts -g 'reads inherited tool output'`.
- Copy [the display fixture](./process-display.spec.ts) and [its config](./process-display.config.ts) to `e2e/`; invoke `-c e2e/process-display.config.ts`.
