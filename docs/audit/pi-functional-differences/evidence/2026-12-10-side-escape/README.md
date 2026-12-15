# VIS-05 / PAR-03 — scoped Escape in the side pane

**Bounded interaction; VIS-05 and PAR-03 remain PARTIAL.** The side conversation now joins the existing navigation Escape stack, like read-only child history. It consumes Escape only when focus is in that pane and no higher-priority menu/modal or composition owns the key. It closes the view and restores keyboard focus to the parent composer without scrolling it. Closing still unmounts only the view transport: it does not stop the side or parent, delete a member, or clear either draft. An Escape focused outside the side pane still belongs to the existing owner. This is not a shared file/terminal panel or a claim that the parent Stop remains visible under every mobile pane layout.

## Candidate-bound results

- On `7000878d` [the live reproduction](./commands/red.log.gz) focused the editor of a running side chat and pressed Escape; the pane remained mounted. The test did not infer a stopped run from this missing interaction.
- [`890afc26` first build](./commands/890afc26-build.log.gz) failed with TS7030 because the callback returned `false` on one path and fell through on the other. The final callback explicitly returns its handled disposition; no compiler settings changed.
- **`c54e5eaa709e272f3e755a4028891045a8e7122a`**, image `sha256:f2de652750c456046f10a42c524f955e84eda7bfa44b4a873bc4e9fa4a7ca8a1`: [frozen build](./commands/c54e5eaa-build.log.gz), [official typecheck](./commands/c54e5eaa-typecheck.log.gz), [19 Escape-stack/HTTP owner cases](./commands/c54e5eaa-owners.log.gz) and [two real emitted side journeys](./commands/c54e5eaa-live.log.gz) passed. Escaping the focused side editor restores the main draft composer; both native run phases remain streaming, the side draft survives reopen, and only the subsequent explicit Stop ends the side run. Side-member, foreign-target and reload handling remain covered.
- [Four intercepted display journeys](./commands/c54e5eaa-display.log.gz) passed, including Escape in the parent not closing an unfocused side pane. Reviewed visible focus, the untouched unsent draft and unobstructed composer in [desktop light](./c54e5eaa/side-desktop-light.png), [desktop dark](./c54e5eaa/side-desktop-dark.png), [mobile light](./c54e5eaa/side-mobile-light.png) and [mobile dark](./c54e5eaa/side-mobile-dark.png). No snapshot reference changed; no native AT claim.

## Replay

Freeze `c54e5eaa` with `git archive` and use the pinned offline PlantUML input with `make build-test IMAGE_TEST=ai-harness:v013-c54e5eaa PLANTUML_OFFLINE=1`. All Chromium runs used `node --no-maglev --no-turbofan node_modules/@playwright/test/cli.js test … --workers=1 --retries=0 --reporter=list`, the project's internal test bridge and synthetic fixtures, no real accounts and no snapshot updates.

- Copy [settled config](../2026-12-09/settled.config.ts) to `e2e/` inside the image. Select `-c e2e/settled.config.ts e2e/conversation-live.spec.ts -g 'native /side stays|side draft survives'`.
- Copy the [intercepted fixture](./side-escape.spec.ts) and its [config](./side-escape.config.ts) to `e2e/`; invoke `-c e2e/side-escape.config.ts`.
- Vitest `--maxWorkers=1`: `packages/web/src/services/escape-stack.test.ts` and `packages/server/src/api/side-chat-http.test.ts`.
