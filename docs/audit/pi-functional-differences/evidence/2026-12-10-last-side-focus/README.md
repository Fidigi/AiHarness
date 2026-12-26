# Focus after closing the last linked side tab — 2026-12-10

**Candidate:** `19325a51cbf7b25eb6825ab7456a4c40b5a67347`, archive-built image manifest `sha256:7e21745084b314712dd8097fea9ece0dafeb91aa69fbb16478fc5bc6cfbf5a98`. VIS-05 and PAR-03 stay PARTIAL. The [exact route focus handoff](../2026-12-10-side-route-focus/README.md) now also covers removing `side=` when no member remains open.

- A keyboard Close on the last deep-linked tab returns focus to the existing New side chat button only after the replacement route presents the empty tabs state. It does not activate New, stop or delete a run, select a hidden member, or open another editor. In a separate browser the original input remains untouched. A surviving member still receives focus when present, as before.
- Frozen archive with pinned `build-inputs/plantuml.jar`: `make build-test IMAGE_TEST=ai-harness:v013-19325a51 PLANTUML_OFFLINE=1` passed on identical replay; `make typecheck` passed. With the [settled config](../2026-12-09/settled.config.ts) and `e2e/conversation-live.spec.ts -g 'side draft survives|native /side stays'`, two loopback-provider journeys passed. Both same-route and URL-replacement cases remain separate. Existing independent Stop and draft checks ran unchanged in the second journey.
- Intercepted focus: place the [fixture](./last-side-focus-display.spec.ts) and [config](./last-side-focus-display.config.ts) in `e2e/` and select that config. Same-image replay passed five profiles, checking focus, no side editor and no new mutation. Reviewed [desktop light EN](./19325a51/last-side-focus-desktop-light.png), [desktop dark FR](./19325a51/last-side-focus-desktop-dark.png), [mobile light FR](./19325a51/last-side-focus-mobile-light.png), [mobile dark EN](./19325a51/last-side-focus-mobile-dark.png), and [desktop forced colors](./19325a51/last-side-focus-desktop-forced.png): clear ring on New, visible empty-state direction and intact pane Close. No golden replacement or fresh native AT claim.
- Browser commands used `node --no-maglev --no-turbofan node_modules/@playwright/test/cli.js test … --workers=1 --retries=0 --reporter=list` on an isolated Docker bridge. [Checksums](./SHA256SUMS) cover fixtures, screenshots and unmodified receipts.

## Retained failures

- Baseline `4dcd801d` browser exit 1: the New button existed after remount but remained inactive.
- First `19325a51` build Make exit 2: the ordinary Node build test reported one failed `.docker/test-build.test.mjs` file after six passing assertions, with no deeper cause in the log. The Web budget check itself passed. First display container exited 139 with no runner log output. Both failures are separate from successful identical candidate replays; no inferred cause or relaxed limit.

Open: asynchronous Delete focus, remaining secondary-workspace integration and side process/interaction qualification.
